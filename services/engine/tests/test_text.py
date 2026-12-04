"""Normalizer, extractors, detectors, and matcher, including parity with the web stand-in.

tests/fixtures/stand_in_parity.json was produced by running apps/web/lib/demo/analyzer.ts on the
listed texts, so these tests fail if the Python port reads a message differently.
"""

import json
from pathlib import Path

import pytest

from burhan_engine.domains.matcher import (
    OfficialEntry,
    edit_distance,
    find_nearest_official,
    similarity,
    skeleton,
)
from burhan_engine.text.detectors import detect, lexicon_flags, load_lexicons
from burhan_engine.text.extract import (
    detect_seal_code,
    extract,
    format_iban,
    format_uae_phone,
    is_valid_iban,
    normalize_seal_code,
    normalize_sender_id,
    normalize_uae_phone,
    split_domain,
)
from burhan_engine.text.normalize import (
    detect_language,
    fold_for_matching,
    normalize_with_offsets,
    to_original_span,
)

PARITY = json.loads((Path(__file__).parent / "fixtures" / "stand_in_parity.json").read_text(encoding="utf-8"))
OFFICIALS = [OfficialEntry(row["domain"], row["entity_slug"]) for row in PARITY["officials"]]
FUJAIRAH = [OfficialEntry("fujairah.ae", "fujairah-finance")]


# Normalizer


def test_fold_unifies_arabic_forms_digits_and_case():
    assert fold_for_matching("إلغاء أحمد آمنة") == "الغاء احمد امنة"
    assert fold_for_matching("مستشفى") == "مستشفي"
    assert fold_for_matching("٠١٢٣٤٥٦٧٨٩ ۰۹") == "0123456789 09"
    assert fold_for_matching("REFUND") == "refund"
    # Tatweel and harakat are dropped.
    assert fold_for_matching("فـوراً") == "فورا"


def test_offsets_point_at_the_original_text():
    original = "Pay​ NOW فوراً"
    text = normalize_with_offsets(original)
    assert text.has_hidden_characters
    assert text.normalized == "pay now فورا"
    at = text.normalized.index("فورا")
    span = to_original_span(text, at, at + len("فورا"))
    # The tanween after the match is kept with its letter.
    assert span.text == "فوراً"
    assert original[span.start : span.end] == span.text
    now = text.normalized.index("now")
    assert to_original_span(text, now, now + 3).text == "NOW"


def test_language_detection():
    assert detect_language("you have a refund") == "en"
    assert detect_language("لديك استرداد") == "ar"
    assert detect_language("12345") == "en"


# Extractors


def test_obfuscated_link_is_cleaned():
    found = extract("Login at hxxps://fujairah-pay[.]xyz/login now")
    assert [link.host for link in found.links] == ["fujairah-pay.xyz"]
    assert found.links[0].url == "https://fujairah-pay.xyz/login"


def test_missing_space_after_domain_is_trimmed():
    found = extract("Pay only through fujairah.ae.Next step")
    assert [link.host for link in found.links] == ["fujairah.ae"]


def test_registrable_domain_uses_the_suffix_list():
    parts = split_domain("www.mof.gov.ae")
    assert parts is not None
    assert (parts.registrable, parts.label, parts.suffix, parts.subdomain) == (
        "mof.gov.ae",
        "mof",
        "gov.ae",
        ("www",),
    )
    reserved = split_domain("refund-portal.example")
    assert reserved is not None and reserved.registrable == "refund-portal.example"
    assert split_domain("localhost") is None


def test_iban_checksum():
    assert is_valid_iban("AE07 0331 2345 6789 0123 456")
    assert not is_valid_iban("AE000000000000000000001")
    assert not is_valid_iban("not an iban")
    assert format_iban("AE000000000000000000001") == "AE00 0000 0000 0000 0000 001"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("050 123 4567", "+971501234567"),
        ("+971-50-123-4567", "+971501234567"),
        ("00971501234567", "+971501234567"),
        ("09 222 3333", "+97192223333"),
        ("٠٥٠١٢٣٤٥٦٧", "+971501234567"),
        ("12345", None),
    ],
)
def test_uae_phone_normalization(raw, expected):
    assert normalize_uae_phone(raw) == expected


def test_phone_formatting_and_sender_ids():
    assert format_uae_phone("+971501234567") == "+971 50 123 4567"
    assert format_uae_phone("+97192223333") == "+971 9 222 3333"
    assert normalize_sender_id("  fuj   finance ") == "FUJ FINANCE"


def test_amounts_are_extracted():
    found = extract("Refund of AED 1,200.50 or 350 درهم")
    assert [amount.value for amount in found.amounts] == [1200.5, 350.0]


def test_seal_codes_in_both_languages():
    english = detect_seal_code("Your fee is due. Burhan code: 7k4q-2m9x")
    assert english is not None and english.code == "7K4Q2M9X" and english.well_formed
    arabic = detect_seal_code("رمز برهان: 7K4Q 2M9X")
    assert arabic is not None and arabic.code == "7K4Q2M9X"
    assert detect_seal_code("no code here") is None
    assert normalize_seal_code("OIL0-0000") == "0110" + "0000"
    assert normalize_seal_code("UUUU-UUUU") is None


@pytest.mark.parametrize("case", PARITY["cases"], ids=lambda case: case["text"][:40])
def test_extraction_matches_the_web_stand_in(case):
    found = extract(case["text"])
    assert found.language == case["language"]
    assert found.bare == case["bare"]
    assert [
        {
            "host": link.host,
            "registrable": link.registrable,
            "url": link.url,
            "host_span": [link.host_span.start, link.host_span.end],
        }
        for link in found.links
    ] == case["links"]
    assert [phone.e164 for phone in found.phones] == case["phones"]
    assert [[iban.value, iban.valid] for iban in found.ibans] == case["ibans"]
    assert [value for value, _ in found.emails] == case["emails"]
    assert (found.seal.code if found.seal else None) == case["seal"]


# Detectors


def test_lexicons_load_in_web_order():
    rules = load_lexicons()
    assert len(rules) == 20
    assert [rule.language for rule in rules[:4]] == ["en", "en", "ar", "ar"]
    assert rules[0].category == "urgency"


@pytest.mark.parametrize(
    ("text", "category"),
    [
        ("Reply within 24 hours", "urgency"),
        ("خلال 24 ساعة", "urgency"),
        ("Your licence will be suspended", "threat_penalty"),
        ("سيتم إيقاف حسابك", "threat_penalty"),
        ("You have won a cash prize", "reward_lure"),
        ("لديك استرداد رسوم", "reward_lure"),
        ("Please pay now", "payment_request"),
        ("أرسل رقم البطاقة", "payment_request"),
        ("Share the OTP", "credential_request"),
        ("أرسل رمز التحقق", "credential_request"),
    ],
)
def test_each_category_fires_in_english_and_arabic(text, category):
    assert [flag.category for flag in lexicon_flags(extract(text))] == [category]


@pytest.mark.parametrize(
    "text",
    [
        "Your appointment is confirmed for Monday.",
        "تم تأكيد موعدك يوم الاثنين",
        "The payroll office is closed",
        "cotp and repayment schedules",
    ],
)
def test_ordinary_messages_raise_no_phrase_flags(text):
    assert lexicon_flags(extract(text)) == []


def test_phrases_inside_links_are_not_flagged():
    found = extract("See https://example.test/refund-now")
    assert [flag.category for flag in lexicon_flags(found)] == []


@pytest.mark.parametrize("case", PARITY["cases"], ids=lambda case: case["text"][:40])
def test_red_flags_match_the_web_stand_in(case):
    flags, _ = detect(extract(case["text"]), OFFICIALS)
    got = [[flag.category, flag.start, flag.end, flag.matched_text, flag.reason_code] for flag in flags]
    assert got == case["red_flags"]


def test_hero_sms_has_the_four_engine_flags():
    hero = PARITY["cases"][0]["text"]
    flags, _ = detect(extract(hero), FUJAIRAH)
    assert [flag.category for flag in flags] == [
        "reward_lure",
        "urgency",
        "threat_penalty",
        "lookalike_domain",
    ]
    for flag in flags:
        assert hero[flag.start : flag.end] == flag.matched_text


# Matcher


def test_edit_distance_and_similarity():
    assert edit_distance("fujairah", "fujairah") == 0
    assert edit_distance("fujairah", "fujiarah") == 1  # a swap counts once
    assert edit_distance("fujairah", "fujirah") == 1
    assert similarity("abcd", "abce") == 0.75
    assert similarity("", "") == 1.0


def test_skeleton_maps_look_alike_characters():
    assert skeleton("fuja1rah") == skeleton("fujairah")
    assert skeleton("fuj-airah") == skeleton("fujairah")
    assert skeleton("fujаirah") == skeleton("fujairah")
    assert skeleton("rnof") == skeleton("mof")


@pytest.mark.parametrize(
    ("host", "technique"),
    [
        ("fujairah.com", "tld_swap"),
        ("fuj-airah.ae", "hyphenation"),
        ("fuja1rah.ae", "homoglyph"),
        ("fujiarah.ae", "typo"),
        ("fujairah.ae.secure-pay.xyz", "subdomain_abuse"),
        ("fujairah-refund.com", "combosquat"),
        ("fujairahpay.com", "combosquat"),
        ("xn--fujirah-4fg.ae", "homoglyph"),
    ],
)
def test_technique_guess(host, technique):
    parts = split_domain(host)
    assert parts is not None
    nearest = find_nearest_official(parts, FUJAIRAH)
    assert (nearest.technique if nearest else None) == technique


def test_unrelated_domains_and_short_brands_are_not_lookalikes():
    assert find_nearest_official(split_domain("weather.com"), FUJAIRAH) is None
    # "tax" is shorter than the minimum brand length, so taxi.com is not a look-alike.
    assert find_nearest_official(split_domain("taxi.com"), [OfficialEntry("tax.gov.ae", "fta")]) is None


def test_parity_nearest_official():
    for case in PARITY["cases"]:
        _, assessments = detect(extract(case["text"]), OFFICIALS)
        found = [entry.nearest for entry in assessments if entry.nearest]
        found.sort(key=lambda nearest: nearest.kind != "close_match")
        got = (
            [found[0].official_domain, found[0].technique, found[0].distance, found[0].similarity]
            if found
            else None
        )
        assert got == case["nearest"], case["text"]
