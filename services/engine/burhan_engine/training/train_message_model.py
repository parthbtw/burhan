"""Train Model B, the Arabic and English scam message classifier.

Run from services/engine:

    uv run python -m burhan_engine.training.train_message_model

It reads data/processed/messages/{train,val,test,demo_checks}.jsonl, normalises every text with
common.normalize_text (the function the engine uses at inference), fits TF-IDF character and
word n-grams with balanced logistic regression, picks C on the validation split, calibrates
there with Platt (sigmoid) scaling, picks the F1-best threshold there, and writes the artifact,
its metadata, the metrics, and the model card. If the compressed artifact is over the commit
limit it retrains with a smaller vocabulary.
"""

from __future__ import annotations

import argparse
import logging
import platform
from collections.abc import Mapping, Sequence
from datetime import date
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import sklearn
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.frozen import FrozenEstimator
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score
from sklearn.pipeline import FeatureUnion, Pipeline

from burhan_engine.models.baseline import (
    BUNDLE_FORMAT,
    MAX_MESSAGE_CHARS,
    MESSAGE_MODEL_NAME,
    model_paths,
    predict_message_probabilities,
)
from burhan_engine.training import common

logger = logging.getLogger(__name__)

MESSAGE_SPLITS = ("train", "val", "test", "demo_checks")
DEFAULT_C_GRID: tuple[float, ...] = (1.0, 4.0, 16.0)
DEFAULT_CHAR_MAX_FEATURES = 300_000
DEFAULT_WORD_MAX_FEATURES = 150_000
DEFAULT_MIN_DF = 2
DEFAULT_MAX_ATTEMPTS = 3
DEMO_TEXT_CHARS = 160
LANGS = ("en", "ar", "mixed")


class ArtifactTooLargeError(RuntimeError):
    """The compressed model stayed over the size limit even after shrinking the vocabulary."""


def load_message_splits(data_dir: Path) -> dict[str, list[dict[str, Any]]]:
    splits: dict[str, list[dict[str, Any]]] = {}
    for name in MESSAGE_SPLITS:
        rows = common.load_split(data_dir, name, required=name in ("train", "val", "test"))
        if rows is None:
            continue
        keep = []
        for row in rows:
            if not isinstance(row.get("text"), str) or not row["text"].strip():
                continue
            # Demo checks may be unlabelled; every other split must carry a 0 or 1 label.
            if name != "demo_checks" and row.get("label") not in (0, 1):
                continue
            keep.append(row)
        splits[name] = keep
    for name in ("train", "val"):
        labels = {int(row["label"]) for row in splits[name]}
        if labels != {0, 1}:
            raise ValueError(f"The {name} split needs both scam and legitimate rows to train on.")
    return splits


def build_vectorizer(char_max_features: int, word_max_features: int, min_df: int) -> FeatureUnion:
    """Character n-grams handle Arabic and English without a tokenizer; word n-grams add phrases."""
    return FeatureUnion(
        [
            (
                "char",
                TfidfVectorizer(
                    analyzer="char_wb",
                    ngram_range=(2, 5),
                    sublinear_tf=True,
                    min_df=min_df,
                    max_features=char_max_features,
                    lowercase=False,
                    dtype=np.float32,
                ),
            ),
            (
                "word",
                TfidfVectorizer(
                    analyzer="word",
                    ngram_range=(1, 2),
                    sublinear_tf=True,
                    min_df=min_df,
                    max_features=word_max_features,
                    lowercase=False,
                    token_pattern=r"(?u)\b\w+\b",
                    dtype=np.float32,
                ),
            ),
        ]
    )


def vocabulary_sizes(vectorizer: FeatureUnion) -> dict[str, int]:
    return {name: len(step.vocabulary_) for name, step in vectorizer.transformer_list}


def select_c(
    x_train: Any, y_train: np.ndarray, x_val: Any, y_val: np.ndarray, c_grid: Sequence[float]
) -> tuple[LogisticRegression, float, list[dict[str, float]]]:
    """Fit one logistic regression per C and keep the best validation PR-AUC (ties go to smaller C)."""
    best: tuple[float, float, LogisticRegression] | None = None
    scores = []
    for c_value in sorted(c_grid):
        clf = LogisticRegression(C=c_value, class_weight="balanced", solver="liblinear", max_iter=2000)
        clf.fit(x_train, y_train)
        score = float(average_precision_score(y_val, clf.decision_function(x_val)))
        scores.append({"C": c_value, "val_pr_auc": round(score, 4)})
        if best is None or score > best[0]:
            best = (score, c_value, clf)
    assert best is not None
    return best[2], best[1], scores


def fit_under_size_limit(
    train_texts: Sequence[str],
    y_train: np.ndarray,
    val_texts: Sequence[str],
    y_val: np.ndarray,
    model_path: Path,
    bundle_extra: Mapping[str, Any],
    *,
    c_grid: Sequence[float],
    char_max_features: int,
    word_max_features: int,
    min_df: int,
    size_limit_bytes: int,
    max_attempts: int,
) -> dict[str, Any]:
    """Fit, calibrate, pick the threshold, and save; shrink the vocabulary while the file is too big."""
    tmp_path = model_path.with_name(model_path.name + ".tmp")
    model_path.parent.mkdir(parents=True, exist_ok=True)
    char_cap, word_cap = char_max_features, word_max_features
    attempts = []
    try:
        for _ in range(max_attempts):
            vectorizer = build_vectorizer(char_cap, word_cap, min_df)
            x_train = vectorizer.fit_transform(train_texts)
            x_val = vectorizer.transform(val_texts)
            clf, c_value, c_scores = select_c(x_train, y_train, x_val, y_val, c_grid)
            pipeline = Pipeline([("features", vectorizer), ("clf", clf)])
            calibrated = CalibratedClassifierCV(FrozenEstimator(pipeline), method="sigmoid")
            calibrated.fit(list(val_texts), y_val)
            val_prob = predict_message_probabilities(calibrated, val_texts, normalized=True)
            threshold = common.best_f1_threshold(y_val, val_prob)
            vocab = vocabulary_sizes(vectorizer)
            bundle = {**bundle_extra, "format": BUNDLE_FORMAT, "model": calibrated, "threshold": threshold}
            joblib.dump(bundle, tmp_path, compress=3)
            size = tmp_path.stat().st_size
            attempts.append({"char_max_features": char_cap, "word_max_features": word_cap, "bytes": size})
            if size <= size_limit_bytes:
                tmp_path.replace(model_path)
                return {
                    "model": calibrated,
                    "threshold": threshold,
                    "C": c_value,
                    "c_grid_scores": c_scores,
                    "vocabulary": vocab,
                    "char_max_features": char_cap,
                    "word_max_features": word_cap,
                    "artifact_bytes": size,
                    "size_attempts": attempts,
                }
            logger.warning("artifact is %d bytes, over %d; shrinking the vocabulary", size, size_limit_bytes)
            # Halve what was actually kept, not the cap: a cap above the real vocabulary size would
            # leave the next attempt identical.
            char_cap = max(1000, min(char_cap, vocab["char"]) // 2)
            word_cap = max(1000, min(word_cap, vocab["word"]) // 2)
    finally:
        tmp_path.unlink(missing_ok=True)
    raise ArtifactTooLargeError(
        f"model stayed over {size_limit_bytes} bytes after {max_attempts} attempts: {attempts}"
    )


def _prepare(text: str) -> str:
    # Same cut as the engine applies at inference, so long emails look the same in both places.
    return common.normalize_text(text[:MAX_MESSAGE_CHARS])


def _lang_key(row: Mapping[str, Any]) -> str:
    lang = row.get("lang")
    return lang if lang in LANGS else "other"


def _is_handwritten(row: Mapping[str, Any]) -> bool:
    return str(row.get("source", "")).startswith("synthetic_")


def benchmark_sources_of(manifest: Mapping[str, Any] | None) -> frozenset[str]:
    """The benchmark sources that the dataset build puts in the test split only."""
    sources = (manifest or {}).get("test_only_sources") or []
    return frozenset(str(source) for source in sources if isinstance(source, str))


def evaluate_message_model(
    model: Any,
    threshold: float,
    splits: Mapping[str, list[dict[str, Any]]],
    normalized: Mapping[str, list[str]],
    test_only_sources: frozenset[str] = frozenset(),
) -> dict[str, Any]:
    """Every metric in the metrics file except the data summary.

    test_only_sources are the benchmark sources the dataset manifest keeps out of train and val.
    They are reported on their own, because the overall test split shares sources and formats with
    the training data and so understates the error rate on new traffic.
    """
    result: dict[str, Any] = {}
    train_families = {row.get("family") for row in splits["train"]}
    for name in ("val", "test"):
        rows = splits[name]
        y = common.labels_of(rows)
        prob = predict_message_probabilities(model, normalized[name], normalized=True)
        entry = common.binary_metrics(y, prob, threshold)
        if name == "test":
            entry["by_lang"] = common.grouped_metrics([_lang_key(row) for row in rows], y, prob, threshold)
            entry["by_synthetic"] = common.grouped_metrics(
                ["synthetic" if row.get("synthetic") else "real" for row in rows], y, prob, threshold
            )
            entry["by_channel"] = common.grouped_metrics(
                [row.get("channel") for row in rows], y, prob, threshold
            )
            # Families are only meaningful for the hand-written sets: public rows carry their source
            # slug or a near-duplicate cluster id (templated Arabic sources), which is not a family.
            handwritten = np.asarray([_is_handwritten(row) for row in rows], dtype=bool)
            by_family = common.grouped_metrics(
                [
                    row.get("family") if keep else "public (not a family)"
                    for row, keep in zip(rows, handwritten, strict=True)
                ],
                y,
                prob,
                threshold,
            )
            by_family.pop("public (not a family)", None)
            for family, metrics in by_family.items():
                metrics["held_out"] = family not in {str(f) for f in train_families if f not in (None, "")}
            entry["by_family"] = by_family
            heldout_mask = np.asarray(
                [
                    keep and row.get("family") not in train_families and row.get("family") not in (None, "")
                    for row, keep in zip(rows, handwritten, strict=True)
                ],
                dtype=bool,
            )
            held = sorted(
                {str(row.get("family")) for row, keep in zip(rows, heldout_mask, strict=True) if keep}
            )
            entry["heldout_families"] = {
                "families": held,
                **(
                    common.binary_metrics(y[heldout_mask], prob[heldout_mask], threshold)
                    if held
                    else {"n": 0}
                ),
            }
            sources = [str(row.get("source")) for row in rows]
            bench = np.asarray([source in test_only_sources for source in sources], dtype=bool)
            if bench.any():
                by_bench = common.grouped_metrics(
                    [source if keep else "other" for source, keep in zip(sources, bench, strict=True)],
                    y,
                    prob,
                    threshold,
                )
                by_bench.pop("other", None)
                entry["test_only_benchmarks"] = {
                    "all": common.binary_metrics(y[bench], prob[bench], threshold),
                    "by_source": by_bench,
                }
        result[name] = entry
    demo_rows = splits.get("demo_checks")
    if demo_rows:
        prob = predict_message_probabilities(model, normalized["demo_checks"], normalized=True)
        predictions = [
            {
                "id": row.get("id"),
                "lang": row.get("lang"),
                "channel": row.get("channel"),
                "label": row.get("label"),
                "probability": round(float(p), 4),
                "flagged": bool(p >= threshold),
                "text": row["text"][:DEMO_TEXT_CHARS],
            }
            for row, p in zip(demo_rows, prob, strict=True)
        ]
        labelled = [i for i, row in enumerate(demo_rows) if row.get("label") in (0, 1)]
        demo: dict[str, Any] = {"predictions": predictions}
        if labelled:
            y_demo = np.asarray([int(demo_rows[i]["label"]) for i in labelled])
            demo["metrics"] = common.binary_metrics(y_demo, prob[labelled], threshold)
        result["demo_checks"] = demo
    return result


def data_summary(splits: Mapping[str, list[dict[str, Any]]], manifest_sha: str | None) -> dict[str, Any]:
    return {
        "manifest_sha256": manifest_sha,
        "splits": {
            name: common.summarize_rows(rows, by=("lang", "source", "channel"))
            for name, rows in splits.items()
            if name != "demo_checks"
        },
    }


def build_metrics(
    meta: Mapping[str, Any], evaluation: Mapping[str, Any], data: Mapping[str, Any], generated_by: str
) -> dict[str, Any]:
    return {
        "model": MESSAGE_MODEL_NAME,
        "version": meta["version"],
        "generated_at": common.now_dubai().isoformat(),
        "generated_by": generated_by,
        "algorithm": meta["algorithm"],
        "calibration": meta["calibration"],
        "threshold": meta["threshold"],
        **evaluation,
        "data": data,
    }


def synthetic_language_notes(train_summary: Mapping[str, Any]) -> list[str]:
    """Plain statements about how synthetic each language is, for the Limits section."""
    notes = []
    names = {"ar": "Arabic", "en": "English", "mixed": "Mixed Arabic and English"}
    for lang, info in train_summary.get("by_lang", {}).items():
        share = info.get("synthetic_share")
        if share is None or lang not in names:
            continue
        if share >= 0.999:
            notes.append(
                f"All {names[lang]} training examples are synthetic ({info['rows']} rows). Accuracy on real "
                f"{names[lang]} messages has not been measured yet."
            )
        elif share >= 0.5:
            notes.append(
                f"{names[lang]} training data is mostly synthetic ({share:.0%} of {info['rows']} rows), so "
                f"the {names[lang]} test numbers mostly measure how well the model learned the templates."
            )
    return notes


def hard_legit_family_notes(metrics: Mapping[str, Any], limit: float = 0.1) -> list[str]:
    """Name the genuine message families the model flags most, so the card states them plainly."""
    families = metrics.get("test", {}).get("by_family", {}) or {}
    hard = sorted(
        (
            (name, row["false_positive_rate"])
            for name, row in families.items()
            if isinstance(row, Mapping)
            and row.get("false_positive_rate") is not None
            and row["false_positive_rate"] >= limit
        ),
        key=lambda item: -item[1],
    )
    if not hard:
        return []
    listed = ", ".join(f"{name} ({rate:.0%})" for name, rate in hard[:5])
    return [
        "Genuine messages that talk about scams, payments, or offers are the hardest case. Families flagged "
        f"wrongly at {limit:.0%} or more on the test split: {listed}. The Registry, the Seal, and the "
        "red-flag rules carry these cases in the product, and a person reviews before anything is confirmed."
    ]


# What the genuine rows of a benchmark are, for the Limits line, where it has been checked by hand.
BENCHMARK_LEGIT_NOTES = {
    "scamguardbench": "; its genuine rows are ordinary bank, tax, utility and delivery notices"
}


def benchmark_notes(metrics: Mapping[str, Any]) -> list[str]:
    """State how much higher the false positive rate is on the benchmarks no training row came from."""
    test = metrics.get("test", {}) or {}
    bench = test.get("test_only_benchmarks") or {}
    by_source = {
        name: row
        for name, row in (bench.get("by_source") or {}).items()
        if isinstance(row, Mapping) and row.get("false_positive_rate") is not None
    }
    if not by_source:
        return []
    worst_name, worst = max(by_source.items(), key=lambda item: item[1]["false_positive_rate"])
    others = [row["false_positive_rate"] for name, row in by_source.items() if name != worst_name]
    rest = ""
    if others:
        low, high = min(others), max(others)
        span = f"{low:.0%}" if low == high else f"{low:.0%} to {high:.0%}"
        rest = f", and {span} on the other benchmarks"
    total = sum(int(row.get("n") or 0) for row in (bench.get("by_source") or {}).values())
    share = f", about {total / test['n']:.1%} of the test split," if test.get("n") else ""
    overall = test.get("false_positive_rate")
    overall_text = f" of {overall:.1%}" if overall is not None else ""
    return [
        f"The Test row shares sources and formats with the training data, so its false positive rate"
        f"{overall_text} understates what new traffic will see. The test-only benchmarks{share} come from "
        f"sources with no training rows. At this threshold their false positive rate is "
        f"{worst['false_positive_rate']:.0%} on {worst_name} ({worst.get('n')} rows"
        f"{BENCHMARK_LEGIT_NOTES.get(worst_name, '')}){rest}."
    ]


def render_message_card(meta: Mapping[str, Any], metrics: Mapping[str, Any]) -> str:
    """The model card, filled from the metadata and the metrics file."""
    data = metrics.get("data", {})
    splits = data.get("splits", {})
    train = splits.get("train", {})
    threshold = meta["threshold"]
    lines = [
        f"# Model card: {MESSAGE_MODEL_NAME}",
        "",
        "Burhan Engine Model B: the Arabic and English scam message classifier, and the offline fallback "
        "when the transformer (Model C) is not installed. The training script writes this card from the "
        "metrics file; change the template in burhan_engine/training/train_message_model.py, not this file.",
        "",
        common.md_table(
            ("Field", "Value"),
            [
                ("Version", meta["version"]),
                ("Trained at", meta["trained_at"]),
                (
                    "Algorithm",
                    "TF-IDF character n-grams (2 to 5, char_wb) plus word n-grams (1 to 2), logistic "
                    f"regression with balanced class weights, C = {meta['C']}",
                ),
                (
                    "Vocabulary",
                    f"{meta['vocabulary']['char']} character and {meta['vocabulary']['word']} word n-grams",
                ),
                ("Calibration", "sigmoid (Platt) scaling on the validation split"),
                ("Decision threshold", threshold),
                ("Text normaliser", meta["normalizer"]),
                ("Data manifest SHA-256", meta.get("data_manifest_sha256") or "no manifest found"),
            ],
        ),
        "",
        "## Purpose",
        "",
        "Scores how likely a message (SMS, email, or chat) is a scam, in Arabic, English, or a mix. The "
        "output is a calibrated probability that feeds the risk fusion as s_msg."
        " Before vectorising, every text goes through the same normaliser the engine uses: Unicode NFKC, "
        "invisible characters removed, Arabic letter forms unified, diacritics and tatweel removed, "
        "Arabic digits converted, lowercase, links replaced by their domain words, and long numbers "
        "masked.",
        "",
        "## Data",
        "",
        common.md_table(
            ("Split", "Rows", "Scam", "Legitimate", "Synthetic share"),
            [
                (
                    name,
                    info.get("rows"),
                    info.get("positives"),
                    info.get("negatives"),
                    info.get("synthetic_share"),
                )
                for name, info in splits.items()
            ],
        ),
        "",
        "Training rows by language:",
        "",
        common.md_table(
            ("Language", "Rows", "Scam", "Synthetic share"),
            [
                (lang, i["rows"], i["positives"], i["synthetic_share"])
                for lang, i in train.get("by_lang", {}).items()
            ],
        ),
        "",
        "Training rows by source:",
        "",
        common.md_table(
            ("Source", "Rows", "Scam", "Synthetic share"),
            [
                (source, i["rows"], i["positives"], i["synthetic_share"])
                for source, i in list(train.get("by_source", {}).items())[:20]
            ],
        ),
        "",
    ]
    summary = meta.get("manifest_summary") or {}
    sources = summary.get("sources") or []
    if sources:
        lines += [
            "Sources recorded in the dataset manifest:",
            "",
            common.md_table(("Source", "Licence", "URL"), sources),
            "",
        ]
    lines += ["## Split method", ""]
    notes = summary.get("notes") or []
    lines += [f"- {note}" for note in notes] or [
        "- Synthetic messages are split by template family, so some families appear only in the test split "
        "(the held-out family numbers below).",
    ]
    lines += [
        "- C, calibration, and the threshold all use the validation split; the test split is only used for "
        "the numbers below.",
        "",
        "## Metrics",
        "",
        f"The threshold {threshold:.4f} was chosen on the validation split to maximise F1. ROC-AUC and "
        "PR-AUC do not depend on it.",
        "",
    ]
    test = metrics.get("test", {})
    rows = [common.metrics_row("Validation", metrics.get("val")), common.metrics_row("Test", test)]
    for lang, sub in test.get("by_lang", {}).items():
        rows.append(common.metrics_row(f"Test, {lang}", sub))
    for flag, sub in test.get("by_synthetic", {}).items():
        rows.append(common.metrics_row(f"Test, {flag}", sub))
    heldout = test.get("heldout_families", {})
    rows.append(common.metrics_row("Test, held-out template families", heldout))
    bench = test.get("test_only_benchmarks") or {}
    # Per-source rows come first: the sources differ in calibration, which lowers the pooled ROC-AUC.
    for source, sub in (bench.get("by_source") or {}).items():
        rows.append(common.metrics_row(f"Test-only benchmark, {source}", sub))
    if bench.get("all"):
        rows.append(
            common.metrics_row("Test-only benchmarks, pooled (sources differ in calibration)", bench["all"])
        )
    lines += [common.md_table(common.METRICS_HEADERS, rows), ""]
    if heldout.get("families"):
        lines += ["Held-out families: " + ", ".join(heldout["families"][:40]) + ".", ""]
    demo = metrics.get("demo_checks", {})
    if demo.get("predictions"):
        lines += [
            "### Demo checks",
            "",
            common.md_table(
                ("Id", "Language", "Label", "Probability", "Flagged"),
                [
                    (p["id"], p["lang"], p["label"], p["probability"], p["flagged"])
                    for p in demo["predictions"][:40]
                ],
            ),
            "",
        ]
    limits = synthetic_language_notes(train)
    limits += [
        "A bag of character and word n-grams: it reacts to wording, not meaning. A scam written in words the "
        "training data never used can score low, and a genuine message that borrows scam wording can score "
        "high.",
        "Synthetic messages come from templates. The held-out family row shows how well it handles template "
        "families it never saw; real scams vary more than templates do.",
        "Calibration was fitted on the validation split and can drift on traffic that looks different from "
        "the training sources.",
        "Arabic SMS in the training data is mostly machine-translated or machine-written; natural Arabic SMS "
        "is a small share. Arabic scores on real traffic can be lower than the Arabic test numbers suggest.",
        "The UAE-specific scam examples are hand-written and template-built for this project, not collected "
        "from real victims; a pilot should retrain on real, consented reports.",
    ]
    limits += benchmark_notes(metrics)
    limits += hard_legit_family_notes(metrics)
    lines += ["## Limits", ""] + [f"- {item}" for item in limits] + [""]
    lines += [
        "## Intended use",
        "",
        "One input to the risk fusion for Burhan Verify checks and Signal Inbox triage, used when the "
        "transformer model is not installed. It explains nothing by itself; the red-flag detectors and "
        "highlights do that.",
        "",
        "## Human oversight",
        "",
        "The model never decides Confirmed fake. On its own its score can make a check Suspicious at most; "
        "Confirmed fake needs a case verified by a human analyst or a match with an indicator a human "
        "confirmed.",
        "",
    ]
    return "\n".join(lines)


def _paths(artifacts_dir: Path, cards_dir: Path) -> dict[str, Path]:
    model_path, meta_path = model_paths(artifacts_dir, MESSAGE_MODEL_NAME)
    return {
        "model": model_path,
        "meta": meta_path,
        "metrics": artifacts_dir / f"{MESSAGE_MODEL_NAME}.metrics.json",
        "card": cards_dir / f"{MESSAGE_MODEL_NAME}.md",
    }


def train_message_model(
    data_dir: Path = common.DEFAULT_MESSAGE_DATA_DIR,
    artifacts_dir: Path = common.DEFAULT_ARTIFACTS_DIR,
    cards_dir: Path = common.DEFAULT_CARDS_DIR,
    *,
    c_grid: Sequence[float] = DEFAULT_C_GRID,
    char_max_features: int = DEFAULT_CHAR_MAX_FEATURES,
    word_max_features: int = DEFAULT_WORD_MAX_FEATURES,
    min_df: int = DEFAULT_MIN_DF,
    size_limit_bytes: int = common.ARTIFACT_SIZE_LIMIT_BYTES,
    max_attempts: int = DEFAULT_MAX_ATTEMPTS,
    today: date | None = None,
) -> dict[str, Any]:
    """Train, calibrate, evaluate, and save Model B. Returns the metadata, metrics, and file paths."""
    trained_at = common.now_dubai()
    today = today or trained_at.date()
    splits = load_message_splits(data_dir)
    manifest, manifest_sha = common.read_manifest(data_dir)
    normalized = {name: [_prepare(row["text"]) for row in rows] for name, rows in splits.items()}
    y_train = common.labels_of(splits["train"])
    y_val = common.labels_of(splits["val"])

    version = f"msg-tfidf-lr-{today.isoformat()}"
    paths = _paths(artifacts_dir, cards_dir)
    fitted = fit_under_size_limit(
        normalized["train"],
        y_train,
        normalized["val"],
        y_val,
        paths["model"],
        {"name": MESSAGE_MODEL_NAME, "version": version, "normalizer": common.NORMALIZER_VERSION},
        c_grid=c_grid,
        char_max_features=char_max_features,
        word_max_features=word_max_features,
        min_df=min_df,
        size_limit_bytes=size_limit_bytes,
        max_attempts=max_attempts,
    )
    model, threshold = fitted["model"], fitted["threshold"]

    meta: dict[str, Any] = {
        "name": MESSAGE_MODEL_NAME,
        "version": version,
        "algorithm": "tfidf_char_word_logistic_regression",
        "algorithm_version": sklearn.__version__,
        "normalizer": common.NORMALIZER_VERSION,
        "calibration": "sigmoid",
        "threshold": round(threshold, 6),
        "C": fitted["C"],
        "c_grid_scores": fitted["c_grid_scores"],
        "vocabulary": fitted["vocabulary"],
        "char_max_features": fitted["char_max_features"],
        "word_max_features": fitted["word_max_features"],
        "min_df": min_df,
        "size_attempts": fitted["size_attempts"],
        "artifact_bytes": paths["model"].stat().st_size,
        "trained_at": trained_at.isoformat(),
        "data_dir": common.display_path(data_dir),
        "data_manifest_sha256": manifest_sha,
        "manifest_summary": common.manifest_summary(manifest),
        "rows": {name: len(rows) for name, rows in splits.items()},
        "python_version": platform.python_version(),
        "metrics_file": paths["metrics"].name,
        "card_file": common.display_path(paths["card"]),
    }
    common.write_json(paths["meta"], meta)
    evaluation = evaluate_message_model(model, threshold, splits, normalized, benchmark_sources_of(manifest))
    metrics = build_metrics(meta, evaluation, data_summary(splits, manifest_sha), "train_message_model")
    common.write_json(paths["metrics"], metrics)
    common.write_text(paths["card"], render_message_card(meta, metrics))
    logger.info(
        "wrote %s (%d bytes), test ROC-AUC %s",
        paths["model"].name,
        meta["artifact_bytes"],
        metrics["test"]["roc_auc"],
    )
    return {"meta": meta, "metrics": metrics, "paths": paths}


def evaluate_saved_message_model(
    artifacts_dir: Path = common.DEFAULT_ARTIFACTS_DIR,
    cards_dir: Path = common.DEFAULT_CARDS_DIR,
    data_dir: Path = common.DEFAULT_MESSAGE_DATA_DIR,
    *,
    write_card: bool = True,
) -> dict[str, Any]:
    """Re-score the saved artifact on the current splits and rewrite its metrics (and card)."""
    paths = _paths(artifacts_dir, cards_dir)
    meta = common.read_json(paths["meta"])
    bundle = joblib.load(paths["model"])
    if bundle.get("normalizer") != common.NORMALIZER_VERSION:
        raise ValueError("The saved message model used another text normaliser; retrain it instead.")
    splits = load_message_splits(data_dir)
    manifest, manifest_sha = common.read_manifest(data_dir)
    normalized = {
        name: [_prepare(row["text"]) for row in rows] for name, rows in splits.items() if name != "train"
    }
    evaluation = evaluate_message_model(
        bundle["model"], float(meta["threshold"]), splits, normalized, benchmark_sources_of(manifest)
    )
    metrics = build_metrics(meta, evaluation, data_summary(splits, manifest_sha), "evaluate")
    if manifest_sha != meta.get("data_manifest_sha256"):
        metrics["warning"] = "The data manifest changed since training; these numbers use the new splits."
    common.write_json(paths["metrics"], metrics)
    if write_card:
        common.write_text(paths["card"], render_message_card(meta, metrics))
    return metrics


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Train the Burhan scam message classifier (Model B).")
    parser.add_argument("--data-dir", type=Path, default=common.DEFAULT_MESSAGE_DATA_DIR)
    parser.add_argument("--artifacts-dir", type=Path, default=common.DEFAULT_ARTIFACTS_DIR)
    parser.add_argument("--cards-dir", type=Path, default=common.DEFAULT_CARDS_DIR)
    parser.add_argument("--c-grid", type=float, nargs="+", default=list(DEFAULT_C_GRID))
    parser.add_argument("--char-max-features", type=int, default=DEFAULT_CHAR_MAX_FEATURES)
    parser.add_argument("--word-max-features", type=int, default=DEFAULT_WORD_MAX_FEATURES)
    parser.add_argument("--min-df", type=int, default=DEFAULT_MIN_DF)
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    result = train_message_model(
        args.data_dir,
        args.artifacts_dir,
        args.cards_dir,
        c_grid=args.c_grid,
        char_max_features=args.char_max_features,
        word_max_features=args.word_max_features,
        min_df=args.min_df,
    )
    meta, test = result["meta"], result["metrics"]["test"]
    by_lang = {lang: m.get("f1") for lang, m in test.get("by_lang", {}).items()}
    print(
        f"{meta['version']}: C {meta['C']}, threshold {meta['threshold']:.4f}, "
        f"test ROC-AUC {test['roc_auc']}, PR-AUC {test['pr_auc']}, F1 {test['f1']}, F1 by language {by_lang}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
