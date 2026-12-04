"""Copy the Colab-trained transformer from Google Drive into the engine.

    uv run python -m burhan_engine.training.fetch_transformer [--source DIR] [--source-root DIR] [--dest DIR]

Without --source, the newest folder under My Drive/Burhan_Colab/outputs (as synced by the Google
Drive app) that holds a burhan_model.json is used. The files are copied into a hidden staging
folder next to the destination, checked against any SHA-256 listed in burhan_model.json or
metrics.json, loaded once with the engine's own scorer, and only then renamed into place. A
broken or half-synced download therefore never replaces a model that works.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from burhan_engine.config import get_settings
from burhan_engine.models.transformer import (
    CONFIG_FILE,
    REQUIRED_FILES,
    TRANSFORMER_DIRNAME,
    TransformerConfig,
    TransformerLoadError,
    TransformerScorer,
)

# Overrides the Drive location, for another account layout or for tests.
SOURCE_ROOT_ENV = "BURHAN_COLAB_OUTPUTS"
# The Google Drive app mounts each account at ~/Library/CloudStorage/GoogleDrive-<account>. A glob
# keeps the account name out of the code and still finds the folder on this Mac.
DRIVE_MOUNT_GLOB = "Library/CloudStorage/GoogleDrive-*"
DRIVE_OUTPUTS = Path("My Drive") / "Burhan_Colab" / "outputs"
METRICS_FILE = "metrics.json"
# Copied when present so the model card and every metric sit next to the model they describe.
OPTIONAL_FILES: tuple[str, ...] = (METRICS_FILE, "model_card.md")
CHECKSUM_KEYS: tuple[str, ...] = ("sha256", "checksums", "files", "artifacts")
STAGING_PREFIX = ".transformer-incoming-"
BACKUP_PREFIX = ".transformer-previous-"

# Fictional demo messages for the printed sanity check.
SAMPLE_SCAM = (
    "Fujairah Finance Dept: You have a pending fee refund of AED 350. Claim it within 24 hours "
    "or it will be cancelled: https://fujairah-refund.com/claim"
)
SAMPLE_GENUINE = "Your appointment at the customer happiness centre is confirmed for Sunday at 10:00."

_SHA256_RE = re.compile(r"^[0-9a-fA-F]{64}$")
_CHUNK = 1024 * 1024


class FetchError(Exception):
    """A plain-language reason the model could not be fetched."""


@dataclass(frozen=True)
class FetchResult:
    source: Path
    dest: Path
    version: str
    files: tuple[str, ...]
    sha256_checked: tuple[str, ...]
    sample_scam_probability: float
    sample_genuine_probability: float
    threshold: float


def default_source_roots(home: Path | None = None, environ: Mapping[str, str] | None = None) -> list[Path]:
    """Folders that may hold Colab output folders, most specific first."""
    env = os.environ if environ is None else environ
    override = env.get(SOURCE_ROOT_ENV, "").strip()
    if override:
        return [Path(override).expanduser()]
    base = Path.home() if home is None else home
    return sorted(mount / DRIVE_OUTPUTS for mount in base.glob(DRIVE_MOUNT_GLOB))


def find_newest_source(roots: Iterable[Path]) -> Path:
    """The output folder whose burhan_model.json was written last, across every root."""
    roots = list(roots)
    existing = [root for root in roots if root.is_dir()]
    if not existing:
        shown = ", ".join(str(root) for root in roots) or f"~/{DRIVE_MOUNT_GLOB}/{DRIVE_OUTPUTS}"
        raise FetchError(
            f"Could not find the Colab outputs folder ({shown}). Check that the Google Drive app "
            "is running and signed in, or pass --source with the folder that holds model.onnx."
        )
    candidates: list[tuple[float, str, Path]] = []
    for root in existing:
        for child in root.iterdir():
            config = child / CONFIG_FILE
            if child.name.startswith(".") or not child.is_dir() or not config.is_file():
                continue
            candidates.append((config.stat().st_mtime, child.name, child))
    if not candidates:
        shown = ", ".join(str(root) for root in existing)
        raise FetchError(
            f"No trained model in {shown} yet. Wait until Google Drive has synced the folder the "
            "notebook printed, then run this again."
        )
    return max(candidates)[2]


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(_CHUNK), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _checksums_in(document: Mapping[str, Any], own_name: str, wanted: Iterable[str]) -> dict[str, str]:
    """SHA-256 values for the wanted files, read from the top-level checksum keys of one document.

    Accepted shapes, under any of CHECKSUM_KEYS: {"model.onnx": "<hex>"} or
    {"model.onnx": {"sha256": "<hex>"}}. Nested blocks such as the dataset manifest in metrics.json
    are ignored on purpose: those hashes describe the training data, not these files.
    """
    wanted = set(wanted) - {own_name}  # a file cannot carry its own hash
    found: dict[str, str] = {}
    for key in CHECKSUM_KEYS:
        node = document.get(key)
        if not isinstance(node, Mapping):
            continue
        for name, value in node.items():
            digest = value.get("sha256") if isinstance(value, Mapping) else value
            if name not in wanted or not isinstance(digest, str) or not _SHA256_RE.match(digest):
                continue
            digest = digest.lower()
            if found.setdefault(name, digest) != digest:
                raise FetchError(f"{own_name} lists two different SHA-256 values for {name}")
    return found


def expected_sha256(source: Path) -> dict[str, str]:
    """Every SHA-256 the Colab output folder states for the files this script copies."""
    wanted = (*REQUIRED_FILES, *OPTIONAL_FILES)
    expected: dict[str, str] = {}
    for doc_name in (CONFIG_FILE, METRICS_FILE):
        path = source / doc_name
        if not path.is_file():
            continue
        try:
            document = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
            if doc_name == METRICS_FILE:
                # metrics.json is optional; a damaged copy should not block an otherwise good model.
                continue
            raise FetchError(f"{path} is not readable JSON: {error}") from error
        if not isinstance(document, Mapping):
            continue
        for name, digest in _checksums_in(document, doc_name, wanted).items():
            if expected.setdefault(name, digest) != digest:
                raise FetchError(f"{CONFIG_FILE} and {METRICS_FILE} disagree on the SHA-256 of {name}")
    return expected


def validate_source(source: Path) -> TransformerConfig:
    """Check that a Colab output folder holds the three contract files and a valid config."""
    if not source.is_dir():
        raise FetchError(f"{source} is not a folder")
    missing = [name for name in REQUIRED_FILES if not (source / name).is_file()]
    if missing:
        raise FetchError(
            f"{source} is missing {', '.join(missing)}. If the notebook finished, Google Drive may "
            "still be syncing; wait a few minutes and run this again."
        )
    empty = [name for name in REQUIRED_FILES if (source / name).stat().st_size == 0]
    if empty:
        raise FetchError(f"{', '.join(empty)} in {source} is empty; Google Drive may still be syncing")
    try:
        return TransformerConfig.from_file(source / CONFIG_FILE)
    except TransformerLoadError as error:
        raise FetchError(str(error)) from error


def _swap_into_place(staging: Path, dest: Path) -> None:
    """Rename staging to dest. An existing dest is moved aside first and restored on failure."""
    backup: Path | None = None
    if dest.exists() or dest.is_symlink():
        backup = Path(tempfile.mkdtemp(prefix=BACKUP_PREFIX, dir=dest.parent))
        backup.rmdir()  # only the unique name is wanted; rename needs the target to be absent
        os.replace(dest, backup)
    try:
        os.replace(staging, dest)
    except OSError:
        if backup is not None:
            os.replace(backup, dest)
        raise
    if backup is not None:
        if backup.is_dir() and not backup.is_symlink():
            shutil.rmtree(backup, ignore_errors=True)
        else:
            backup.unlink(missing_ok=True)


def install(
    source: Path,
    dest: Path,
    *,
    load_check: Callable[[Path], TransformerScorer] | None = None,
) -> FetchResult:
    """Copy, verify, load-test and then atomically install a Colab output folder at dest."""
    source = Path(source)
    dest = Path(dest)
    config = validate_source(source)
    expected = expected_sha256(source)
    files = tuple(name for name in (*REQUIRED_FILES, *OPTIONAL_FILES) if (source / name).is_file())

    dest.parent.mkdir(parents=True, exist_ok=True)
    # Same parent folder as dest, so the final rename never crosses a file system boundary.
    staging = Path(tempfile.mkdtemp(prefix=STAGING_PREFIX, dir=dest.parent))
    try:
        # mkdtemp makes the folder private (0700); the engine may run as another user, for
        # example inside Docker, so give it the usual folder permissions before it is renamed.
        staging.chmod(0o755)
        for name in files:
            shutil.copyfile(source / name, staging / name)
        checked: list[str] = []
        for name, digest in sorted(expected.items()):
            if name not in files:
                continue
            actual = sha256_file(staging / name)
            if actual != digest:
                raise FetchError(
                    f"{name} does not match the SHA-256 listed for it ({actual[:12]} instead of "
                    f"{digest[:12]}). The download is damaged or incomplete; wait for Google Drive "
                    "to finish syncing, then run this again."
                )
            checked.append(name)
        loader = load_check or TransformerScorer.load
        try:
            scorer = loader(staging)
            scam = scorer.predict(SAMPLE_SCAM)
            genuine = scorer.predict(SAMPLE_GENUINE)
        except FetchError:
            raise
        except Exception as error:
            raise FetchError(f"The copied model does not load in the engine: {error}") from error
        _swap_into_place(staging, dest)
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    return FetchResult(
        source=source,
        dest=dest,
        version=scorer.version,
        files=files,
        sha256_checked=tuple(checked),
        sample_scam_probability=scam,
        sample_genuine_probability=genuine,
        threshold=config.threshold,
    )


def default_dest() -> Path:
    return Path(get_settings().models_dir) / TRANSFORMER_DIRNAME


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Copy the Colab-trained transformer message model from Google Drive into the engine."
    )
    parser.add_argument(
        "--source",
        type=Path,
        help="A Colab output folder with model.onnx, tokenizer.json and burhan_model.json "
        "(default: the newest one in the source root)",
    )
    parser.add_argument(
        "--source-root",
        type=Path,
        help=f"Folder that holds the Colab output folders (default: {DRIVE_OUTPUTS} in the Google "
        f"Drive app, or the {SOURCE_ROOT_ENV} environment variable)",
    )
    parser.add_argument(
        "--dest",
        type=Path,
        help="Where the engine loads the transformer from (default: MODELS_DIR/transformer)",
    )
    args = parser.parse_args(argv)
    try:
        if args.source is not None:
            source = args.source
        else:
            roots = [args.source_root] if args.source_root is not None else default_source_roots()
            source = find_newest_source(roots)
        dest = args.dest if args.dest is not None else default_dest()
        print(f"Copying the model from {source}")
        result = install(source, dest)
    except FetchError as error:
        print(f"Could not fetch the transformer: {error}", file=sys.stderr)
        return 1

    print(f"Installed {result.version} into {result.dest}")
    print(f"Files: {', '.join(result.files)}")
    if result.sha256_checked:
        print(f"SHA-256 verified for: {', '.join(result.sha256_checked)}")
    else:
        print("No SHA-256 was listed for these files, so the load test below is the integrity check.")
    print(
        f"Test probability for a sample scam SMS: {result.sample_scam_probability:.3f} "
        f"(scam at or above {result.threshold:.3f})"
    )
    print(f"Test probability for a sample genuine message: {result.sample_genuine_probability:.3f}")
    print("Restart the engine, then open http://localhost:8000/health to see this version.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
