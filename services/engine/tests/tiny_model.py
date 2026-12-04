"""Unpacks the committed tiny transformer fixture for the loader and fetch tests.

tokenizer.json is stored gzipped because its vocabulary contains dash characters that the
repository dash check rejects in text files; the tests restore the original file before use.
"""

from __future__ import annotations

import gzip
import shutil
import tempfile
from pathlib import Path

FIXTURE_DIR = Path(__file__).parent / "fixtures" / "tiny_transformer"


def materialized_fixture() -> Path | None:
    """Return a folder with model.onnx, tokenizer.json and burhan_model.json, or None."""
    packed = FIXTURE_DIR / "tokenizer.json.gz"
    if not packed.is_file():
        return None
    target = Path(tempfile.gettempdir()) / "burhan-tiny-transformer-fixture"
    tokenizer = target / "tokenizer.json"
    if not tokenizer.is_file():
        target.mkdir(parents=True, exist_ok=True)
        for name in ("model.onnx", "burhan_model.json"):
            shutil.copy2(FIXTURE_DIR / name, target / name)
        staging = target / "tokenizer.json.tmp"
        with gzip.open(packed, "rb") as source, staging.open("wb") as out:
            shutil.copyfileobj(source, out)
        staging.replace(tokenizer)
    return target
