"""Tests for training/fetch_transformer.py, using a fake Google Drive tree in tmp_path."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import stat
from pathlib import Path
from typing import Any

import pytest
from tiny_model import materialized_fixture

import burhan_engine.models as registry
from burhan_engine.config import Settings
from burhan_engine.models.transformer import REQUIRED_FILES, TransformerLoadError
from burhan_engine.training import fetch_transformer as fetch
from burhan_engine.training.fetch_transformer import FetchError

REAL_MODEL_ENV = "BURHAN_TEST_TRANSFORMER_DIR"


def real_model_dir() -> Path | None:
    override = os.environ.get(REAL_MODEL_ENV)
    # Default: the committed tiny smoke export of the Colab notebook (about 3 MB), unpacked once.
    fixture = materialized_fixture()
    candidates = [Path(override)] if override else ([fixture] if fixture else [])
    for candidate in candidates:
        if all((candidate / name).is_file() for name in REQUIRED_FILES):
            return candidate
    return None


needs_real_model = pytest.mark.skipif(
    real_model_dir() is None,
    reason=f"no exported transformer found; set {REAL_MODEL_ENV} to a folder holding model.onnx, "
    "tokenizer.json and burhan_model.json (for example the notebook smoke export)",
)

CONTRACT: dict[str, Any] = {
    "version": "msg-fake-2026-11-10",
    "base_model": "test/fake",
    "max_length": 16,
    "temperature": 1.3,
    "threshold": 0.6,
    "labels": ["legit", "scam"],
    "input_names": ["input_ids", "attention_mask"],
    "positive_index": 1,
    "metrics_summary": {},
}


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def drive_outputs(home: Path) -> Path:
    # The account part of the folder name is fictional; the code finds it with a glob.
    return (
        home
        / "Library"
        / "CloudStorage"
        / "GoogleDrive-someone@example.com"
        / "My Drive"
        / "Burhan_Colab"
        / "outputs"
    )


def make_output(
    folder: Path,
    version: str = "msg-fake-2026-11-10",
    *,
    mtime: float | None = None,
    config_extra: dict[str, Any] | None = None,
    metrics: dict[str, Any] | None = None,
) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "model.onnx").write_bytes(b"onnx bytes for " + version.encode())
    (folder / "tokenizer.json").write_text('{"tokenizer": "' + version + '"}', encoding="utf-8")
    (folder / "model_card.md").write_text("# Card\n", encoding="utf-8")
    if metrics is not None:
        (folder / "metrics.json").write_text(json.dumps(metrics), encoding="utf-8")
    config = folder / "burhan_model.json"
    config.write_text(json.dumps({**CONTRACT, "version": version, **(config_extra or {})}), encoding="utf-8")
    if mtime is not None:
        os.utime(config, (mtime, mtime))
    return folder


class FakeScorer:
    def __init__(self, version: str) -> None:
        self.version = version

    def predict(self, text: str) -> float:
        return 0.93 if "refund" in text else 0.04


def fake_load_check(folder: Path) -> FakeScorer:
    # The load test must run on the staged copy, before anything is renamed into place.
    assert folder.name.startswith(fetch.STAGING_PREFIX)
    for name in REQUIRED_FILES:
        assert (folder / name).is_file()
    config = json.loads((folder / "burhan_model.json").read_text(encoding="utf-8"))
    return FakeScorer(config["version"])


def leftovers(parent: Path) -> list[str]:
    return sorted(p.name for p in parent.iterdir() if p.name.startswith(".transformer-"))


@pytest.fixture(autouse=True)
def fresh_registry() -> Any:
    registry._reset()
    yield
    registry._reset()


# Finding the source


def test_default_source_roots_find_the_drive_mount(tmp_path: Path) -> None:
    outputs = drive_outputs(tmp_path)
    outputs.mkdir(parents=True)
    assert fetch.default_source_roots(home=tmp_path, environ={}) == [outputs]


def test_default_source_roots_prefer_the_environment(tmp_path: Path) -> None:
    drive_outputs(tmp_path).mkdir(parents=True)
    override = tmp_path / "elsewhere"
    roots = fetch.default_source_roots(home=tmp_path, environ={fetch.SOURCE_ROOT_ENV: str(override)})
    assert roots == [override]


def test_default_source_roots_are_empty_without_google_drive(tmp_path: Path) -> None:
    assert fetch.default_source_roots(home=tmp_path, environ={}) == []


def test_find_newest_source_uses_the_config_write_time(tmp_path: Path) -> None:
    outputs = drive_outputs(tmp_path)
    make_output(outputs / "msg-zzz-2026-11-09", "msg-zzz-2026-11-09", mtime=1_000_000)
    newest = make_output(outputs / "msg-aaa-2026-11-10", "msg-aaa-2026-11-10", mtime=2_000_000)
    make_output(outputs / ".msg-hidden-2026-11-11", "msg-hidden", mtime=3_000_000)
    (outputs / "half-synced").mkdir()
    (outputs / "half-synced" / "model.onnx").write_bytes(b"x")
    (outputs / "stray-file.txt").write_text("x", encoding="utf-8")
    assert fetch.find_newest_source([outputs]) == newest


def test_find_newest_source_searches_every_root(tmp_path: Path) -> None:
    older = make_output(tmp_path / "a" / "msg-a", "msg-a", mtime=1_000_000).parent
    newer_root = tmp_path / "b"
    newest = make_output(newer_root / "msg-b", "msg-b", mtime=2_000_000)
    assert fetch.find_newest_source([older, newer_root, tmp_path / "missing"]) == newest


def test_find_newest_source_explains_what_is_missing(tmp_path: Path) -> None:
    with pytest.raises(FetchError, match="Google Drive app"):
        fetch.find_newest_source([tmp_path / "missing"])
    with pytest.raises(FetchError, match="Google Drive app"):
        fetch.find_newest_source([])
    (tmp_path / "empty").mkdir()
    with pytest.raises(FetchError, match="No trained model"):
        fetch.find_newest_source([tmp_path / "empty"])


# Checksums


def test_expected_sha256_reads_every_supported_shape(tmp_path: Path) -> None:
    model_hash, tokenizer_hash, card_hash = sha(b"m"), sha(b"t"), sha(b"c")
    folder = make_output(
        tmp_path / "out",
        config_extra={
            "sha256": {"model.onnx": model_hash.upper(), "burhan_model.json": sha(b"self")},
            "files": {"model.onnx": {"sha256": model_hash}, "notes.txt": sha(b"n")},
        },
        metrics={
            "artifacts": {"tokenizer.json": {"sha256": tokenizer_hash}, "model_card.md": card_hash},
            "checksums": {"model.onnx": "not-a-hash"},
            "data": {"manifest": {"files": {"train.jsonl": {"sha256": sha(b"data")}}}},
        },
    )
    assert fetch.expected_sha256(folder) == {
        "model.onnx": model_hash,
        "tokenizer.json": tokenizer_hash,
        "model_card.md": card_hash,
    }


def test_expected_sha256_is_empty_for_the_current_notebook_layout(tmp_path: Path) -> None:
    folder = make_output(tmp_path / "out", metrics={"data": {"bundle_sha256": sha(b"bundle")}})
    assert fetch.expected_sha256(folder) == {}


def test_expected_sha256_rejects_contradictions(tmp_path: Path) -> None:
    within = make_output(
        tmp_path / "within",
        config_extra={"sha256": {"model.onnx": sha(b"a")}, "files": {"model.onnx": sha(b"b")}},
    )
    with pytest.raises(FetchError, match="two different"):
        fetch.expected_sha256(within)
    across = make_output(
        tmp_path / "across",
        config_extra={"sha256": {"model.onnx": sha(b"a")}},
        metrics={"sha256": {"model.onnx": sha(b"b")}},
    )
    with pytest.raises(FetchError, match="disagree"):
        fetch.expected_sha256(across)


def test_expected_sha256_tolerates_a_damaged_metrics_file(tmp_path: Path) -> None:
    folder = make_output(tmp_path / "out")
    (folder / "metrics.json").write_text("{broken", encoding="utf-8")
    assert fetch.expected_sha256(folder) == {}


def test_sha256_file_matches_hashlib(tmp_path: Path) -> None:
    path = tmp_path / "blob"
    data = os.urandom(3 * 1024 * 1024 + 7)  # crosses the read chunk boundary
    path.write_bytes(data)
    assert fetch.sha256_file(path) == sha(data)


# Validating the source


def test_validate_source_accepts_a_complete_folder(tmp_path: Path) -> None:
    config = fetch.validate_source(make_output(tmp_path / "out"))
    assert config.version == "msg-fake-2026-11-10"
    assert config.threshold == 0.6


@pytest.mark.parametrize(
    ("damage", "message"),
    [
        (lambda folder: (folder / "model.onnx").unlink(), "missing model.onnx"),
        (lambda folder: (folder / "tokenizer.json").write_bytes(b""), "empty"),
        (
            lambda folder: (folder / "burhan_model.json").write_text('{"version": "x"}', encoding="utf-8"),
            "missing",
        ),
        (lambda folder: shutil.rmtree(folder), "not a folder"),
    ],
    ids=["no-model", "empty-tokenizer", "incomplete-config", "no-folder"],
)
def test_validate_source_explains_problems(tmp_path: Path, damage: Any, message: str) -> None:
    folder = make_output(tmp_path / "out")
    damage(folder)
    with pytest.raises(FetchError, match=message):
        fetch.validate_source(folder)


# Installing


def test_install_copies_checks_and_replaces_the_old_model(tmp_path: Path) -> None:
    source = make_output(tmp_path / "drive" / "msg-new", "msg-new-2026-11-10")
    model_bytes = (source / "model.onnx").read_bytes()
    config_path = source / "burhan_model.json"
    config = json.loads(config_path.read_text(encoding="utf-8"))
    config["sha256"] = {"model.onnx": sha(model_bytes)}
    config_path.write_text(json.dumps(config), encoding="utf-8")

    dest = tmp_path / "artifacts" / "transformer"
    dest.mkdir(parents=True)
    (dest / "old-model.onnx").write_bytes(b"old")

    result = fetch.install(source, dest, load_check=fake_load_check)
    assert result.version == "msg-new-2026-11-10"
    assert result.sha256_checked == ("model.onnx",)
    assert result.files == ("burhan_model.json", "model.onnx", "tokenizer.json", "model_card.md")
    assert result.sample_scam_probability == 0.93
    assert result.sample_genuine_probability == 0.04
    assert result.threshold == 0.6
    assert sorted(p.name for p in dest.iterdir()) == sorted(result.files)
    assert (dest / "model.onnx").read_bytes() == model_bytes
    assert leftovers(dest.parent) == []
    assert stat.S_IMODE(dest.stat().st_mode) == 0o755


def test_install_creates_missing_parent_folders(tmp_path: Path) -> None:
    source = make_output(tmp_path / "drive" / "msg-new")
    dest = tmp_path / "fresh" / "artifacts" / "transformer"
    fetch.install(source, dest, load_check=fake_load_check)
    assert (dest / "model.onnx").is_file()


def test_install_rejects_a_checksum_mismatch_and_keeps_the_old_model(tmp_path: Path) -> None:
    source = make_output(
        tmp_path / "drive" / "msg-new", config_extra={"sha256": {"model.onnx": sha(b"other")}}
    )
    dest = tmp_path / "artifacts" / "transformer"
    dest.mkdir(parents=True)
    (dest / "model.onnx").write_bytes(b"old")
    with pytest.raises(FetchError, match="does not match the SHA-256"):
        fetch.install(source, dest, load_check=fake_load_check)
    assert (dest / "model.onnx").read_bytes() == b"old"
    assert leftovers(dest.parent) == []


def test_install_keeps_the_old_model_when_the_copy_does_not_load(tmp_path: Path) -> None:
    source = make_output(tmp_path / "drive" / "msg-new")
    dest = tmp_path / "artifacts" / "transformer"
    dest.mkdir(parents=True)
    (dest / "model.onnx").write_bytes(b"old")

    def broken_load(folder: Path) -> FakeScorer:
        raise TransformerLoadError("model.onnx could not be loaded: truncated")

    with pytest.raises(FetchError, match="does not load in the engine"):
        fetch.install(source, dest, load_check=broken_load)
    assert sorted(p.name for p in dest.iterdir()) == ["model.onnx"]
    assert (dest / "model.onnx").read_bytes() == b"old"
    assert leftovers(dest.parent) == []


def test_install_restores_the_old_model_if_the_final_rename_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    source = make_output(tmp_path / "drive" / "msg-new")
    dest = tmp_path / "artifacts" / "transformer"
    dest.mkdir(parents=True)
    (dest / "model.onnx").write_bytes(b"old")
    real_replace = os.replace

    def failing_replace(src: Any, dst: Any) -> None:
        if Path(src).name.startswith(fetch.STAGING_PREFIX):
            raise OSError("disk full")
        real_replace(src, dst)

    monkeypatch.setattr(fetch.os, "replace", failing_replace)
    with pytest.raises(OSError, match="disk full"):
        fetch.install(source, dest, load_check=fake_load_check)
    assert (dest / "model.onnx").read_bytes() == b"old"
    assert leftovers(dest.parent) == []


# The command line


def test_main_fetches_the_newest_drive_folder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    outputs = drive_outputs(tmp_path / "home")
    make_output(outputs / "msg-old", "msg-old-2026-11-09", mtime=1_000_000)
    make_output(outputs / "msg-new", "msg-new-2026-11-10", mtime=2_000_000)
    monkeypatch.setattr(fetch.TransformerScorer, "load", staticmethod(fake_load_check))
    dest = tmp_path / "artifacts" / "transformer"
    assert fetch.main(["--source-root", str(outputs), "--dest", str(dest)]) == 0
    out = capsys.readouterr().out
    assert "Installed msg-new-2026-11-10" in out
    assert "No SHA-256 was listed" in out
    assert "0.930" in out
    assert (
        json.loads((dest / "burhan_model.json").read_text(encoding="utf-8"))["version"]
        == "msg-new-2026-11-10"
    )


def test_main_defaults_to_the_environment_root_and_models_dir(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    root = tmp_path / "outputs"
    make_output(root / "msg-env", "msg-env-2026-11-10")
    monkeypatch.setenv(fetch.SOURCE_ROOT_ENV, str(root))
    settings = Settings(models_dir=tmp_path / "artifacts", _env_file=None)
    monkeypatch.setattr(fetch, "get_settings", lambda: settings)
    monkeypatch.setattr(fetch.TransformerScorer, "load", staticmethod(fake_load_check))
    assert fetch.main([]) == 0
    assert (tmp_path / "artifacts" / "transformer" / "model.onnx").is_file()
    assert "msg-env-2026-11-10" in capsys.readouterr().out


def test_main_reports_failures_plainly(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    (tmp_path / "outputs").mkdir()
    assert fetch.main(["--source-root", str(tmp_path / "outputs"), "--dest", str(tmp_path / "t")]) == 1
    err = capsys.readouterr().err
    assert "Could not fetch the transformer" in err
    assert "No trained model" in err
    assert not (tmp_path / "t").exists()


@needs_real_model
def test_real_model_end_to_end(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    # A copy of a real export in a fake Drive tree, fetched with the real scorer, then loaded by
    # the engine's registry exactly as the engine does at startup.
    source = real_model_dir()
    assert source is not None
    outputs = drive_outputs(tmp_path / "home")
    version_dir = outputs / "msg-real"
    version_dir.mkdir(parents=True)
    for name in (*REQUIRED_FILES, "metrics.json"):
        if (source / name).is_file():
            shutil.copyfile(source / name, version_dir / name)
    expected_version = json.loads((version_dir / "burhan_model.json").read_text(encoding="utf-8"))["version"]

    artifacts = tmp_path / "artifacts"
    assert fetch.main(["--source-root", str(outputs), "--dest", str(artifacts / "transformer")]) == 0
    assert f"Installed {expected_version}" in capsys.readouterr().out

    settings = Settings(models_dir=artifacts, _env_file=None)
    monkeypatch.setattr(registry, "get_settings", lambda: settings)
    assert registry.message_backend() == "transformer"
    assert registry.versions()["message"] == expected_version
    probability = registry.message_score(fetch.SAMPLE_SCAM)
    assert probability is not None and 0.0 <= probability <= 1.0
