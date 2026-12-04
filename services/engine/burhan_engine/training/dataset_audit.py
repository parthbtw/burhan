"""Tracked slices for the dataset cards: quick, deterministic probe models trained on the built splits.

These are not the production models (train_message_model.py and train_url_model.py are). They are
small, fixed-seed probes that measure whether the data still carries the shortcuts the audit of
10 Nov 2026 found, so every rebuild reports the same numbers on the same data:

- messages: a format-only gradient-boosting model (no word identity) per language, a hashed
  character and word TF-IDF logistic baseline with per-family false positive rates of the held-out
  legitimate families, held-out scam recall per language, the Arabic false positive rate with and
  without a link, a near-duplicate-free Arabic test score, the machine-translation holdout, and the
  benchmark sets;
- URLs: a gradient-boosting model on the engine's own URL features, the share of benign hosts it
  flags when only the surface (scheme, www., trailing slash) changes, and false positives on ordinary
  UAE sites.

Nothing here fetches, opens, or resolves a URL.
"""

from __future__ import annotations

import logging
import re
from collections import defaultdict
from collections.abc import Mapping, Sequence
from typing import Any

import numpy as np

from burhan_engine.training import common

logger = logging.getLogger(__name__)

SEED = 0
URL_TRAIN_SAMPLE = 80_000
FORMAT_TRAIN_SAMPLE = 120_000

_URL = re.compile(r"(?:https?://|www\.)\S+|\b(?:[A-Za-z0-9\-]+\.)+[A-Za-z]{2,24}(?:/\S*)?")
_EMOJI = re.compile("[\U0001f300-\U0001faff☀-➿]")
_ARABIC = re.compile("[؀-ۿ]")
_LINK_TOKEN = re.compile(r"https?://|www\.|" + common.ARABIC_URL_TOKEN, re.IGNORECASE)
_LATIN = re.compile(r"[A-Za-z]")


def _metrics(y: np.ndarray, p: np.ndarray, threshold: float = 0.5) -> dict[str, Any]:
    from sklearn.metrics import f1_score, roc_auc_score

    if not len(y):
        return {"n": 0}
    pred = p >= threshold
    out: dict[str, Any] = {
        "n": int(len(y)),
        "positives": int(y.sum()),
        "accuracy": round(float((pred == y).mean()), 4),
    }
    if 0 < y.sum() < len(y):
        out["roc_auc"] = round(float(roc_auc_score(y, p)), 4)
        out["f1"] = round(float(f1_score(y, pred)), 4)
    if y.sum():
        out["recall"] = round(float(pred[y == 1].mean()), 4)
    if (y == 0).any():
        out["false_positive_rate"] = round(float(pred[y == 0].mean()), 4)
    return out


# Messages -----------------------------------------------------------------------------------------


def format_features(text: str) -> list[float]:
    """Surface features with no word identity: length, case, digits, punctuation, links, script."""
    n = max(1, len(text))
    words = text.split()
    letters = [c for c in text if c.isalpha()]
    nl = max(1, len(letters))
    return [
        len(text),
        len(words),
        text.count("\n"),
        sum(c.isupper() for c in text) / nl,
        sum(c.isdigit() for c in text) / n,
        sum((not c.isalnum()) and (not c.isspace()) for c in text) / n,
        len(re.findall(r" [.,!?;:]", text)),
        len(re.findall(r"[.,!?;:]", text)),
        float(text == text.lower()),
        float(bool(_URL.search(text))),
        float("http" in text.lower()),
        len(_EMOJI.findall(text)),
        sum(ord(c) > 127 for c in text) / n,
        float(text[:1].isupper()),
        float(text[-1:] in ".!?"),
        float(np.mean([len(w) for w in words])) if words else 0.0,
        float(bool(re.search(r"\s{2,}", text))),
        float(text.lower().startswith("subject")),
        len(_ARABIC.findall(text)) / n,
        float("ـ" in text),
        float(bool(re.search("[ً-ْ]", text))),
        float(bool(re.search("[٠-٩]", text))),
        float(bool(_LATIN.search(text))),
        float(bool(_LINK_TOKEN.search(text))),
    ]


def _sample(rows: Sequence[Mapping[str, Any]], limit: int) -> list[Mapping[str, Any]]:
    if len(rows) <= limit:
        return list(rows)
    rng = np.random.default_rng(SEED)
    index = np.sort(rng.choice(len(rows), size=limit, replace=False))
    return [rows[i] for i in index]


def format_only_auc(splits: Mapping[str, Sequence[Mapping[str, Any]]]) -> dict[str, Any]:
    from sklearn.ensemble import HistGradientBoostingClassifier
    from sklearn.metrics import roc_auc_score

    out: dict[str, Any] = {}
    for lang in ("en", "ar"):
        train = _sample([r for r in splits["train"] if r["lang"] == lang], FORMAT_TRAIN_SAMPLE)
        test = [r for r in splits["test"] if r["lang"] == lang]
        if not train or not test:
            continue
        x_train = np.array([format_features(r["text"]) for r in train], dtype=np.float32)
        y_train = np.array([r["label"] for r in train])
        x_test = np.array([format_features(r["text"]) for r in test], dtype=np.float32)
        y_test = np.array([r["label"] for r in test])
        model = HistGradientBoostingClassifier(max_iter=200, random_state=SEED).fit(x_train, y_train)
        prob = model.predict_proba(x_test)[:, 1]
        out[lang] = {
            "test_roc_auc": round(float(roc_auc_score(y_test, prob)), 4),
            "test_accuracy": round(float(((prob >= 0.5) == y_test).mean()), 4),
            "majority_class_accuracy": round(float(max(y_test.mean(), 1 - y_test.mean())), 4),
            "train_rows_used": len(train),
        }
    return out


class HashedBaseline:
    """Character 2-5 and word 1-2 hashed TF-IDF with a balanced logistic SGD (deterministic)."""

    def __init__(self) -> None:
        from sklearn.feature_extraction.text import HashingVectorizer, TfidfTransformer
        from sklearn.linear_model import SGDClassifier

        self.char = HashingVectorizer(
            analyzer="char_wb", ngram_range=(2, 5), n_features=2**20, alternate_sign=False, norm=None
        )
        self.word = HashingVectorizer(
            analyzer="word",
            ngram_range=(1, 2),
            n_features=2**19,
            alternate_sign=False,
            norm=None,
            token_pattern=r"(?u)\b\w+\b",
        )
        self.tfidf = TfidfTransformer(sublinear_tf=True)
        self.model = SGDClassifier(
            loss="log_loss", alpha=2e-6, max_iter=15, tol=None, random_state=SEED, class_weight="balanced"
        )

    def _vectors(self, texts: Sequence[str]) -> Any:
        from scipy.sparse import hstack

        prepared = [common.normalize_text(t[:2000]) for t in texts]
        return hstack([self.char.transform(prepared), self.word.transform(prepared)]).tocsr()

    def fit(self, rows: Sequence[Mapping[str, Any]]) -> HashedBaseline:
        matrix = self.tfidf.fit_transform(self._vectors([r["text"] for r in rows]))
        self.model.fit(matrix, np.array([r["label"] for r in rows]))
        return self

    def predict(self, texts: Sequence[str]) -> np.ndarray:
        if not texts:
            return np.zeros(0)
        return self.model.predict_proba(self.tfidf.transform(self._vectors(texts)))[:, 1]


def arabic_near_duplicate_mask(
    train: Sequence[Mapping[str, Any]], test: Sequence[Mapping[str, Any]], threshold: float = 0.8
) -> np.ndarray:
    """True for test rows with a train row at masked character 3-5-gram TF-IDF cosine >= threshold."""
    from sklearn.feature_extraction.text import TfidfVectorizer

    from burhan_engine.training.datasets import dedupe_key

    if not test or not train:
        return np.zeros(len(test), dtype=bool)
    vectorizer = TfidfVectorizer(
        analyzer="char_wb", ngram_range=(3, 5), min_df=2, sublinear_tf=True, dtype=np.float32
    )
    train_matrix = vectorizer.fit_transform([dedupe_key(r["text"]) for r in train])
    test_matrix = vectorizer.transform([dedupe_key(r["text"]) for r in test])
    hit = np.zeros(len(test), dtype=bool)
    for start in range(0, len(test), 400):
        block = test_matrix[start : start + 400] @ train_matrix.T
        hit[start : start + 400] = np.asarray(block.max(axis=1).todense()).ravel() >= threshold
    return hit


def message_tracked_slices(
    splits: Mapping[str, Sequence[Mapping[str, Any]]],
    handwritten: Sequence[str],
    family_split: Mapping[str, str],
    demo_rows: Sequence[Mapping[str, Any]],
    benchmarks: Sequence[str],
) -> dict[str, Any]:
    logger.info("audit: format-only probe")
    out: dict[str, Any] = {"format_only_gbm": format_only_auc(splits)}
    logger.info("audit: hashed TF-IDF baseline")
    baseline = HashedBaseline().fit(splits["train"])
    hand = set(handwritten)
    test, val = list(splits["test"]), list(splits["val"])
    p_test = baseline.predict([r["text"] for r in test])
    p_val = baseline.predict([r["text"] for r in val])
    y_test = np.array([r["label"] for r in test])
    out["baseline"] = {
        "model": "hashed character 2-5 and word 1-2 TF-IDF, logistic SGD, balanced, seed 0, threshold 0.5",
        "test": _metrics(y_test, p_test),
        "test_by_lang": {
            lang: _metrics(y_test[mask], p_test[mask])
            for lang in ("en", "ar", "mixed")
            if (mask := np.array([r["lang"] == lang for r in test])).any()
        },
    }
    families: dict[str, Any] = {}
    scam_recall: dict[str, Any] = {}
    for name, rows, prob in (("val", val, p_val), ("test", test, p_test)):
        by_family: defaultdict[tuple[str, str], list[int]] = defaultdict(list)
        for i, row in enumerate(rows):
            if row["source"] in hand:
                by_family[(row["family"], row["lang"] if row["lang"] != "mixed" else "en")].append(i)
        for (family, lang), index in sorted(by_family.items()):
            idx = np.array(index)
            labels = np.array([rows[i]["label"] for i in idx])
            if labels.max() == 0:
                families[f"{name}:{family}:{lang}"] = {
                    "n": len(idx),
                    "false_positive_rate": round(float((prob[idx] >= 0.5).mean()), 4),
                }
        for lang in ("en", "ar"):
            idx = np.array(
                [
                    i
                    for i, r in enumerate(rows)
                    if r["source"] in hand and r["label"] == 1 and r["lang"] == lang
                ]
            )
            if len(idx):
                scam_recall[f"{name}:{lang}"] = {
                    "n": len(idx),
                    "recall": round(float((prob[idx] >= 0.5).mean()), 4),
                    "families": sorted({rows[i]["family"] for i in idx}),
                }
    out["heldout_legit_family_fpr"] = families
    out["heldout_scam_recall"] = scam_recall
    legit_ar = [i for i, r in enumerate(test) if r["lang"] == "ar" and r["label"] == 0]
    with_link = [i for i in legit_ar if _LINK_TOKEN.search(test[i]["text"])]
    without = [i for i in legit_ar if not _LINK_TOKEN.search(test[i]["text"])]
    latin = [i for i in legit_ar if _LATIN.search(test[i]["text"])]
    out["arabic_legit_test_fpr"] = {
        "with_link": {
            "n": len(with_link),
            "fpr": round(float((p_test[with_link] >= 0.5).mean()), 4) if with_link else None,
        },
        "without_link": {
            "n": len(without),
            "fpr": round(float((p_test[without] >= 0.5).mean()), 4) if without else None,
        },
        "with_latin": {
            "n": len(latin),
            "fpr": round(float((p_test[latin] >= 0.5).mean()), 4) if latin else None,
        },
    }
    logger.info("audit: Arabic near-duplicate-free test score")
    ar_test = [i for i, r in enumerate(test) if r["lang"] == "ar"]
    ar_train = [r for r in splits["train"] if r["lang"] == "ar"]
    near = arabic_near_duplicate_mask(ar_train, [test[i] for i in ar_test])
    idx_all, idx_free = np.array(ar_test), np.array(ar_test)[~near]
    out["arabic_test_near_duplicate_free"] = {
        "definition": "Arabic test rows with no Arabic train row at masked character 3-5-gram cosine >= 0.8",
        "rows_with_neighbour": int(near.sum()),
        "share_with_neighbour": round(float(near.mean()), 4) if len(near) else None,
        "all": _metrics(y_test[idx_all], p_test[idx_all]),
        "near_duplicate_free": _metrics(y_test[idx_free], p_test[idx_free]),
    }
    mt = [i for i, r in enumerate(test) if r["source"] == "uci_sms_mt_m2m100"]
    out["machine_translation_holdout"] = {
        "source": "uci_sms_mt_m2m100 (legitimate rows only)",
        "n": len(mt),
        "false_positive_rate": round(float((p_test[mt] >= 0.5).mean()), 4) if mt else None,
    }
    bench: dict[str, Any] = {}
    for source in benchmarks:
        idx = np.array([i for i, r in enumerate(test) if r["source"] == source])
        if len(idx):
            bench[source] = _metrics(y_test[idx], p_test[idx])
    out["benchmarks"] = bench
    p_demo = baseline.predict([r["text"] for r in demo_rows])
    out["demo_checks"] = {r["id"]: round(float(p), 4) for r, p in zip(demo_rows, p_demo, strict=True)}
    return out


# URLs ---------------------------------------------------------------------------------------------

SURFACES = {
    "host": "{h}",
    "host/": "{h}/",
    "https://host": "https://{h}",
    "http://host": "http://{h}",
    "https://www.host": "https://www.{h}",
    "http://www.host/": "http://www.{h}/",
}
URL_PROBES = (
    "https://google.com",
    "https://www.google.com",
    "https://dubizzle.com",
    "https://www.dubizzle.com",
    "https://carrefouruae.com",
    "amazon.ae",
    "https://www.noon.com",
    "visitabudhabi.ae",
    "https://www.fujairah.ae/",
    "fujairah-refund.com",
)


def url_tracked_slices(splits: Mapping[str, Sequence[Any]]) -> dict[str, Any]:
    """Splits hold UrlRow objects (datasets.UrlRow)."""
    from sklearn.ensemble import HistGradientBoostingClassifier
    from sklearn.metrics import roc_auc_score

    from burhan_engine.models.url_features import OfficialIndex
    from burhan_engine.training.datasets import OFFICIAL_URL_SOURCES, canonical_url, url_bucket
    from burhan_engine.training.train_url_model import featurize_urls

    official = OfficialIndex.from_file()
    train = _sample(list(splits["train"]), URL_TRAIN_SAMPLE)
    logger.info("audit: URL features for %d train rows", len(train))
    x_train = featurize_urls([r.url for r in train], official)
    model = HistGradientBoostingClassifier(max_iter=300, random_state=SEED).fit(
        x_train, np.array([r.label for r in train])
    )
    test = list(splits["test"])
    p_test = model.predict_proba(featurize_urls([r.url for r in test], official))[:, 1]
    y_test = np.array([r.label for r in test])
    out: dict[str, Any] = {
        "model": (
            f"HistGradientBoosting on the engine URL features, {len(train):,} train rows, seed 0, "
            "threshold 0.5"
        ),
        "test": {"roc_auc": round(float(roc_auc_score(y_test, p_test)), 4), "n": len(test)},
    }
    hosts = [canonical_url(r.url) for r in test if r.label == 0 and url_bucket(r.url) == "nopath"]
    hosts = sorted(set(hosts))[:10_000]
    surface: dict[str, Any] = {}
    for name, template in SURFACES.items():
        prob = model.predict_proba(featurize_urls([template.format(h=h) for h in hosts], official))[:, 1]
        surface[name] = round(float((prob >= 0.5).mean()), 4)
    flagged = list(surface.values())
    out["surface_counterfactual"] = {
        "definition": (
            "share of benign test hosts flagged at 0.5 when the same host is written in each surface"
        ),
        "hosts": len(hosts),
        "flagged_share": surface,
        "spread_points": round(100 * (max(flagged) - min(flagged)), 2) if flagged else None,
    }
    for name in ("val", "test"):
        rows = [
            r
            for r in splits[name]
            if r.label == 0 and r.source not in OFFICIAL_URL_SOURCES and (r.uae_ae or r.uae_place)
        ]
        if rows:
            prob = model.predict_proba(featurize_urls([r.url for r in rows], official))[:, 1]
            out[f"benign_uae_commercial_{name}"] = {
                "n": len(rows),
                "false_positive_rate": round(float((prob >= 0.5).mean()), 4),
                "mean_probability": round(float(prob.mean()), 4),
            }
    prob = model.predict_proba(featurize_urls(list(URL_PROBES), official))[:, 1]
    out["probes"] = {u: round(float(p), 4) for u, p in zip(URL_PROBES, prob, strict=True)}
    return out
