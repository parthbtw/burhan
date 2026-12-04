"""Stable interface between the trained models and the rest of the engine.

The analysis code (text, domains, scoring, endpoints) only imports the functions below.

Message scores come from the first backend that loads, in this order:

1. the Colab-trained transformer in <models_dir>/transformer (unless DISABLE_TRANSFORMER is set),
2. the TF-IDF and logistic regression baseline committed in <models_dir>,
3. nothing: message_score returns None and the caller treats the probability as 0, so the
   rule-based detectors still work on their own.

URL scores come from the LightGBM baseline or nothing. If the preferred backend raises while
scoring one input, that call falls back to the next backend; the preferred one stays active for
the next call. Logs never contain the scored text.
"""

from __future__ import annotations

import logging
import math
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from burhan_engine.config import get_settings

# Same value as models/transformer.py (a test checks it). Repeated here so that importing this
# package stays light; the transformer module is only imported when that folder exists.
TRANSFORMER_DIRNAME = "transformer"

logger = logging.getLogger(__name__)

MessageBackend = Literal["transformer", "baseline"]
ScoreFn = Callable[[str], float]


@dataclass(frozen=True)
class _Backend:
    name: MessageBackend
    version: str
    score: ScoreFn


@dataclass(frozen=True)
class _Loaded:
    url: tuple[_Backend, ...]
    message: tuple[_Backend, ...]


_lock = threading.Lock()
_loaded: _Loaded | None = None


def _load_transformer(models_dir: Path) -> _Backend | None:
    directory = models_dir / TRANSFORMER_DIRNAME
    if not directory.exists():
        logger.info("no transformer at %s; message scores use the baseline", directory)
        return None
    try:
        # Imported here so a broken onnxruntime or tokenizers install only costs the transformer.
        from burhan_engine.models.transformer import TransformerLoadError, TransformerScorer

        try:
            scorer = TransformerScorer.load(directory)
        except TransformerLoadError as error:
            # Our own message names the bad file; a traceback would add nothing.
            logger.warning("transformer not used: %s", error)
            return None
    except Exception:
        logger.warning("transformer could not be loaded; falling back to the baseline", exc_info=True)
        return None
    return _Backend("transformer", scorer.version, scorer.predict)


def _load_baseline(kind: Literal["url", "message"], models_dir: Path) -> _Backend | None:
    try:
        # Imported here so a broken baseline module (or a missing native library such as
        # libomp for LightGBM) costs only that model, never the engine start.
        from burhan_engine.models import baseline

        loader = baseline.load_url_model if kind == "url" else baseline.load_message_model
        loaded = loader(models_dir)
    except Exception:
        logger.warning("%s baseline model could not be loaded", kind, exc_info=True)
        return None
    if loaded is None:
        logger.info("no usable %s baseline model in %s", kind, models_dir)
        return None
    score, version = loaded
    return _Backend("baseline", version, score)


def _build() -> _Loaded:
    settings = get_settings()
    models_dir = Path(settings.models_dir)
    message: list[_Backend] = []
    if settings.disable_transformer:
        logger.info("transformer disabled by DISABLE_TRANSFORMER")
    else:
        transformer = _load_transformer(models_dir)
        if transformer is not None:
            message.append(transformer)
    # The baseline is loaded even when the transformer works, as the per-call fallback.
    message_baseline = _load_baseline("message", models_dir)
    if message_baseline is not None:
        message.append(message_baseline)
    url_baseline = _load_baseline("url", models_dir)
    loaded = _Loaded(
        url=(url_baseline,) if url_baseline is not None else (),
        message=tuple(message),
    )
    logger.info(
        "models ready: url=%s message=%s (%s)",
        loaded.url[0].version if loaded.url else None,
        loaded.message[0].version if loaded.message else None,
        loaded.message[0].name if loaded.message else "none",
    )
    return loaded


def _state() -> _Loaded:
    global _loaded
    loaded = _loaded
    if loaded is not None:
        return loaded
    with _lock:
        # Checked again under the lock: another thread may have finished loading while we waited.
        if _loaded is None:
            _loaded = _build()
        return _loaded


def _reset() -> None:
    """Forget the loaded models so the next call loads again. For tests only."""
    global _loaded
    with _lock:
        _loaded = None


def load_models() -> None:
    """Load the model artifacts once. Safe to call more than once and from several threads."""
    _state()


def _score(kind: Literal["url", "message"], backends: tuple[_Backend, ...], value: str) -> float | None:
    for backend in backends:
        try:
            probability = float(backend.score(value))
            if not math.isfinite(probability) or not 0.0 <= probability <= 1.0:
                raise ValueError("score outside [0, 1]")
        except Exception as error:
            # Only the type: exception messages from tokenizers or numpy could quote the input.
            logger.warning(
                "%s backend %s (%s) failed on one input with %s; trying the next backend",
                kind,
                backend.name,
                backend.version,
                type(error).__name__,
            )
            continue
        return probability
    return None


def url_score(url_or_domain: str) -> float | None:
    """Calibrated probability that a URL or domain is phishing-like, or None without a model."""
    return _score("url", _state().url, url_or_domain)


def message_score(text: str) -> float | None:
    """Calibrated probability that a message is a scam, or None without a model."""
    return _score("message", _state().message, text)


def message_backend() -> MessageBackend | None:
    """Which backend scores messages: "transformer", "baseline", or None when neither loaded."""
    loaded = _state()
    return loaded.message[0].name if loaded.message else None


def versions() -> dict[str, str | None]:
    """Active model versions for /health, for example {"url": "url-lgbm-2026-11-10", "message": None}."""
    loaded = _state()
    return {
        "url": loaded.url[0].version if loaded.url else None,
        "message": loaded.message[0].version if loaded.message else None,
    }
