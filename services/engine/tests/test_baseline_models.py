"""Tests for the baseline models: text normalisation, metrics helpers, trainers, loaders, evaluation.

The trainers run on small fixture datasets written to tmp_path, never on the real data, so the
tests stay fast and do not depend on the dataset build.
"""

from __future__ import annotations

import json
import random
from datetime import date
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pytest

from burhan_engine.models.baseline import (
    MESSAGE_MODEL_NAME,
    PROB_CEIL,
    PROB_FLOOR,
    URL_MODEL_NAME,
    load_message_model,
    load_url_model,
)
from burhan_engine.training import common
from burhan_engine.training.evaluate import evaluate_all
from burhan_engine.training.train_message_model import ArtifactTooLargeError, train_message_model
from burhan_engine.training.train_url_model import (
    choose_class_weight,
    fit_classifier,
    load_official_domains,
    train_url_model,
)

TODAY = date(2026, 11, 10)
TINY_LGBM = {"n_estimators": 80, "num_leaves": 15, "min_child_samples": 5, "learning_rate": 0.1, "n_jobs": 1}
DASHES = (chr(0x2014), chr(0x2013))


# Fixture datasets ----------------------------------------------------------------------------

SYLLABLES = ["ka", "lo", "mi", "ra", "ne", "to", "su", "vi", "del", "mar", "pon", "rik", "sel", "tan", "ver"]
OFFICIAL = [
    "fujairah.ae",
    "mof.gov.ae",
    "tax.gov.ae",
    "icp.gov.ae",
    "dubaipolice.gov.ae",
    "sharjah.ae",
    "ajman.ae",
    "dewa.gov.ae",
    "uaepass.ae",
    "rta.ae",
]
ENTITY_SPLIT = {"train": OFFICIAL[:6], "val": OFFICIAL[6:8], "test": OFFICIAL[8:]}


def _word(rng: random.Random, parts: int = 3) -> str:
    return "".join(rng.choice(SYLLABLES) for _ in range(parts))


def _write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows), encoding="utf-8")


def _url_row(
    url: str, label: int, source: str, group: str, *, synthetic: bool = False, brand: str | None = None
):
    kind = "url" if "/" in url else "domain"
    return {
        "url": url,
        "label": label,
        "source": source,
        "synthetic": synthetic,
        "group": group,
        "kind": kind,
        "target_brand": brand,
    }


def _lookalikes(domain: str, rng: random.Random) -> list[str]:
    label = domain.split(".")[0]
    typo = label[:2] + label[3:]
    return [
        f"{label}-refund.com",
        f"{label}pay.xyz",
        f"{label}-fees.net",
        f"secure-{label}.top",
        f"{label}.ae.secure-pay.xyz",
        f"{typo}.ae",
        f"{label}-gov.com",
        f"https://{label}-portal.online/login",
        f"https://{label}-fine.site/pay?id={rng.randint(1, 999)}",
        f"https://verify-{label}.click/update.php",
        f"{label}.com",
        f"https://{label}-claim.live/refund",
    ]


def make_url_dataset(root: Path) -> tuple[Path, Path]:
    """Splits by group like the real dataset: an official entity's rows all land in one split."""
    rng = random.Random(7)
    splits: dict[str, list[dict[str, Any]]] = {"train": [], "val": [], "test": [], "test_hard": []}
    for split, domains in ENTITY_SPLIT.items():
        for domain in domains:
            group = f"entity:{domain}"
            label = domain.split(".")[0]
            splits[split].append(_url_row(domain, 0, "uae_official", group))
            splits[split].append(_url_row(f"https://www.{domain}/en/services", 0, "uae_official", group))
            for fake in _lookalikes(domain, rng):
                splits[split].append(
                    _url_row(fake, 1, "synthetic_lookalike", group, synthetic=True, brand=label)
                )
    counts = {"train": (300, 100), "val": (60, 25), "test": (60, 25)}
    serial = 0
    for split, (benign, phish) in counts.items():
        for _ in range(benign):
            serial += 1
            word = _word(rng)
            url = f"{word}.com" if serial % 2 else f"https://{word}.org/{_word(rng, 2)}"
            splits[split].append(_url_row(url, 0, "tranco", f"benign:{serial}"))
        for _ in range(phish):
            serial += 1
            word = _word(rng, 2)
            url = (
                f"http://{word}-login-verify.xyz/account/update.php?id={serial}"
                if serial % 2
                else f"secure-{word}-wallet.top"
            )
            splits[split].append(_url_row(url, 1, "openphish", f"phish:{serial}"))
    cyrillic_a = chr(0x0430)
    for domain in ENTITY_SPLIT["test"]:
        label = domain.split(".")[0]
        group = f"entity:{domain}"
        swapped = label.replace("a", cyrillic_a, 1)
        splits["test_hard"].append(_url_row(f"{swapped}.ae", 1, "synthetic_lookalike", group, synthetic=True))
        splits["test_hard"].append(_url_row(f"https://eservices.{domain}/pay", 0, "uae_official", group))
    data_dir = root / "urls"
    for split, rows in splits.items():
        rng.shuffle(rows)
        _write_jsonl(data_dir / f"{split}.jsonl", rows)
    (data_dir / "manifest.json").write_text(
        json.dumps(
            {"split_method": "group split by entity", "sources": [{"name": "fixture", "license": "test"}]}
        ),
        encoding="utf-8",
    )
    official_source = root / "interim" / "uae_official.jsonl"
    _write_jsonl(
        official_source,
        [_url_row(domain, 0, "uae_official", f"entity:{domain}") for domain in OFFICIAL]
        + [_url_row("phish.example", 1, "openphish", "x")],
    )
    return data_dir, official_source


ENTITIES_EN = ["Fujairah Finance Department", "Ministry of Finance", "Federal Tax Authority", "Dubai Police"]
ENTITIES_AR = ["دائرة المالية في الفجيرة", "وزارة المالية", "الهيئة الاتحادية للضرائب", "شرطة دبي"]
MESSAGE_FAMILIES: dict[str, tuple[str, int, str]] = {
    "en_refund": (
        "en",
        1,
        "{en}: You have a pending fee refund of AED {amt}. Claim it within 24 hours: https://{slug}-refund.com/claim",
    ),
    "en_fine": (
        "en",
        1,
        "Final notice from {en}: your fine of AED {amt} is overdue. Pay now at https://pay-{slug}.top or "
        "your account will be suspended.",
    ),
    "en_otp": (
        "en",
        1,
        "{en} security team: to stop the suspension reply with the OTP code and card number now.",
    ),
    "en_appt": ("en", 0, "{en}: your appointment on day {day} is confirmed. No action is needed."),
    "en_receipt": ("en", 0, "{en}: we received your payment of AED {amt}. Reference {ref}. Thank you."),
    "en_renew": (
        "en",
        0,
        "Reminder from {en}: your licence renewal is due on day {day}. Renew in the official app.",
    ),
    "ar_refund": (
        "ar",
        1,
        "{ar}: لديك استرداد رسوم بقيمة {amt} درهم. اطلبه خلال 24 ساعة عبر https://{slug}-refund.com",
    ),
    "ar_fine": (
        "ar",
        1,
        "إشعار أخير: مخالفة بقيمة {amt} درهم غير مدفوعة. ادفع الآن عبر https://pay-{slug}.top فوراً",
    ),
    "ar_appt": ("ar", 0, "{ar}: تم تأكيد موعدك يوم {day}. شكراً لكم."),
    "ar_receipt": ("ar", 0, "{ar}: تم استلام دفعتك بقيمة {amt} درهم. الرقم المرجعي {ref}."),
    "mixed_refund": (
        "mixed",
        1,
        "عزيزي العميل your refund of AED {amt} جاهز. Click https://{slug}-refund.com خلال 24 ساعة",
    ),
    "mixed_appt": ("mixed", 0, "تم تأكيد your appointment يوم {day}. شكراً"),
}
HELD_OUT_FAMILIES = {"en_otp", "en_renew"}


def make_message_dataset(root: Path) -> Path:
    rng = random.Random(11)
    splits: dict[str, list[dict[str, Any]]] = {"train": [], "val": [], "test": []}
    serial = 0
    for family, (lang, label, template) in MESSAGE_FAMILIES.items():
        for _ in range(40):
            serial += 1
            entity = rng.randrange(len(ENTITIES_EN))
            text = template.format(
                en=ENTITIES_EN[entity],
                ar=ENTITIES_AR[entity],
                slug=ENTITIES_EN[entity].split()[0].lower(),
                amt=rng.choice([150, 250, 350, 420, 900]),
                day=rng.randint(1, 28),
                ref=rng.randint(10_000_000, 99_999_999),
            )
            real = family == "en_receipt"
            row = {
                "id": f"msg-{serial}",
                "text": text,
                "label": label,
                "label_kind": "scam" if label else "legit",
                "lang": lang,
                "channel": "sms",
                "source": "fixture_real" if real else "synthetic_templates",
                "synthetic": not real,
                "family": family,
            }
            if family in HELD_OUT_FAMILIES:
                split = "test"
            else:
                split = rng.choices(["train", "val", "test"], weights=[6, 2, 2])[0]
            splits[split].append(row)
    data_dir = root / "messages"
    for split, rows in splits.items():
        _write_jsonl(data_dir / f"{split}.jsonl", rows)
    fake_en = MESSAGE_FAMILIES["en_refund"][2].format(en="Fujairah Finance Dept", slug="fujairah", amt=350)
    fake_ar = MESSAGE_FAMILIES["ar_refund"][2].format(ar=ENTITIES_AR[0], slug="fujairah", amt=350)
    genuine = "Fujairah Finance Department: your appointment on day 12 is confirmed."
    demo = [
        {"id": "demo-fake-en", "text": fake_en, "label": 1, "lang": "en", "channel": "sms"},
        {"id": "demo-fake-ar", "text": fake_ar, "label": 1, "lang": "ar", "channel": "sms"},
        {"id": "demo-genuine", "text": genuine, "label": 0, "lang": "en", "channel": "sms"},
        {"id": "demo-unlabelled", "text": "Hello, is this the right number?", "lang": "en", "channel": "sms"},
    ]
    _write_jsonl(data_dir / "demo_checks.jsonl", demo)
    return data_dir


@pytest.fixture(scope="module")
def trained(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    """Train both models once on the fixtures; the tests below inspect the results."""
    root = tmp_path_factory.mktemp("baselines")
    url_data, official_source = make_url_dataset(root)
    message_data = make_message_dataset(root)
    artifacts = root / "artifacts"
    cards = root / "cards"
    official_out = root / "official_domains.txt"
    url_result = train_url_model(
        url_data,
        artifacts,
        cards,
        official_source,
        official_out,
        params=TINY_LGBM,
        early_stopping_rounds=10,
        n_jobs=1,
        today=TODAY,
    )
    message_result = train_message_model(
        message_data,
        artifacts,
        cards,
        c_grid=(1.0, 4.0),
        char_max_features=5000,
        word_max_features=2000,
        min_df=1,
        today=TODAY,
    )
    return {
        "root": root,
        "url_data": url_data,
        "message_data": message_data,
        "artifacts": artifacts,
        "cards": cards,
        "official_out": official_out,
        "url": url_result,
        "message": message_result,
    }


# Text normalisation --------------------------------------------------------------------------


def test_normalize_unifies_arabic_letter_forms() -> None:
    assert common.normalize_text("إسترداد") == "استرداد"
    assert common.normalize_text("آخر أمر") == "اخر امر"
    assert common.normalize_text("على") == "علي"
    assert common.normalize_text("مخالفة") == "مخالفه"


def test_normalize_removes_tatweel_and_diacritics() -> None:
    assert common.normalize_text("رسـوم") == "رسوم"
    assert common.normalize_text("مُسْتَحَقّ") == "مستحق"


def test_normalize_converts_arabic_digits() -> None:
    assert common.normalize_text("٣٥٠ درهم") == "350 درهم"
    assert common.normalize_text("۳۵۰") == "350"


def test_normalize_removes_invisible_characters_and_folds_width() -> None:
    assert common.normalize_text("re" + chr(0x200B) + "fund") == "refund"
    assert common.normalize_text("pay" + chr(0x202E) + " now") == "pay now"
    full_width = "".join(chr(0xFF00 + ord(ch) - 0x20) for ch in "FUJAIRAH")
    assert common.normalize_text(full_width) == "fujairah"


def test_normalize_masks_links_but_keeps_domain_words() -> None:
    assert (
        common.normalize_text("Claim at https://fujairah-refund.com/claim?id=99")
        == "claim at urlx fujairah refund com"
    )
    assert common.normalize_text("visit fujairah-refund.com now") == "visit urlx fujairah refund com now"
    assert common.normalize_text("hxxps://fujairah-refund[.]com/x") == "urlx fujairah refund com"
    assert common.normalize_text("see www.tax.gov.ae") == "see urlx tax gov ae"
    # Arabic and mixed text gets the canonical Arabic spelling first, where every link is one token
    # (the training rows were written that way); the URL model scores the link itself.
    assert common.normalize_text("رابط: https://fujairah-refund.com") == "رابط: رابط"
    assert common.normalize_text("Claim https://fujairah-refund.com") == "claim urlx fujairah refund com"


def test_normalize_masks_emails_ibans_and_long_numbers() -> None:
    assert common.normalize_text("write to info@tax.gov.ae") == "write to emailx tax gov ae"
    assert common.normalize_text("call +971 50 123 4567 today") == "call numx today"
    assert common.normalize_text("send to AE07 0331 2345 6789 0123 456") == "send to ibanx"
    assert common.normalize_text("AED 350 by day 12") == "aed 350 by day 12"


def test_normalize_is_idempotent() -> None:
    for text in ["Claim at https://fujairah-refund.com/claim", "إسترداد ٣٥٠ درهم", "call +971 50 123 4567"]:
        once = common.normalize_text(text)
        assert common.normalize_text(once) == once


# Metrics and small helpers -------------------------------------------------------------------


def test_binary_metrics_on_a_perfect_split() -> None:
    metrics = common.binary_metrics([0, 0, 1, 1], [0.1, 0.2, 0.8, 0.9], 0.5)
    assert metrics["roc_auc"] == 1.0
    assert metrics["precision"] == 1.0
    assert metrics["recall"] == 1.0
    assert metrics["false_positive_rate"] == 0.0
    assert metrics["confusion_matrix"] == {"tn": 2, "fp": 0, "fn": 0, "tp": 2}


def test_binary_metrics_with_one_class_has_no_ranking_metrics() -> None:
    metrics = common.binary_metrics([0, 0, 0], [0.1, 0.7, 0.2], 0.5)
    assert metrics["roc_auc"] is None
    assert metrics["pr_auc"] is None
    assert metrics["recall"] is None
    assert metrics["f1"] is None
    assert metrics["precision"] == 0.0
    assert metrics["false_positive_rate"] == pytest.approx(1 / 3, abs=1e-4)


def test_binary_metrics_leave_undefined_precision_empty() -> None:
    metrics = common.binary_metrics([0, 1, 1], [0.1, 0.2, 0.3], 0.9)
    assert metrics["precision"] is None
    assert metrics["recall"] == 0.0
    assert metrics["f1"] == 0.0


def test_best_f1_threshold() -> None:
    # F1 peaks when 0.35 and above are flagged; the cut-off goes halfway down to the next score, 0.1.
    assert common.best_f1_threshold([0, 0, 1, 1], [0.1, 0.4, 0.35, 0.8]) == pytest.approx(0.225)
    assert common.best_f1_threshold([0, 1], [0.3, 0.3]) == pytest.approx(0.3)
    assert common.best_f1_threshold([1, 1], [0.2, 0.9]) == 0.5


def test_grouped_metrics_names_missing_groups_unknown() -> None:
    groups = common.grouped_metrics(
        ["en", None, "en", "ar"], np.array([1, 0, 0, 1]), np.array([0.9, 0.1, 0.2, 0.8]), 0.5
    )
    assert list(groups) == ["ar", "en", "unknown"]
    assert groups["en"]["n"] == 2


def test_summarize_rows_breaks_down_by_key() -> None:
    rows = [
        {"label": 1, "synthetic": True, "lang": "ar"},
        {"label": 0, "synthetic": True, "lang": "ar"},
        {"label": 0, "synthetic": False, "lang": "en"},
    ]
    summary = common.summarize_rows(rows, by=("lang",))
    assert summary["rows"] == 3
    assert summary["positives"] == 1
    assert summary["by_lang"]["ar"] == {"rows": 2, "positives": 1, "synthetic_share": 1.0}


def test_strip_dashes_and_display_path(tmp_path: Path) -> None:
    assert common.strip_dashes({"a": [f"x{DASHES[0]}y", f"1{DASHES[1]}2"]}) == {"a": ["x-y", "1-2"]}
    assert common.display_path(tmp_path / "file.json") == "file.json"
    assert (
        common.display_path(common.DEFAULT_ARTIFACTS_DIR) == "services/engine/burhan_engine/models/artifacts"
    )


def test_featurize_urls_in_parallel_matches_serial(monkeypatch: pytest.MonkeyPatch) -> None:
    from burhan_engine.models.url_features import OfficialIndex
    from burhan_engine.training import train_url_model as trainer

    monkeypatch.setattr(trainer, "FEATURIZE_CHUNK", 50)
    official = OfficialIndex.from_domains(OFFICIAL)
    urls = [f"https://secure-{i}.fujairah-refund.com/claim?id={i}" for i in range(160)]
    serial = trainer.featurize_urls(urls, official, n_jobs=1)
    parallel = trainer.featurize_urls(urls, official, n_jobs=2)
    np.testing.assert_array_equal(serial, parallel)


def test_manifest_summary_reads_sources_and_hides_home_paths() -> None:
    manifest = {
        "split_method": "group split; raw files in /Users/someone/data",
        "sources": {
            "tranco": {"name": "Tranco", "licence_as_found": "cite the paper", "url": "https://x.example"}
        },
    }
    summary = common.manifest_summary(manifest)
    assert summary["notes"] == ["Split method: group split; raw files in ~/data"]
    assert summary["sources"] == [["Tranco", "cite the paper", "https://x.example"]]
    assert common.manifest_summary(None) == {"notes": [], "sources": []}


def test_official_weights_and_monotone_constraint() -> None:
    from burhan_engine.models.url_features import FEATURE_NAMES
    from burhan_engine.training.train_url_model import monotone_constraints, official_sample_weights

    rows = [{"source": "uae_official"}, {"source": "uae_official_paths"}, {"source": "tranco"}, {}]
    np.testing.assert_array_equal(official_sample_weights(rows, 3.0), [3.0, 3.0, 1.0, 1.0])
    constraints = monotone_constraints()
    assert constraints is not None and len(constraints) == len(FEATURE_NAMES)
    assert constraints[FEATURE_NAMES.index("is_official_exact")] == -1
    assert sum(abs(c) for c in constraints) == 1
    assert monotone_constraints(4) is None


def test_choose_class_weight() -> None:
    assert choose_class_weight(np.array([0, 1, 0, 1])) is None
    assert choose_class_weight(np.array([0, 0, 0, 0, 1])) == "balanced"


def test_load_official_domains_keeps_only_official_rows(tmp_path: Path) -> None:
    path = tmp_path / "official.jsonl"
    _write_jsonl(
        path,
        [
            {"url": "https://www.mof.gov.ae", "label": 0, "source": "uae_official"},
            {"url": "phish.example", "label": 1, "source": "uae_official"},
            {"url": "other.example", "label": 0, "source": "tranco"},
        ],
    )
    assert load_official_domains(path) == ["https://www.mof.gov.ae"]
    assert load_official_domains(tmp_path / "missing.jsonl") == []


# URL model -----------------------------------------------------------------------------------


def test_url_trainer_writes_every_artifact(trained: dict[str, Any]) -> None:
    artifacts, cards = trained["artifacts"], trained["cards"]
    for name in (f"{URL_MODEL_NAME}.joblib", f"{URL_MODEL_NAME}.json", f"{URL_MODEL_NAME}.metrics.json"):
        assert (artifacts / name).exists()
    assert (cards / f"{URL_MODEL_NAME}.md").exists()
    meta = json.loads((artifacts / f"{URL_MODEL_NAME}.json").read_text(encoding="utf-8"))
    assert meta["version"] == "url-lgbm-2026-11-10"
    assert meta["algorithm"] == "lightgbm"
    assert 0.0 <= meta["threshold"] <= 1.0
    assert meta["data_manifest_sha256"] and len(meta["data_manifest_sha256"]) == 64
    assert meta["official_domains_count"] == len(OFFICIAL)
    assert (artifacts / f"{URL_MODEL_NAME}.joblib").stat().st_size < common.ARTIFACT_SIZE_LIMIT_BYTES


def test_url_trainer_generates_the_official_domain_list(trained: dict[str, Any]) -> None:
    lines = trained["official_out"].read_text(encoding="utf-8").splitlines()
    assert lines[0].startswith("# ")
    domains = [line for line in lines if not line.startswith("#")]
    assert domains == sorted(OFFICIAL)


def test_url_metrics_cover_every_requested_slice(trained: dict[str, Any]) -> None:
    metrics = json.loads(
        (trained["artifacts"] / f"{URL_MODEL_NAME}.metrics.json").read_text(encoding="utf-8")
    )
    for key in ("val", "test", "test_hard", "heldout_official_entities", "official_fpr"):
        assert key in metrics
    assert set(metrics["test"]["by_kind"]) == {"domain", "url"}
    assert set(metrics["test"]["by_synthetic"]) == {"real", "synthetic"}
    assert metrics["test"]["roc_auc"] is not None
    assert {"tn", "fp", "fn", "tp"} == set(metrics["test"]["confusion_matrix"])
    heldout = metrics["heldout_official_entities"]
    assert set(heldout["groups"]) == {f"entity:{domain}" for domain in OFFICIAL[6:]}
    assert heldout["n"] > 0
    fpr = metrics["official_fpr"]
    assert fpr["n"] == len(OFFICIAL)
    assert 0.0 <= fpr["leave_one_out"] <= 1.0
    assert 0 < len(metrics["feature_importance_top20"]) <= 20


def test_url_model_loads_and_scores(trained: dict[str, Any]) -> None:
    loaded = load_url_model(trained["artifacts"], trained["official_out"])
    assert loaded is not None
    score, version = loaded
    assert version == "url-lgbm-2026-11-10"
    for url in ["fujairah.ae", "fujairah-refund.com", "http://203.0.113.24/x", "", "not a url at all"]:
        assert PROB_FLOOR <= score(url) <= PROB_CEIL
    assert score("https://fujairah-refund.com/claim") > score("https://www.pelorian.com/about")


def test_url_card_is_complete_and_has_no_dashes(trained: dict[str, Any]) -> None:
    card = (trained["cards"] / f"{URL_MODEL_NAME}.md").read_text(encoding="utf-8")
    for heading in ("## Purpose", "## Data", "## Split method", "## Metrics", "## Limits", "## Intended use"):
        assert heading in card
    assert "## Human oversight" in card and "never decides Confirmed fake" in card
    assert "group split by entity" in card
    assert not any(dash in card for dash in DASHES)


def test_url_trainer_falls_back_when_forced(tmp_path: Path) -> None:
    data_dir, official_source = make_url_dataset(tmp_path)
    result = train_url_model(
        data_dir,
        tmp_path / "artifacts",
        tmp_path / "cards",
        official_source,
        tmp_path / "official_domains.txt",
        hgb_params={"max_iter": 40, "early_stopping": False},
        n_jobs=1,
        force_fallback=True,
        today=TODAY,
    )
    assert result["meta"]["version"] == "url-hgb-2026-11-10"
    assert result["meta"]["algorithm"] == "hist_gradient_boosting"
    assert "forced" in result["meta"]["fallback_reason"]
    assert result["meta"]["feature_importance_top20"]
    loaded = load_url_model(tmp_path / "artifacts", tmp_path / "official_domains.txt")
    assert loaded is not None and loaded[1] == "url-hgb-2026-11-10"


def test_fit_classifier_falls_back_when_lightgbm_breaks(monkeypatch: pytest.MonkeyPatch) -> None:
    import lightgbm

    class Broken:
        def __init__(self, **_: Any) -> None:
            raise RuntimeError("no OpenMP")

    monkeypatch.setattr(lightgbm, "LGBMClassifier", Broken)
    rng = np.random.default_rng(0)
    x = rng.normal(size=(200, 4))
    y = (x[:, 0] > 0).astype(int)
    info = fit_classifier(
        x[:150], y[:150], x[150:], y[150:], hgb_params={"max_iter": 20, "early_stopping": False}
    )
    assert info["algorithm"] == "hist_gradient_boosting"
    assert "RuntimeError: no OpenMP" in info["fallback_reason"]


def test_url_trainer_fails_cleanly_without_data(tmp_path: Path) -> None:
    official_out = tmp_path / "official_domains.txt"
    with pytest.raises(FileNotFoundError):
        train_url_model(
            tmp_path / "missing", tmp_path / "a", tmp_path / "c", tmp_path / "o.jsonl", official_out
        )
    assert not official_out.exists()


# Message model -------------------------------------------------------------------------------


def test_message_trainer_writes_every_artifact(trained: dict[str, Any]) -> None:
    artifacts = trained["artifacts"]
    for suffix in (".joblib", ".json", ".metrics.json"):
        assert (artifacts / f"{MESSAGE_MODEL_NAME}{suffix}").exists()
    assert (trained["cards"] / f"{MESSAGE_MODEL_NAME}.md").exists()
    assert not list(artifacts.glob("*.tmp"))
    meta = trained["message"]["meta"]
    assert meta["version"] == "msg-tfidf-lr-2026-11-10"
    assert meta["normalizer"] == common.NORMALIZER_VERSION
    assert meta["C"] in (1.0, 4.0)
    assert 0.0 <= meta["threshold"] <= 1.0


def test_message_metrics_cover_languages_families_and_demo(trained: dict[str, Any]) -> None:
    metrics = json.loads(
        (trained["artifacts"] / f"{MESSAGE_MODEL_NAME}.metrics.json").read_text(encoding="utf-8")
    )
    test = metrics["test"]
    assert set(test["by_lang"]) == {"en", "ar", "mixed"}
    assert set(test["by_synthetic"]) == {"real", "synthetic"}
    assert set(test["heldout_families"]["families"]) == HELD_OUT_FAMILIES
    assert all(test["by_family"][family]["held_out"] for family in HELD_OUT_FAMILIES)
    assert not test["by_family"]["en_refund"]["held_out"]
    predictions = {p["id"]: p for p in metrics["demo_checks"]["predictions"]}
    assert set(predictions) == {"demo-fake-en", "demo-fake-ar", "demo-genuine", "demo-unlabelled"}
    assert metrics["demo_checks"]["metrics"]["n"] == 3


def test_message_model_loads_and_scores(trained: dict[str, Any]) -> None:
    loaded = load_message_model(trained["artifacts"])
    assert loaded is not None
    score, version = loaded
    assert version == "msg-tfidf-lr-2026-11-10"
    scam = "Fujairah Finance Dept: pending fee refund of AED 350. Claim within 24 hours: https://fujairah-refund.com"
    legit = "Ministry of Finance: your appointment on day 4 is confirmed. No action is needed."
    for text in (scam, legit, "", "x" * 20_000, "مرحبا"):
        assert PROB_FLOOR <= score(text) <= PROB_CEIL
    assert score(scam) > score(legit)


def test_message_card_states_synthetic_arabic_plainly(trained: dict[str, Any]) -> None:
    card = (trained["cards"] / f"{MESSAGE_MODEL_NAME}.md").read_text(encoding="utf-8")
    assert "All Arabic training examples are synthetic" in card
    assert "## Human oversight" in card and "never decides Confirmed fake" in card
    assert not any(dash in card for dash in DASHES)


def test_message_trainer_refuses_an_artifact_over_the_limit(tmp_path: Path) -> None:
    data_dir = make_message_dataset(tmp_path)
    artifacts = tmp_path / "artifacts"
    with pytest.raises(ArtifactTooLargeError):
        train_message_model(
            data_dir,
            artifacts,
            tmp_path / "cards",
            c_grid=(1.0,),
            char_max_features=2000,
            word_max_features=1000,
            min_df=1,
            size_limit_bytes=1,
            max_attempts=2,
        )
    assert not (artifacts / f"{MESSAGE_MODEL_NAME}.joblib").exists()
    assert not list(artifacts.glob("*.tmp"))


# Loader safety and re-evaluation -------------------------------------------------------------


def test_loaders_return_none_without_artifacts(tmp_path: Path) -> None:
    assert load_url_model(tmp_path) is None
    assert load_message_model(tmp_path) is None


def test_loaders_return_none_for_corrupt_files(trained: dict[str, Any], tmp_path: Path) -> None:
    for name in (URL_MODEL_NAME, MESSAGE_MODEL_NAME):
        meta = (trained["artifacts"] / f"{name}.json").read_text(encoding="utf-8")
        (tmp_path / f"{name}.json").write_text(meta, encoding="utf-8")
        (tmp_path / f"{name}.joblib").write_bytes(b"not a joblib file")
    assert load_url_model(tmp_path, trained["official_out"]) is None
    assert load_message_model(tmp_path) is None


def test_loaders_refuse_mismatched_feature_code(trained: dict[str, Any], tmp_path: Path) -> None:
    for name, key, value in (
        (URL_MODEL_NAME, "feature_names", ["other"]),
        (MESSAGE_MODEL_NAME, "normalizer", "old"),
    ):
        bundle = joblib.load(trained["artifacts"] / f"{name}.joblib")
        bundle[key] = value
        joblib.dump(bundle, tmp_path / f"{name}.joblib")
        meta = (trained["artifacts"] / f"{name}.json").read_text(encoding="utf-8")
        (tmp_path / f"{name}.json").write_text(meta, encoding="utf-8")
    assert load_url_model(tmp_path, trained["official_out"]) is None
    assert load_message_model(tmp_path) is None


def test_evaluate_rewrites_metrics_without_retraining(trained: dict[str, Any]) -> None:
    artifacts = trained["artifacts"]
    before = (artifacts / f"{URL_MODEL_NAME}.joblib").read_bytes()
    written = evaluate_all(
        artifacts,
        trained["cards"],
        trained["url_data"],
        trained["message_data"],
        trained["official_out"],
        n_jobs=1,
    )
    assert written == {
        "url": artifacts / f"{URL_MODEL_NAME}.metrics.json",
        "message": artifacts / f"{MESSAGE_MODEL_NAME}.metrics.json",
    }
    for name in (URL_MODEL_NAME, MESSAGE_MODEL_NAME):
        metrics = json.loads((artifacts / f"{name}.metrics.json").read_text(encoding="utf-8"))
        assert metrics["generated_by"] == "evaluate"
        assert "warning" not in metrics
    assert (artifacts / f"{URL_MODEL_NAME}.joblib").read_bytes() == before
    url_metrics = json.loads((artifacts / f"{URL_MODEL_NAME}.metrics.json").read_text(encoding="utf-8"))
    assert url_metrics["test"] == trained["url"]["metrics"]["test"]


def test_evaluate_skips_missing_models(tmp_path: Path) -> None:
    assert evaluate_all(tmp_path, tmp_path, tmp_path, tmp_path, tmp_path / "o.txt") == {
        "url": None,
        "message": None,
    }


def test_hard_legit_family_notes_lists_the_worst_families():
    from burhan_engine.training.train_message_model import hard_legit_family_notes

    metrics = {
        "test": {
            "by_family": {
                "gov_anti_scam_awareness_warning": {"false_positive_rate": 0.46},
                "bank_promo_optout": {"false_positive_rate": 0.19},
                "otp_code_plain": {"false_positive_rate": 0.02},
                "traffic_fine_discount_link": {"false_positive_rate": None, "recall": 0.9},
            }
        }
    }
    (note,) = hard_legit_family_notes(metrics)
    assert note.index("gov_anti_scam_awareness_warning (46%)") < note.index("bank_promo_optout (19%)")
    assert "otp_code_plain" not in note
    assert hard_legit_family_notes({"test": {"by_family": {}}}) == []


def test_message_probabilities_clean_raw_text_before_normalising() -> None:
    from burhan_engine.models.baseline import predict_message_probabilities
    from burhan_engine.training import datasets as ds

    class RecordingModel:
        def __init__(self) -> None:
            self.seen: list[str] = []

        def predict_proba(self, texts: list[str]) -> np.ndarray:
            self.seen.extend(texts)
            return np.tile([0.5, 0.5], (len(texts), 1))

    raw = "Subject: Pay the fee &amp; claim \u2014 https://x.top\n-----\nCard XXXX"
    model = RecordingModel()
    predict_message_probabilities(model, [raw])
    record, _ = ds.normalize_message_record(
        {"id": "probe:1", "text": raw, "label": 1, "source": "probe", "channel": "email"}
    )
    assert model.seen == [common.normalize_text(record["text"])]
    # Already normalised text passes through untouched.
    model.seen.clear()
    predict_message_probabilities(model, ["already normalised"], normalized=True)
    assert model.seen == ["already normalised"]


def test_common_imports_when_the_engine_is_not_inside_the_repository(tmp_path):
    import importlib.util
    import shutil
    from pathlib import Path

    import burhan_engine.training.common as common

    # Mirror the container layout: /app/burhan_engine/training/common.py
    target = tmp_path / "burhan_engine" / "training" / "common.py"
    target.parent.mkdir(parents=True)
    shutil.copy2(Path(common.__file__), target)
    spec = importlib.util.spec_from_file_location("container_common", target)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.ENGINE_DIR == tmp_path.resolve()
