"""Loaders for the two locally trained baseline models (the hard fallback).

Both loaders return None instead of raising when an artifact is missing, incomplete, or built
for different feature code, so the engine always starts and falls back to the rules alone. The
returned callables use the same featurize and normalize_text code as the training scripts.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

import joblib
import numpy as np

from burhan_engine.models.url_features import (
    DEFAULT_OFFICIAL_DOMAINS_PATH,
    FEATURE_NAMES,
    OfficialIndex,
    feature_vector,
)
from burhan_engine.training.common import NORMALIZER_VERSION, model_input_text, normalize_text

logger = logging.getLogger(__name__)

URL_MODEL_NAME = "url_lgbm"
MESSAGE_MODEL_NAME = "message_tfidf_lr"
BUNDLE_FORMAT = 1

# Isotonic calibration can output exactly 0 or 1. No lexical model deserves that certainty, and
# an exact 1.0 would saturate the risk fusion, so outputs are kept just inside the interval.
PROB_FLOOR = 0.001
PROB_CEIL = 0.999

# The web layer caps messages at 5,000 characters; the cap here protects the engine if it is
# called directly.
MAX_MESSAGE_CHARS = 5000

ScoreFn = Callable[[str], float]


def model_paths(artifacts_dir: Path, name: str) -> tuple[Path, Path]:
    return artifacts_dir / f"{name}.joblib", artifacts_dir / f"{name}.json"


def clip_probabilities(prob: np.ndarray) -> np.ndarray:
    return np.clip(np.asarray(prob, dtype=float), PROB_FLOOR, PROB_CEIL)


def predict_url_probabilities(model: Any, features: np.ndarray) -> np.ndarray:
    """Calibrated phishing probabilities for a feature matrix; shared by training and inference."""
    return clip_probabilities(model.predict_proba(features)[:, 1])


def predict_message_probabilities(
    model: Any, texts: Sequence[str], *, normalized: bool = False
) -> np.ndarray:
    """Calibrated scam probabilities; texts are normalised here unless the caller already did it.

    Raw text is first cleaned like every dataset row (model_input_text), then normalised.
    """
    if normalized:
        prepared = list(texts)
    else:
        prepared = [normalize_text(model_input_text(text[:MAX_MESSAGE_CHARS])) for text in texts]
    return clip_probabilities(model.predict_proba(prepared)[:, 1])


def _read_bundle(artifacts_dir: Path, name: str) -> tuple[dict[str, Any], dict[str, Any]] | None:
    model_path, meta_path = model_paths(artifacts_dir, name)
    if not model_path.exists() or not meta_path.exists():
        return None
    try:
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        # The artifacts are produced by our own training scripts and committed to the repository;
        # joblib unpickles them, so never point this at files from anywhere else.
        bundle = joblib.load(model_path)
    except Exception:
        logger.warning("model artifact %s could not be loaded", name, exc_info=True)
        return None
    if not isinstance(bundle, dict) or bundle.get("format") != BUNDLE_FORMAT or "model" not in bundle:
        logger.warning("model artifact %s has an unexpected layout", name)
        return None
    if not isinstance(meta, dict) or not isinstance(meta.get("version"), str):
        logger.warning("model metadata %s has no version", name)
        return None
    return bundle, meta


def load_url_model(
    artifacts_dir: Path, official_domains_path: Path | None = None
) -> tuple[ScoreFn, str] | None:
    """(score function, version) for the URL model, or None when it is missing or unusable."""
    loaded = _read_bundle(artifacts_dir, URL_MODEL_NAME)
    if loaded is None:
        return None
    bundle, meta = loaded
    if list(bundle.get("feature_names", [])) != list(FEATURE_NAMES):
        # Scoring with features in a different order would give confident nonsense.
        logger.warning("url model was trained on a different feature list; retrain it")
        return None
    try:
        official = OfficialIndex.from_file(official_domains_path or DEFAULT_OFFICIAL_DOMAINS_PATH)
    except Exception:
        logger.warning("official domain list could not be loaded", exc_info=True)
        return None
    model = bundle["model"]
    base = bundle.get("base_model")
    if base is not None and hasattr(base, "set_params") and "n_jobs" in base.get_params():
        # One row at a time: extra threads only add scheduling overhead inside request handlers.
        base.set_params(n_jobs=1)

    def score(url_or_domain: str) -> float:
        row = feature_vector(url_or_domain, official).reshape(1, -1)
        return float(predict_url_probabilities(model, row)[0])

    try:
        probe = score("example.com")
    except Exception:
        logger.warning("url model failed its load-time probe", exc_info=True)
        return None
    if not 0.0 <= probe <= 1.0:
        return None
    return score, meta["version"]


def load_message_model(artifacts_dir: Path) -> tuple[ScoreFn, str] | None:
    """(score function, version) for the message model, or None when it is missing or unusable."""
    loaded = _read_bundle(artifacts_dir, MESSAGE_MODEL_NAME)
    if loaded is None:
        return None
    bundle, meta = loaded
    if bundle.get("normalizer") != NORMALIZER_VERSION:
        logger.warning("message model was trained with another text normaliser; retrain it")
        return None
    model = bundle["model"]

    def score(text: str) -> float:
        return float(predict_message_probabilities(model, [text])[0])

    try:
        probe = score("hello")
    except Exception:
        logger.warning("message model failed its load-time probe", exc_info=True)
        return None
    if not 0.0 <= probe <= 1.0:
        return None
    return score, meta["version"]
