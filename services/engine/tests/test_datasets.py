"""Split invariants of the dataset builder (burhan_engine.training.datasets) on small fixtures."""

from __future__ import annotations

import json
from collections import Counter, defaultdict
from pathlib import Path

import pytest

from burhan_engine.training import datasets as ds

SCAM_FAMILIES = [f"scam_family_{i:02d}" for i in range(19)] + ["fake_seal_code_copy"]
LEGIT_FAMILIES = [f"legit_family_{i:02d}" for i in range(38)] + [
    "otp_code_with_do_not_share_warning",
    "burhan_sealed_official_message",
]


def _msg(source: str, i: int, label: int, text: str, **extra) -> dict:
    row = {
        "id": f"{source}:{i:05d}",
        "text": text,
        "label": label,
        "label_kind": "scam" if label else "legit",
        "lang": "en",
        "channel": "sms",
        "source": source,
        "synthetic": False,
        "family": source,
        "orig_label": str(label),
    }
    row.update(extra)
    return row


def _prepared(raws: list[dict]) -> list[dict]:
    rows = []
    for raw in raws:
        record, reason = ds.normalize_message_record(raw)
        assert reason is None, raw
        for private in ("_status", "_kind_fixed", "_lang_detected"):
            record.pop(private)
        rows.append(record)
    return rows


def _handwritten_rows() -> list[dict]:
    raws = []
    for f, family in enumerate(SCAM_FAMILIES):
        for i in range(5):
            text = f"Scam {_words(f)} message {_words(i)}: pay the fee at the link now"
            raws.append(_msg("synthetic_scam_en", f * 10 + i, 1, text, family=family, synthetic=True))
    for f, family in enumerate(LEGIT_FAMILIES):
        for i in range(3):
            en = f"Notice {_words(f)} number {_words(i)} from the official office, nothing to pay"
            ar = f"اشعار {_words(f)} رقم {_words(i)} من الجهة الرسمية ولا يوجد اي مبلغ للدفع"
            raws.append(_msg("synthetic_legit_en", f * 10 + i, 0, en, family=family, synthetic=True))
            raws.append(
                _msg("synthetic_legit_ar", f * 10 + i, 0, ar, family=family, synthetic=True, lang="ar")
            )
    return _prepared(raws)


def _public_rows() -> list[dict]:
    raws = []
    for i in range(300):
        label = 1 if i < 100 else 0
        text = (
            f"public message {'win a prize' if label else 'see you at lunch'} variant {chr(97 + i % 26)}{i}x"
        )
        raws.append(_msg("pub_source", i, label, text.replace(str(i), _words(i))))
    for i in range(20):
        raws.append(_msg("uci_sms_spam", i, i % 2, f"uci text number {_words(i)}"))
        raws.append(_msg("scamguardbench", i, i % 2, f"benchmark text number {_words(i)}"))
    return _prepared(raws)


def _words(i: int) -> str:
    # Distinct words instead of digits, because the dedupe key masks digits.
    names = "zero one two three four five six seven eight nine".split()
    return " ".join(names[int(d)] for d in str(i))


def test_dedupe_key_masks_case_digits_links_and_punctuation():
    a = ds.dedupe_key("PAY AED 350 now at https://a-site.com/x?id=9!!")
    b = ds.dedupe_key("pay aed 120 now at fake.net, ")
    assert a == b
    assert ds.dedupe_key("رسالة   تجريبية ١٢٣") == ds.dedupe_key("رساله تجريبيه 99")
    assert ds.dedupe_key("hello world") != ds.dedupe_key("hello there")


def test_clean_message_text_truncates_emails_and_drops_long_other_channels():
    long_text = "word " * 600
    email, status = ds.clean_message_text(long_text, "email")
    assert status == "truncated" and len(email) <= ds.MAX_TEXT_CHARS
    assert ds.clean_message_text(long_text, "sms")[1] == "too_long"
    assert ds.clean_message_text("  \n\t ", "sms")[1] == "empty"
    assert ds.clean_message_text("A" * 200, "email")[1] == "mostly_base64"
    cleaned, status = ds.clean_message_text("Pay now \u2014 today\t\t ok\n\n\n\nbye", "sms")
    assert status is None and cleaned == "Pay now - today ok\n\nbye"


def test_detect_lang_and_label_kind_policy():
    assert ds.detect_lang("Your parcel is waiting at https://x.com") == "en"
    assert ds.detect_lang("لديك طرد بانتظارك https://x.com") == "ar"
    assert ds.detect_lang("Your طرد البريد is waiting") == "mixed"
    assert ds.label_kind_for(1, "promo") == "spam"
    assert ds.label_kind_for(0, "promo") == "promo"
    assert ds.label_kind_for(0, "spam") == "legit"


def test_dedupe_keeps_first_source_and_drops_ambiguous_keys():
    rows = _prepared(
        [
            _msg("synthetic_legit_en", 1, 0, "Your code is 1234", family="otp"),
            _msg("pub_a", 1, 1, "your code is 9999"),  # same key, later source: dropped
            _msg("pub_a", 2, 1, "claim prize 1"),
            _msg("pub_a", 3, 0, "claim prize 2"),  # same key, both labels in one source
            _msg("pub_b", 1, 1, "Claim prize 3"),  # blocked: the key is ambiguous
            _msg("pub_b", 2, 0, "lunch at 1"),
            _msg("pub_b", 3, 0, "Lunch at 2"),  # duplicate within source
        ]
    )
    kept = ds.dedupe_messages(rows)
    assert [r["id"] for r in kept] == ["synthetic_legit_en:00001", "pub_b:00002"]


def test_handwritten_families_are_held_out_whole_and_together_across_languages():
    rows = _handwritten_rows()
    splits, family_split = ds.split_messages(
        rows, ["synthetic_scam_en", "synthetic_legit_en", "synthetic_legit_ar"]
    )
    per_family: dict[str, set[str]] = {}
    for name, split_rows in splits.items():
        for row in split_rows:
            per_family.setdefault(row["family"], set()).add(name)
    assert all(len(names) == 1 for names in per_family.values())
    for family in (
        "fake_seal_code_copy",
        "otp_code_with_do_not_share_warning",
        "burhan_sealed_official_message",
    ):
        assert family_split[family] == "train"
    scam = Counter(family_split[f] for f in SCAM_FAMILIES)
    legit = Counter(family_split[f] for f in LEGIT_FAMILIES)
    assert (scam["test"], scam["val"]) == (4, 2)
    assert (legit["test"], legit["val"]) == (8, 4)
    # The English and Arabic rows of one legit family always land together.
    for name, split_rows in splits.items():
        for row in split_rows:
            assert family_split[row["family"]] == name


def test_public_rows_split_80_10_10_by_source_and_label_with_policies():
    rows = ds.dedupe_messages(_public_rows())
    splits, _ = ds.split_messages(rows, [])
    pub = Counter(
        (name, r["label"]) for name, rs in splits.items() for r in rs if r["source"] == "pub_source"
    )
    assert (pub[("test", 1)], pub[("val", 1)], pub[("train", 1)]) == (10, 10, 80)
    assert (pub[("test", 0)], pub[("val", 0)], pub[("train", 0)]) == (20, 20, 160)
    for name, split_rows in splits.items():
        for row in split_rows:
            if row["source"] == "uci_sms_spam":
                assert name == "train"
            if row["source"] == "scamguardbench":
                assert name == "test"
    assert ds.message_split_problems(splits, ds.demo_check_rows(), []) == []


def test_demo_texts_and_near_copies_are_removed():
    rows = _prepared(
        [
            _msg("pub", 1, 1, ds.HERO_SMS_EN),
            _msg(
                "pub",
                2,
                1,
                ds.HERO_SMS_EN.replace("AED 350", "AED 900")
                .replace("Claim it", "Claim")
                .replace("fujairah-refund.com", "example.org"),
            ),
            _msg("pub", 3, 1, "Visit fujairah-refund.com today for money"),
            _msg("pub", 4, 0, "See you at the mall at 5"),
        ]
    )
    flagged = ds.find_demo_matches(rows, ds.demo_check_rows(), ds.DEMO_LOOKALIKE_DOMAINS)
    assert flagged == {0: "demo_text_exact", 1: "demo_text_near", 2: "demo_lookalike_domain"}


def _write_jsonl(path: Path, rows: list[dict]) -> Path:
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    return path


def test_build_messages_end_to_end_keeps_demo_checks_out_of_every_split(tmp_path):
    synthetic = _write_jsonl(tmp_path / "synthetic.jsonl", [dict(r) for r in _strip(_handwritten_rows())])
    public_rows = _strip(_public_rows())
    public_rows.append(_msg("pub_source", 9001, 1, ds.HERO_SMS_AR))
    public_rows.append(_msg("pub_source", 9002, 0, ds.GENUINE_SEALED_TEXT + " Burhan code: 7K4Q-2M9X"))
    public = _write_jsonl(tmp_path / "public.jsonl", public_rows)
    build = ds.build_messages([synthetic], [public], caps={})
    assert ds.message_split_problems(build.splits, build.demo_rows, build.handwritten) == []
    demo_keys = {ds.dedupe_key(r["text"]) for r in build.demo_rows}
    for split_rows in build.splits.values():
        assert not demo_keys & {ds.dedupe_key(r["text"]) for r in split_rows}
    assert build.drops["pub_source"]["demo_text_exact"] == 2
    # Same inputs, same output.
    again = ds.build_messages([synthetic], [public], caps={})
    assert [r["id"] for r in again.splits["test"]] == [r["id"] for r in build.splits["test"]]


def _strip(rows: list[dict]) -> list[dict]:
    return [{k: r[k] for k in ds.MESSAGE_KEYS} for r in rows]


def test_url_helpers():
    assert ds.url_key("HTTPS://www.Example.com/") == "example.com"
    assert ds.url_host("https://user@Sub.Example.com:8443/a?b") == "sub.example.com"
    assert ds.url_format("example.com") == "domain"
    assert ds.url_format("example.com/login") == "path_noscheme"
    assert ds.url_format("https://example.com/") == "scheme_nopath"
    assert ds.url_format("http://example.com/a") == "scheme_path"
    assert ds.url_bucket("https://example.com/") == "nopath"
    assert ds.url_bucket("example.com/?q=1") == "path"
    assert ds.url_cell("https://www.example.com/") == "nopath|https|www|slash"
    assert ds.water_fill({"a": 2, "b": 100, "c": 100}, 50) == {"a": 2, "b": 24, "c": 24}
    assert ds.proportional_fill(10, {"a": 3.0, "b": 1.0}, {"a": 5, "b": 100}) == {"a": 5, "b": 5}


def test_canonical_url_drops_the_surface_and_the_surface_ignores_the_label():
    assert ds.canonical_url("HTTPS://WWW.Example.com/") == "example.com"
    assert ds.canonical_url("http://www.example.com/a/b/?x=1") == "example.com/a/b/?x=1"
    assert ds.canonical_url("www.com") == "www.com"
    assert ds.canonical_url("http://user@WWW.Host.ae:8080/") == "user@host.ae:8080"
    benign = ds.make_url_row(_url_raw("https://www.shop-example.com/", 0, "public_feed", "shop-example.com"))
    phish = ds.make_url_row(_url_raw("shop-example.com", 1, "other_feed", "shop-example.com"))
    assert benign is not None and phish is not None and benign.url == phish.url
    schemes = Counter()
    for i in range(4000):
        row = ds.make_url_row(_url_raw(f"site{i}.com", i % 2, "public_feed", f"site{i}.com"))
        bare = "://" not in row.url and not any(ch in row.url for ch in "/?#")
        assert row is not None and row.kind == ("domain" if bare else "url")
        schemes[(ds.url_scheme(row.url), row.label)] += 1
    for scheme, share in ds.URL_SCHEME_SHARES:
        for label in (0, 1):
            assert abs(schemes[(scheme, label)] / 2000 - share) < 0.04


def _url_raw(url: str, label: int, source: str, group: str, **extra) -> dict:
    row = {
        "url": url,
        "label": label,
        "source": source,
        "synthetic": source in ("synthetic_lookalike", "uae_official_paths"),
        "group": group,
        "kind": "url",  # deliberately wrong for bare hosts: the builder recomputes it
        "target_brand": None,
        "on_popular_domain": False,
        "label_conflict": False,
    }
    row.update(extra)
    return row


def _url_fixture(tmp_path: Path) -> tuple[list[Path], Path]:
    officials = [(f"ent{i}.gov.ae", f"Entity {i}") for i in range(10)]
    officials += [("fujairah.ae", "Fujairah Government"), ("fujairah.gov.ae", "Fujairah Government")]
    official_rows, lookalikes, public = [], [], []
    for domain, brand in officials:
        label = domain.split(".")[0]
        official_rows.append(_url_raw(domain, 0, "uae_official", domain, target_brand=brand))
        official_rows.append(_url_raw(f"https://www.{domain}/en/pay", 0, "uae_official_paths", domain))
        for url in (
            f"{label}-pay.com",
            f"https://{label}-refund.net/claim",
            f"{label}-verify.com/login",
            f"https://{label}-secure.org",
        ):
            lookalikes.append(_url_raw(url, 1, "synthetic_lookalike", domain, target_brand=brand))
    lookalikes.append(_url_raw("fujairah-refund.com", 1, "synthetic_lookalike", "fujairah.ae"))
    for j in range(300):
        for label, name in ((0, f"site{j}.com"), (1, f"phish{j}.xyz")):
            for url in (name, f"{name}/page/{j}", f"https://login.{name}", f"https://{name}/a/{j}"):
                public.append(_url_raw(url, label, "public_feed", name))
    # A public phishing URL on the registrable domain of a look-alike joins that entity.
    public.append(_url_raw("https://ent3-pay.com/x", 1, "public_feed", "ent3-pay.com"))
    # Phishing labels on an official domain are dropped as label noise.
    public.append(_url_raw("https://careers.ent1.gov.ae/x", 1, "public_feed", "ent1.gov.ae"))
    public.append(_url_raw("https://fujairah-refund.com/claim", 1, "public_feed", "fujairah-refund.com"))
    for j in range(20):
        public.append(
            _url_raw(
                f"https://evil{j}.pages.dev/login", 1, "public_feed", "pages.dev", on_popular_domain=True
            )
        )
    for j in range(10):
        public.append(
            _url_raw(
                f"https://docs.pages.dev/guide{j}", 0, "public_feed", "pages.dev", on_popular_domain=True
            )
        )
    directory = tmp_path / "urls"
    directory.mkdir()
    _write_jsonl(directory / "uae_official.jsonl", official_rows)
    _write_jsonl(directory / "synthetic_lookalike.jsonl", lookalikes)
    _write_jsonl(directory / "public_feed.jsonl", public)
    catalog = tmp_path / "catalog.json"
    entries = [{"domain": d, "target_brand": b, "entity_name": b} for d, b in officials]
    catalog.write_text(json.dumps({"entries": entries}), encoding="utf-8")
    return ds.url_input_files(directory), catalog


SMALL_SAMPLING = ds.UrlSampling(total=400, group_cap=5, synthetic_max_share=0.5, hard_max_rows=50)


def test_url_splits_are_group_aware_balanced_and_keep_hard_and_demo_rows_out(tmp_path):
    paths, catalog = _url_fixture(tmp_path)
    build = ds.build_urls(paths, catalog_path=catalog, sampling=SMALL_SAMPLING)
    splits = build.selection.splits
    assert ds.url_split_problems(splits) == []

    def split_of_url(url: str) -> str | None:
        target = ds.canonical_url(url)
        found = [name for name, rows in splits.items() for r in rows if ds.canonical_url(r.url) == target]
        return found[0] if found else None

    # Official rows and their look-alikes move together; the pilot entity stays in train.
    entity_rows: dict[str, set[str]] = {}
    for name in ds.SPLITS:
        for row in splits[name]:
            if row.source in ds.FORCED_URL_SOURCES:
                entity_rows.setdefault(row.split_key, set()).add(name)
    assert all(len(names) == 1 for names in entity_rows.values())
    assert build.entity_split[build.entity_of["fujairah.ae"]] == "train"
    assert build.entity_of["fujairah.ae"] == build.entity_of["fujairah.gov.ae"]
    held = Counter(build.entity_split.values())
    assert (held["test"], held["val"]) == (2, 1)
    ent3 = split_of_url("ent3-pay.com")
    assert ent3 is not None and split_of_url("https://ent3-pay.com/x") in (ent3, None)

    # Popular-domain phishing only in test_hard; demo look-alikes and official-domain phishing nowhere.
    for name in ds.SPLITS:
        assert not [r for r in splits[name] if r.group == "pages.dev" and r.label == 1]
    assert {ds.canonical_url(r.url) for r in splits["test_hard"] if r.label == 1} == {
        f"evil{j}.pages.dev/login" for j in range(20)
    }
    all_urls = {ds.canonical_url(r.url) for rows in splits.values() for r in rows}
    assert not {"fujairah-refund.com", "fujairah-refund.com/claim"} & all_urls
    assert "careers.ent1.gov.ae/x" not in all_urls
    assert build.drops["public_feed"]["phishing_label_on_official_domain"] == 1

    # Labels are balanced inside every surface cell, so the surface carries no label information.
    for name in ds.SPLITS:
        counts = Counter((ds.url_cell(r.url), r.label) for r in splits[name])
        for cell in {c for c, _ in counts}:
            assert counts[(cell, 0)] == counts[(cell, 1)]
        assert all(
            (r.kind == "domain") == (ds.url_format(r.url) == "domain" and not r.url.endswith("/"))
            for r in splits[name]
        )
    assert ds.surface_lookup_accuracy(splits["train"], splits["test"]) <= ds.MAX_SURFACE_LOOKUP_ACCURACY

    again = ds.build_urls(paths, catalog_path=catalog, sampling=SMALL_SAMPLING)
    assert [r.url for r in again.selection.splits["train"]] == [r.url for r in splits["train"]]


@pytest.mark.parametrize("bad", [{"url": "a b.com"}, {"label": 2}, {"url": None}])
def test_make_url_row_rejects_bad_records(bad):
    raw = _url_raw("example.com", 0, "public_feed", "example.com")
    raw.update(bad)
    assert ds.make_url_row(raw) is None


def test_uae_slices_keep_benign_hosts_and_cap_lookalikes(tmp_path):
    rows, public = [], []
    for i in range(40):
        public.append(_url_raw(f"shop{i}.ae", 0, "tranco", f"shop{i}.ae"))
        public.append(_url_raw(f"dubai-cafe{i}.com", 0, "tranco", f"dubai-cafe{i}.com"))
    for i in range(400):
        public.append(_url_raw(f"plain{i}.com", 0, "tranco", f"plain{i}.com"))
        public.append(_url_raw(f"bad{i}.xyz", 1, "public_feed", f"bad{i}.xyz"))
        public.append(_url_raw(f"https://bad{i}.xyz/login", 1, "public_feed", f"bad{i}.xyz"))
        public.append(_url_raw(f"plain{i}.com/page/{i}", 0, "tranco", f"plain{i}.com"))
    for i in range(200):
        rows.append(_url_raw(f"ent-pay{i}.ae", 1, "synthetic_lookalike", "ent.gov.ae", target_brand="Ent"))
    officials = [_url_raw("ent.gov.ae", 0, "uae_official", "ent.gov.ae", target_brand="Ent")]
    directory = tmp_path / "u"
    directory.mkdir()
    _write_jsonl(directory / "uae_official.jsonl", officials)
    _write_jsonl(directory / "synthetic_lookalike.jsonl", rows)
    _write_jsonl(directory / "public_tranco.jsonl", public)
    catalog = tmp_path / "c.json"
    catalog.write_text(
        json.dumps({"entries": [{"domain": "ent.gov.ae", "target_brand": "Ent"}]}), encoding="utf-8"
    )
    sampling = ds.UrlSampling(
        total=800, group_cap=5, synthetic_max_share=0.5, entity_test_share=0.0, entity_val_share=0.0
    )
    build = ds.build_urls(ds.url_input_files(directory), catalog_path=catalog, sampling=sampling)
    splits = build.selection.splits
    assert ds.url_split_problems(splits) == []
    benign_uae = sum(1 for name in ds.SPLITS for r in splits[name] if r.uae_benign)
    assert benign_uae >= 70  # every benign .ae and place-token host is kept
    for name in ds.SPLITS:
        ae = [r for r in splits[name] if r.uae_ae]
        if ae:
            assert sum(r.label for r in ae) / len(ae) <= sampling.uae_slice_max_label_rate + 1e-9


def _processed(name: str) -> Path:
    return ds.PROCESSED_DIR / name


@pytest.mark.skipif(
    not (ds.PROCESSED_DIR / "urls" / "test.jsonl").exists(), reason="processed URL data not built"
)
def test_processed_url_surface_carries_no_label_information():
    def rows(split: str) -> list:
        out = []
        with (_processed("urls") / f"{split}.jsonl").open(encoding="utf-8") as handle:
            for line in handle:
                record = json.loads(line)
                out.append(
                    ds.UrlRow(
                        record["url"],
                        record["label"],
                        record["source"],
                        record["synthetic"],
                        record["group"],
                        record["kind"],
                        None,
                        False,
                        record["group"],
                        ds.url_bucket(record["url"]),
                        0,
                    )
                )
        return out

    assert ds.surface_lookup_accuracy(rows("train"), rows("test")) <= ds.MAX_SURFACE_LOOKUP_ACCURACY


def test_canonical_arabic_spelling_is_idempotent_and_skips_english():
    from burhan_engine.training import common

    text = "دائرة المالية: مسؤول الإدارة على الرابط https://example-pay.top/x خلال ٢٤ ساعةً"
    out = common.canonical_arabic(text)
    assert "ة" not in out and "ئ" not in out and "ؤ" not in out and "أ" not in out and "إ" not in out
    assert "https" not in out and common.ARABIC_URL_TOKEN in out and "24" in out
    assert common.canonical_arabic(out) == out
    assert common.canonical_model_text("Pay at https://x.top now") == "Pay at https://x.top now"
    record, _ = ds.normalize_message_record(_msg("pub_ar", 1, 1, text, lang="ar"))
    assert record["text"] == out and record["_raw"] != out


def test_source_artefacts_are_rewritten():
    clean = lambda t: ds.clean_message_text(t, "email")[0]  # noqa: E731
    assert clean("Re: [R] Reasons to use R\n\nCertainly.") == "Re: Reasons to use R\n\nCertainly."
    assert clean("Subject: Your parcel is waiting") == "Your parcel is waiting"
    assert "XXXX" not in clean("Call XXXXXXXXXX now, Rs XXXX")
    assert "<#>" not in clean("See you in <#> mins") and "<DECIMAL>" not in clean("Ah <DECIMAL> ok")
    assert clean("<html><body><p>Buy &amp; save</p></body></html>") == "Buy & save"
    assert clean("a joke &mdash; really &ndash; ok") == "a joke - really - ok"
    assert clean("I <3 you, a<b and c>d") == "I <3 you, a<b and c>d"


def _filtered(raw: dict) -> str | None:
    record, reason = ds.normalize_message_record(raw)
    assert reason is None
    return ds.label_filter_reason(record)


def test_label_filters_follow_the_policy():
    assert (
        _filtered(_msg("super_sms", 1, 1, "get flat off on all kurtas visit our store today"))
        == "promo_spam_commercial_format"
    )
    assert _filtered(_msg("super_sms", 2, 0, "hey are you coming tonight")) == "commercial_corpus_format_ham"
    telemarketing = _msg(
        "scamshield_sidzzz", 1, 1, "Recharge now for 2GB", orig_label="General Spam / Telemarketing"
    )
    assert _filtered(telemarketing) == "promo_spam_telemarketing"
    assert _filtered(
        _msg("scamshield_sidzzz", 2, 0, "Please add my assistant on WhatsApp for stock tips")
    ) == ("investment_group_chat_in_ham")
    assert (
        _filtered(_msg("exais_sms", 1, 1, "Always dream and shoot higher than you know how to."))
        == "promo_spam_no_scam_cue"
    )
    assert _filtered(_msg("exais_sms", 2, 1, "You have won N1,000,000 in the lucky draw, call now")) is None
    otp = "123456 is your OTP for login. Do not share it with anyone."
    assert _filtered(_msg("spamhunter", 1, 1, otp)) == "otp_or_fraud_advisory_not_scam"
    phishing = "Your account is suspended. Verify your account now at http://secure-bank-verify.top/login"
    assert _filtered(_msg("spamhunter", 2, 1, phishing)) is None
    raw_tweet = _msg(
        "alharthi_ar_lowquality_tweets",
        1,
        1,
        "سهم ارامكو يتجه نحو مقاومة 35",
        orig_label="RawData_SCAM_Tweet",
        lang="ar",
    )
    assert _filtered(raw_tweet) == "account_level_label_noise"
    legit_post = _msg(
        "religious_scam_tweets",
        1,
        1,
        "تذكير بصيام الأيام البيض",
        orig_label="Legitimate Religious Post | Synthetic Generator",
        lang="ar",
    )
    record, _ = ds.normalize_message_record(legit_post)
    assert record["label"] == 0 and record["label_kind"] == "legit"


def test_alharthi_scam_raw_gets_the_clean_format():
    out = ds.alharthi_style_clean("سجّل الآن 🔥 #فوركس للأرباح https://t.co/x @trader 00966500000000")
    assert "#" not in out and "@" not in out and "http" not in out and not any(c.isdigit() for c in out)


def test_near_duplicate_clusters_keep_reformatted_copies_in_one_split():
    body = (
        "please find attached the quarterly report on gas trading volumes for the eastern region together "
        "with the forecast for next month and the notes from our meeting with the pricing team"
    )
    raws = [
        _msg("pub_a", 1, 0, "Subject: quarterly report\n" + body, channel="email"),
        _msg(
            "pub_b", 1, 0, "Re: [ilug] quarterly report\n> quoted line\n" + body + " thanks", channel="email"
        ),
    ]
    for i in range(60):
        raws.append(
            _msg(
                "pub_c",
                i,
                i % 2,
                f"unrelated message about topic {_words(i)} and nothing else here {_words(i * 7)}",
            )
        )
    rows = _prepared(raws)
    clusters = ds.near_duplicate_clusters(rows)
    assert clusters.key_of["pub_a:00001"] == clusters.key_of["pub_b:00001"]
    splits, _ = ds.split_messages(rows, [], cluster_of=clusters.key_of)
    where = {r["id"]: name for name, rs in splits.items() for r in rs}
    assert where["pub_a:00001"] == where["pub_b:00001"]
    leaks = ds.near_duplicate_leaks(splits)
    assert all(v["with_train_neighbour"] == 0 for v in leaks["by_split"].values())
    planted = {"train": [rows[0]], "val": [], "test": [rows[1]]}
    assert ds.near_duplicate_leaks(planted)["by_split"]["test"]["with_train_neighbour"] == 1


def test_test_only_rows_whose_cluster_is_trained_on_are_dropped():
    text = "win a free cruise for two to the islands this weekend only reply yes to claim your prize today"
    rows = _prepared([_msg("uci_sms_spam", 1, 1, text), _msg("scamguardbench", 1, 1, text + " now")])
    clusters = {r["id"]: "k" for r in rows}
    drops = defaultdict(Counter)
    splits, _ = ds.split_messages(rows, [], cluster_of=clusters, drops=drops)
    assert [r["id"] for r in splits["train"]] == ["uci_sms_spam:00001"] and not splits["test"]
    assert drops["scamguardbench"]["near_duplicate_of_other_split"] == 1


def test_pinned_families_keep_their_split():
    polarity = {"a": "scam", "b": "scam", "c": "scam", "d": "legit"}
    result = ds.choose_heldout_families(polarity, pinned={"a": "test", "d": "val"}, keep_in_train=[])
    assert result["a"] == "test" and result["d"] == "val"


def test_token_purity_flags_placeholder_tokens_only():
    rows = [{"text": f"[mylist] note {i}", "label": 0, "source": "s1"} for i in range(320)]
    rows += [{"text": f"haha ok {i}", "label": 0, "source": "s2"} for i in range(320)]
    rows += [{"text": f"win cash {i}", "label": 1, "source": "s3"} for i in range(10)]
    report = ds.token_purity_report(rows)
    assert [e["token"] for e in report["violations"]] == ["[mylist]"]
    assert any(e["token"] == "haha" for e in report["topical_top"])


def test_pattern_caps_limit_matching_rows():
    rows = _prepared(
        [_msg("alzobudi_ar_spam_ham_tweets", i, 1, f"رسالة رقم {_words(i)}", lang="ar") for i in range(10)]
    )
    caps = (ds.PatternCap("alzobudi_ar_spam_ham_tweets", 1, None, 4, "cap_test"),)
    drops = defaultdict(Counter)
    kept = ds.apply_pattern_caps(rows, caps, drops=drops)
    assert len(kept) == 4 and drops["alzobudi_ar_spam_ham_tweets"]["cap_test"] == 6


@pytest.mark.skipif(
    not (ds.PROCESSED_DIR / "messages" / "manifest.json").exists(), reason="processed data not built"
)
def test_processed_message_manifest_meets_the_audit_targets():
    manifest = json.loads((ds.PROCESSED_DIR / "messages" / "manifest.json").read_text(encoding="utf-8"))
    leak = manifest.get("near_duplicates", {}).get("leak_check")
    if leak is None:
        pytest.skip("manifest predates the near-duplicate check")
    for entry in leak["by_split"].values():
        assert entry["share"] < ds.MAX_NEAR_DUP_LEAK_SHARE
    assert not leak.get("by_source", {}).get("test", {}).get("scamguardbench")
    assert manifest["token_purity"]["violations"] == []
    link = manifest["data_slices"]["arabic_train_link_label_rate"]
    assert link["label1_rate_with"] <= 0.7


# Built with chr so the source file itself carries no em dash (the repository dash check).
EM_DASH = chr(0x2014)
# Raw messages a citizen could paste, each with something the dataset cleaning rewrites.
RAW_PROBES = [
    f"Fujairah Finance Dept {EM_DASH} refund of AED 350, claim today: https://ups-ae.top/pay",
    "Your refund &amp; fees are ready. Visit fujairah-refund.com &mdash; today only",
    "Subject: Your refund is pending\n\nDear customer, claim it at https://x-refund.top now.",
    "Your card XXXX has been blocked. Call 0501234567 to unlock it.",
    "<#> Your OTP is 123456. Do not share it with anyone.",
    "<html><body><p>Your <b>parcel</b> is held.</p><br>Pay the fee at https://post-ae.top</body></html>",
    "Account update\n-----\nVerify now at https://bank-verify.top\r\n\r\n\r\nThanks",
    f"دائرة المالية {EM_DASH} استرداد رسوم ٢٤ &amp; https://fujairah-refund.com",
]


@pytest.mark.parametrize("raw", RAW_PROBES)
def test_engine_model_text_matches_the_training_rows(raw):
    from burhan_engine.training import common

    record, reason = ds.normalize_message_record(
        {"id": "probe:1", "text": raw, "label": 1, "source": "probe", "channel": "email"}
    )
    assert reason is None
    # The transformer sees canonical_model_text(model_input_text(raw)), which must be the row text.
    assert common.canonical_model_text(common.model_input_text(raw)) == record["text"]
    # Training rows are already clean, so cleaning them again changes nothing.
    assert common.canonical_model_text(common.model_input_text(record["text"])) == record["text"]


def test_model_input_text_cuts_like_the_email_truncation():
    from burhan_engine.training import common

    long_email = "Dear customer, " + "word " * 900
    cleaned, status = ds.clean_message_text(long_email, "email")
    assert status == "truncated"
    assert common.model_input_text(long_email) == cleaned
    assert len(common.model_input_text(long_email)) <= common.MAX_TEXT_CHARS
