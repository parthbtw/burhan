"""Assemble the reproducible training datasets for the message model and the URL model.

Run from services/engine (or pnpm ml:data from the repository root):

    uv run python -m burhan_engine.training.datasets

Inputs, all written by the sourcing steps (nothing is downloaded here):
- data/synthetic/messages/*.jsonl: hand-written synthetic messages (committed).
- data/interim/messages/*.jsonl: normalised public message datasets (gitignored).
- data/interim/urls/*.jsonl and data/interim/meta/uae_official_catalog.json (gitignored).

Outputs:
- data/processed/messages/{train,val,test,demo_checks}.jsonl and manifest.json
- data/processed/urls/{train,val,test,test_hard,demo_checks}.jsonl and manifest.json
- data/processed/burhan_messages_v1.zip, and a copy in the owner's Google Drive folder Burhan_Colab
- data/cards/: one card per source plus messages_v1.md and urls_v1.md (committed)

Every choice is driven by a fixed seed through stable hashes, and the manifests carry no clock
times, so the same inputs rebuild byte-identical files. URLs are handled only as strings: nothing
here fetches, opens, or resolves any URL from any dataset.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import random
import re
import shutil
import sys
import unicodedata
import zipfile
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from burhan_engine.training import common
from burhan_engine.training.dataset_sources import SOURCES
from burhan_engine.training.lookalike_synth import registrable

logger = logging.getLogger(__name__)

SEED = common.DATASET_SEED
SPLITS = ("train", "val", "test")
MESSAGES_VERSION = "messages_v1"
URLS_VERSION = "urls_v1"
LICENCE_STATEMENT = (
    "Licences were not checked as a constraint for this training data, by the owner's decision of "
    "10 Nov 2026. Each licence is recorded as found, for reference, and has not been reviewed."
)

DATA_DIR = common.REPO_ROOT / "data"
SYNTHETIC_MESSAGE_DIR = DATA_DIR / "synthetic" / "messages"
INTERIM_MESSAGE_DIR = DATA_DIR / "interim" / "messages"
INTERIM_URL_DIR = DATA_DIR / "interim" / "urls"
OFFICIAL_CATALOG = DATA_DIR / "interim" / "meta" / "uae_official_catalog.json"
PROCESSED_DIR = DATA_DIR / "processed"
CARDS_DIR = DATA_DIR / "cards"
DEMO_LOOKALIKES_TS = common.REPO_ROOT / "apps" / "web" / "lib" / "demo" / "fixtures" / "lookalikes.ts"
BUNDLE_NAME = "burhan_messages_v1.zip"
BUNDLE_FOLDER = "burhan_messages_v1"
DRIVE_FOLDER = "Burhan_Colab"
# A fixed timestamp inside the zip, so rebuilding the bundle gives the same bytes and SHA-256.
ZIP_DATE_TIME = (2026, 11, 10, 0, 0, 0)

# Messages ---------------------------------------------------------------------------------------

MESSAGE_KEYS = (
    "id",
    "text",
    "label",
    "label_kind",
    "lang",
    "channel",
    "source",
    "synthetic",
    "family",
    "orig_label",
)
MAX_TEXT_CHARS = common.MAX_TEXT_CHARS
# label 1 = scam, phishing, fraud, or spam; label 0 = legitimate traffic, including personal chat
# and legitimate marketing (promo). label_kind keeps the finer kind.
LABEL_OF_KIND = {"scam": 1, "phishing": 1, "spam": 1, "legit": 0, "ham": 0, "promo": 0}
LANGS = frozenset({"en", "ar", "mixed"})
CHANNELS = frozenset({"sms", "email", "whatsapp", "social", "other"})

HANDWRITTEN_SOURCES = ("synthetic_scam_en", "synthetic_scam_ar", "synthetic_legit_en", "synthetic_legit_ar")
ARABIC_PUBLIC_SOURCES = (
    "alsantali_ar_sms_spam",
    "hosam_ar_text_spam",
    "kaddoura_ar_spam_tweets",
    "alzobudi_ar_spam_ham_tweets",
    "alharthi_ar_lowquality_tweets",
    "religious_scam_tweets",
    "tabayn_ar_sms",
    "salloum_bilingual_phish_email",
    "ar_phish_legit_emails_1250",
    "alzahrani_ar_phish_emails",
    "uci_sms_mt_adeenilyas",
    "uci_sms_mt_m2m100",
    "opentextshield_sms_mt",
    "aslc448_ar_scam_calls",
    "egyptian_pii_call_scripts",
    "fredzhang_all_scam_spam_ar",
    "etiaq_ar_spam_extra",
    "haseen_ar_phishing",
    "apg_jo_arabic_phishing",
    "intisar3_bilingual_spam",
    "agadar_iraqi_seeds",
    "sultannizar_dialectal_phishing",
    "zeyadkarim_ar_phishing_10k",
    "alqurashi_se_benchmark",
    "qatar_scam_shield_eval",
    "beawake_eval",
    "scam_game_gcc_cards",
    "scambench_ar_culture",
    "sanad_sa_bank_sms",
    "gulf_ar_tweets_2018_2020",
)
ENGLISH_PUBLIC_SOURCES = (
    "uci_sms_spam",
    "mendeley_smishing",
    "nus_sms_corpus",
    "british_english_sms",
    "exais_sms",
    "smishtank",
    "sp24_smishing",
    "spamhunter",
    "super_sms",
    "revised_indian_sms",
    "difraud_sms",
    "scamshield_sidzzz",
    "scam_ham_india",
    "discord_phishing_scam",
    "deysi_spam_detection",
    "hinglish_scam_text",
    "sms_spam_category",
    "adaption_sms_fraud",
    "mendeley_balanced_smishing",
    "india_spam_sms",
    "sentinel_scam_multiclass",
    "africa_smishing",
    "indian_scam_sms_synth",
    "sms_otp_spam",
    "smishing_synthetic_itsg",
    "scamguardbench",
    "jawbreaker_scam",
    "emunah_fraud_messages",
    "scamshield_rehan_synthetic",
    "aura_phishing_corpus",
    "seven_phishing_email",
    "zefang_phishing_email",
    "phishing_email_v2_cybersectony",
    "clair_email_fraud",
    "difraud_phishing",
    "all_scam_spam",
    "telegram_spam_ham",
    "llmgen_phishing_email",
    "darkknight_phishing_benign",
    "difraud_job_scams",
)
# UCI SMS and the files that translate or paraphrase it. A test row whose translation or paraphrase
# sits in train would leak (a multilingual model maps translations close together, and the Arabic
# translations keep English tokens), so these sources are kept in train only.
TRAIN_ONLY_SOURCES = frozenset(
    {
        "uci_sms_spam",
        "british_english_sms",
        "sms_spam_category",
        "mendeley_balanced_smishing",
        "uci_sms_mt_adeenilyas",
        "uci_sms_mt_m2m100",
        "ar_phish_legit_emails_1250",
        "opentextshield_sms_mt",
        "alzahrani_ar_phish_emails",
    }
)
# Evaluation benchmarks and small hand-written sanity sets: test split only, never trained on.
TEST_ONLY_SOURCES = frozenset(
    {"scamguardbench", "qatar_scam_shield_eval", "beawake_eval", "scam_game_gcc_cards"}
)
# Unlabelled Gulf tweets used as ham would otherwise be 45 percent of all Arabic rows and teach the
# model that Gulf chatter means legitimate; the cap keeps a large but not dominant share.
SOURCE_CAPS = {"gulf_ar_tweets_2018_2020": 25_000}
# The hero demo story and the Seal features depend on these families, so they always stay in train.
KEEP_IN_TRAIN_FAMILIES = frozenset(
    {
        # Legitimate promotions with an opt-out line must be in training data; the bank and operator
        # promotion families are held out to measure them.
        "retail_promo_optout",
        "fee_refund_finance_dept",
        "fake_seal_code_copy",
        "otp_code_with_do_not_share_warning",
        "burhan_sealed_official_message",
    }
)
FAMILY_TEST_SHARE = 0.2
FAMILY_VAL_SHARE = 0.1
PUBLIC_TEST_SHARE = 0.1
PUBLIC_VAL_SHARE = 0.1
BASE64_MIN_CHARS = 80
BASE64_MAX_SHARE = 0.5
DEMO_FUZZY_CUTOFF = 85.0

# The hero demo texts (docs/design/DEMO_FACTS.md, apps/web/lib/demo/fixtures/scenario.ts).
DEMO_SEAL_CODE = "7K4Q-2M9X"
DEMO_EXPIRED_CODE = "3H8D-5T2W"
HERO_SMS_EN = (
    "Fujairah Finance Dept: You have a pending fee refund of AED 350. Claim it within 24 hours or it "
    "will be cancelled: https://fujairah-refund.com/claim"
)
HERO_SMS_AR = (
    "دائرة المالية بالفجيرة: لديك استرداد رسوم معلق بقيمة 350 درهماً. طالب به خلال 24 ساعة وإلا "
    "سيتم إلغاؤه: https://fujairah-refund.com/claim"
)
GENUINE_SEALED_TEXT = (
    "Fujairah Finance Department: Your trade licence fee of AED 1,200 is due on 30 Nov 2026. Pay only "
    "through fujairah.ae."
)
EXPIRED_SEALED_TEXT = (
    "Fujairah Finance Department: Your fee statement for October 2026 is ready. View it only through "
    "fujairah.ae."
)
SISTER_SCAM_SMS = (
    "Fujairah Finance: update your payment details to receive your refund: https://fujairahpay.com/update"
)
HERO_REPORT_VARIANTS_EN = (
    "Fujairah Finance Dept: You have a pending fee refund of AED 350. Claim it within 24 hours or it "
    "will be cancelled: fujairah-refund.com/claim",
    "FUJAIRAH FINANCE: Your fee refund of AED 350 is waiting. Claim within 24 hours or it will be "
    "cancelled https://fujairah-refund.com/claim",
    "Fujairah Finance Department: your fee refund of AED 350 is ready. Confirm your card details within "
    "24 hours: https://fujairah-refund.com/claim",
    "Dear customer, Fujairah Finance Dept owes you a fee refund of AED 350. Claim today or it will be "
    "cancelled: https://fujairah-refund.com/claim",
)
HERO_REPORT_VARIANTS_AR = (
    "دائرة المالية بالفجيرة: لديك استرداد رسوم بقيمة 350 درهماً. طالب به خلال 24 ساعة: "
    "https://fujairah-refund.com/claim",
    "عزيزي العميل، لديك استرداد رسوم معلق من دائرة المالية بالفجيرة. أكد بيانات بطاقتك خلال 24 ساعة "
    "وإلا سيتم إلغاؤه: fujairah-refund.com/claim",
)
# Look-alike domains shown in the demo (apps/web/lib/demo/fixtures/lookalikes.ts). Rows on them are
# kept out of every split so no model has memorised what the demo shows. The TS file, when present,
# adds any candidate missing here.
DEMO_LOOKALIKE_DOMAINS = frozenset(
    """
    fujairah-refund.com fujairah-fees.net fujairahpay.com fujairah.com-portal.net fujairah-payment.com
    fujairah-eservices.com fujairah-uae-pay.com fujirah.ae fujairrah.ae gov-fujairah.com
    fujairah-finance.net fujiarah.ae fujairsh.ae fujaiorah.ae fuj-airah.ae fujalrah.ae fuja1rah.ae
    xn--fujirah-4fg.ae fujairah-ae.com fujairah-pay.net fujairah-fines.com fujairah-portal.net
    fujairah-secure.net fujairah-verify.com fujairahgov.net fujeirah-finance.com fujayrah-gov.com
    fujaira-fees.com fujairah-finance-gov.com fujairahfinance-refund.com fujairah-gov-pay.com
    """.split()
)

# URLs -------------------------------------------------------------------------------------------

URL_KEYS = ("url", "label", "source", "synthetic", "group", "kind", "target_brand")
# Earlier files win exact-URL dedupe: own data, then curated and recent feeds, then big merges.
URL_FILE_ORDER = (
    "uae_official.jsonl",
    "synthetic_lookalike.jsonl",
    "public_phreshphish.jsonl",
    "public_phishtank.jsonl",
    "public_openphish.jsonl",
    "public_pirocheto_phishing_url.jsonl",
    "public_ealvaradob_urls.jsonl",
    "public_mitake_phish_benign.jsonl",
    "public_uci_phiusiil.jsonl",
    "public_phishing_database_links.jsonl",
    "public_phishing_database_domains.jsonl",
    "public_malicious_phish.jsonl",
    "public_tranco.jsonl",
    "public_tranco_uae.jsonl",
)
URL_SKIP_FILES = frozenset({"public_cross_source_conflicts.jsonl"})
OFFICIAL_URL_SOURCES = frozenset({"uae_official", "uae_official_paths"})
LOOKALIKE_URL_SOURCES = frozenset({"synthetic_lookalike"})
FORCED_URL_SOURCES = OFFICIAL_URL_SOURCES | LOOKALIKE_URL_SOURCES
# The pilot entity stays in train, like the hero message families.
PILOT_OFFICIAL_DOMAINS = frozenset({"fujairah.ae", "fujairah.gov.ae"})
URL_BUCKETS = ("nopath", "path")
URL_FORMATS = ("domain", "path_noscheme", "scheme_nopath", "scheme_path")
# The surface put back on every canonical URL, by seeded hash and independent of the label.
URL_SCHEME_SHARES = (("none", 0.5), ("https", 0.4), ("http", 0.1))
URL_WWW_SHARE = 0.25
URL_SLASH_SHARE = 0.15
_SCHEME_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.\-]*://")
# UAE place names in a host. Almost every .ae or place-token host in the sources was a synthetic
# look-alike, so ordinary UAE commercial sites (carrefouruae.com, amazon.ae) read as phishing; every
# benign host of this kind is kept, and look-alikes are capped inside these slices.
UAE_PLACE_TOKEN = re.compile(
    r"fujairah|dubai|sharjah|ajman|abu-?dhabi|(?<![a-z])al-?ain(?![a-z])|ras-?al-?khaimah|umm-?al-?quwain"
    r"|(?<![a-z])uae|uae(?![a-z])|emirat",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class UrlSampling:
    """How the URL splits are sampled. The defaults build urls_v1; tests pass small values."""

    total: int = 400_000
    split_shares: tuple[tuple[str, float], ...] = (("train", 0.8), ("val", 0.1), ("test", 0.1))
    # Half of each label has a path; inside each half the labels are balanced per surface cell.
    bucket_shares: tuple[tuple[str, float], ...] = (("nopath", 0.5), ("path", 0.5))
    group_test_share: float = 0.1
    group_val_share: float = 0.1
    entity_test_share: float = 0.2
    entity_val_share: float = 0.1
    # At most this many public rows per registrable domain, label, and split, so one phishing kit
    # with thousands of random paths cannot fill a bucket.
    group_cap: int = 20
    # Synthetic look-alikes may fill at most this share of a phishing bucket in any split.
    synthetic_max_share: float = 0.25
    hard_max_rows: int = 20_000
    hard_group_cap: int = 250
    # The .ae and UAE-place-token slices of a split may be at most this share phishing.
    uae_slice_max_label_rate: float = 0.6


DEFAULT_SAMPLING = UrlSampling()


# Shared helpers ---------------------------------------------------------------------------------


# stable_hash lives in common, because the message cleaning there (NUS placeholder values) uses it.
stable_hash = common.stable_hash


def unit_interval(*parts: str) -> float:
    return stable_hash(*parts) / 2**64


def write_jsonl(path: Path, records: Iterable[Mapping[str, Any]]) -> tuple[int, str]:
    """Write records as UTF-8 JSON lines; returns (row count, SHA-256 of the file)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        for record in records:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
            count += 1
    return count, common.file_sha256(path) or ""


def _counter_dict(counter: Mapping[Any, int]) -> dict[str, int]:
    return {str(k): int(v) for k, v in sorted(counter.items(), key=lambda kv: (-kv[1], str(kv[0])))}


# Message cleaning and keys ----------------------------------------------------------------------

_DASHES = common._DASHES
# The string-only cleaning is shared with the engine (common.model_input_text); these names stay
# importable from datasets for existing callers.
normalize_whitespace = common.normalize_whitespace
strip_markup = common.strip_markup
strip_source_artefacts = common.strip_source_artefacts
_BASE64_RUN = re.compile(r"[A-Za-z0-9+/]{60,}={0,2}")
_WORD_CHAR = re.compile(r"\w")
_ARABIC_CHAR = re.compile("[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]")
_LATIN_CHAR = re.compile("[A-Za-zÀ-ɏ]")
_URLISH = re.compile(r"(?:https?://|www\.)\S+|\S+@\S+|\b(?:[A-Za-z0-9\-]+\.)+[A-Za-z]{2,24}(?:/\S*)?")
_INVISIBLE = re.compile("[­؜​-‏‪-‮⁠-⁩﻿]")
_ARABIC_MARKS = re.compile("[ؐ-ًؚ-ٰٟۖ-ۜ۟-۪ۨ-ۭـ]")
_ARABIC_FOLD = str.maketrans(
    {
        "أ": "ا",
        "إ": "ا",
        "آ": "ا",
        "ٱ": "ا",
        "ى": "ي",
        "ة": "ه",
    }
)
_KEY_EMAIL = re.compile(r"\S+@\S+")
_KEY_URL = re.compile(r"(?:[a-z][a-z0-9+.\-]*://|www\.)\S+|\b(?:[a-z0-9\-]+\.)+[a-z]{2,24}\b(?:/\S*)?")
_KEY_DIGITS = re.compile(r"\d+")
_KEY_NONWORD = re.compile(r"[\W_]+")


def base64_share(text: str) -> float:
    """Share of the text inside long base64-looking runs (undecoded attachments, not language)."""
    if not text:
        return 0.0
    return sum(len(run) for run in _BASE64_RUN.findall(text)) / len(text)


def clean_message_text(text: str, channel: str) -> tuple[str, str | None]:
    """The cleaned text and a status: None (fine), "truncated", or a reason to drop the row.

    Emails over the length limit are cut to it, every other channel is dropped instead, because a
    2,000-character SMS or tweet is a merge artifact rather than a real message.
    """
    cleaned = common.clean_text(text)
    if not cleaned or not _WORD_CHAR.search(cleaned):
        return cleaned, "empty"
    if len(cleaned) >= BASE64_MIN_CHARS and base64_share(cleaned) > BASE64_MAX_SHARE:
        return cleaned, "mostly_base64"
    if len(cleaned) > MAX_TEXT_CHARS:
        if channel != "email":
            return cleaned, "too_long"
        return cleaned[:MAX_TEXT_CHARS].rstrip(), "truncated"
    return cleaned, None


def detect_lang(text: str) -> str:
    """en, ar, or mixed from the share of Arabic-script letters among letters, links removed."""
    return common.detect_lang(text)


def dedupe_key(text: str) -> str:
    """Near-exact identity of a message: NFKC, casefolded, Arabic letter forms folded, links,
    emails and digits masked, punctuation removed. Two messages that differ only in an amount, a
    reference number, or a link get the same key."""
    key = unicodedata.normalize("NFKC", text).casefold()
    key = _INVISIBLE.sub("", key)
    key = _ARABIC_MARKS.sub("", key).translate(_ARABIC_FOLD)
    key = _KEY_EMAIL.sub(" e ", key)
    key = _KEY_URL.sub(" u ", key)
    key = _KEY_DIGITS.sub("0", key)
    key = _KEY_NONWORD.sub(" ", key)
    return " ".join(key.split())


def label_kind_for(label: int, kind: str | None) -> str:
    """A label_kind that agrees with the label (the label is the source's decision and wins)."""
    if kind in LABEL_OF_KIND and LABEL_OF_KIND[kind] == label:
        return kind
    # Promo with label 1 is unsolicited advertising, which the policy calls spam.
    return "spam" if label == 1 else "legit"


def normalize_message_record(raw: Mapping[str, Any]) -> tuple[dict[str, Any] | None, str | None]:
    """A cleaned record in the message schema, or (None, reason) when the row must be dropped.

    Arabic and mixed rows get the canonical Arabic spelling (common.canonical_arabic), the same
    mapping the engine applies before scoring. The cleaned text before that mapping is kept in the
    private _raw field, because the label filters and the demo checks read the original wording.
    """
    text, label, source = raw.get("text"), raw.get("label"), raw.get("source")
    if not isinstance(text, str) or label not in (0, 1) or not isinstance(source, str) or not raw.get("id"):
        return None, "invalid_record"
    channel = raw.get("channel") if raw.get("channel") in CHANNELS else "other"
    cleaned, status = clean_message_text(text, channel)
    if status not in (None, "truncated"):
        return None, status
    detected = detect_lang(cleaned)
    lang = raw.get("lang") if raw.get("lang") in LANGS else detected
    orig_label = str(raw.get("orig_label") if raw.get("orig_label") is not None else "")
    label_value, kind = int(label), raw.get("label_kind")
    relabelled = False
    # The source's own "Legitimate Religious Post" class was mapped to 1 by mistake.
    if source == "religious_scam_tweets" and orig_label.startswith("Legitimate") and label_value == 1:
        label_value, kind, relabelled = 0, "legit", True
    model_text = common.canonical_arabic(cleaned) if lang in ("ar", "mixed") or detected != "en" else cleaned
    record = {
        "id": str(raw["id"]),
        "text": model_text,
        "label": label_value,
        "label_kind": label_kind_for(label_value, kind),
        "lang": lang,
        "channel": channel,
        "source": source,
        "synthetic": bool(raw.get("synthetic")),
        "family": str(raw.get("family") or source),
        "orig_label": orig_label,
    }
    record["_raw"] = cleaned
    record["_key"] = dedupe_key(model_text)
    record["_status"] = status
    record["_kind_fixed"] = record["label_kind"] != kind and not relabelled
    record["_lang_detected"] = raw.get("lang") not in LANGS
    record["_relabelled"] = relabelled
    record["_canonical"] = model_text != cleaned
    return record, None


# Label policy filters ---------------------------------------------------------------------------
#
# Several public sources label every unsolicited message 1, so genuine operator, bank and retail
# promotions, OTP messages and fraud advisories sit in label 1, while the policy (an honest offer
# from a real sender is legitimate) says 0. Rather than relabel them by guesswork, the rows below
# are dropped with a logged reason before splitting. A label-1 row of a promotion-heavy source is
# kept only when it carries a scam cue: a credential, OTP or card request, a prize, a blocked or
# suspended account, KYC, a premium-rate shortcode, a money or job lure, a parcel fee, a payment
# request, or a link plus urgency.

_I = re.IGNORECASE


def _alt(*parts: str) -> str:
    return "|".join(parts)


CUE_LINK = re.compile(
    _alt(
        r"https?://|hxxps?://|www\.",
        r"\b(?:bit\.ly|goo\.gl|tinyurl|t\.co|cutt\.ly|wa\.me)\b",
        r"\b[a-z0-9-]+\.(?:com|net|org|in|pk|ng|me|ly|co|xyz|top|info|site|online|link|ae|sa|uk|us|au)\b(?:/\S*)?",
        r"\[link\]|\burl\b|رابط",
    ),
    _I,
)
CUE_PHONE_CTA = re.compile(
    _alt(
        r"\b(?:call|dial|ring|whatsapp|contact|sms|text|reply|txt)\b[^\n]{0,25}(?:\+?\d[\d\s-]{5,}\d|\b\d{4,6}\b)",
        r"(?:اتصل|اتصال|واتس|تواصل)[^\n]{0,25}\+?\d[\d\s-]{5,}",
    ),
    _I,
)
_URGENCY_EN = re.compile(
    r"\b(?:"
    + _alt(
        r"urgent(?:ly)?|immediately|act now|failure to|expires? today",
        r"within \d+\s?(?:hours?|hrs?|h|minutes?|mins?|days?)\b",
        r"final (?:notice|warning|reminder)",
        r"or (?:your|it|the) (?:\w+ )?(?:will|shall) be",
        r"avoid (?:suspension|blocking|deactivation|penalty|penalties|charges|disconnection|cancellation)",
    )
    + r")\b",
    _I,
)
_URGENCY_AR = re.compile(
    _alt(r"فورا", r"خلال \d+ ?(?:ساع|دقيق|يوم|أيام|ايام)", r"عاجل", r"[آا]خر فرصة", r"قبل فوات")
)
_BLOCK_NOUN = (
    r"\b(?:account|a/c|sim|card|service|power|electricity|connection|membership|subscription|login|access"
    r"|wallet|e?kyc|number|line|profile|upi|atm|debit|mailbox|email|apple id|icloud|password|netbanking)\b"
)
_BLOCK_VERB = (
    r"\b(?:block|suspen|lock|restrict|disabl|disconnect|deactivat|terminat|freez|frozen|expir|clos|barr)\w*"
)
# Plain promotion and information wording, for the sources where a row with no scam cue but a link
# or a phone number is still more likely a scam than an advert.
PROMO_CUE = re.compile(
    _alt(
        r"\b(?:offers?|sale|discount|deals?|shop|shopping|buy|recharge|subscribe|unsubscribe|unsub|opt ?out"
        r"|optout|cashback|free trial|book now|order now|new launch|admissions?|course|classes|webinar"
        r"|collection|store|stores|outlet|plots?|flats?|apartments?|insurance|newsletter|recipe|video link"
        r"|data (?:pack|plan|bundle)|t\s?&\s?cs?|tnc)\b",
        r"\d+\s?%\s?(?:off|discount|cashback)|\bto stop\b|\bstop to\b",
        r"عرض|عروض|خصم|تخفيض|اشترك|الاشتراك|باق[ةه]|تسوق|اشتر|متجر|تذاكر|مطعم|تأمين|قسط|قسيم[ةه]|كوبون",
    ),
    _I,
)
SCAM_CUES_EN: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "credential",
        re.compile(
            r"\b(?:"
            + _alt(
                r"otp|one[\s-]?time[\s-]?(?:password|pin|code)|cvv|cvc|password|passcode",
                r"pin(?:\s?(?:code|number|no))?|card (?:number|details|no)|bank (?:details|account)",
                r"account (?:number|details|no)|net\s?banking|upi pin|login (?:details|id)",
                r"(?:log|sign) ?in (?:to|at|here|now|with)",
                r"re-?verify|verification (?:required|pending|failed|needed)|(?:verify|update|confirm) "
                r"(?:now|here|immediately|it|account)",
                r"(?:verify|confirm|update|validate|re-?activate|unlock|restore|secure) "
                r"(?:your|ur|the) (?:\w+ ){0,2}"
                r"(?:account|identity|details|card|information|info|kyc|pan|aadhaa?r|profile|number|sim|wallet"
                r"|payment|data|id|access)",
            )
            + r")\b",
            _I,
        ),
    ),
    (
        "prize",
        re.compile(
            r"\b(?:"
            + _alt(
                r"you(?:'ve| have| r| are)? (?:won|been (?:selected|chosen))",
                r"won (?:a|an|the|rs|inr|\$|£|aed|n|cash|prize)",
                r"winner|prize|lottery|lucky draw|jackpot|giveaway|gift card",
                r"free (?:iphone|phone|laptop|gift card)",
                r"claim (?:your|ur|the) (?:\w+ )?(?:prize|reward|gift|cash|money|refund|bonus|voucher)",
                r"congratulations?!? (?:you|ur|your)",
            )
            + r")\b",
            _I,
        ),
    ),
    (
        "blocked",
        re.compile(
            _alt(
                _BLOCK_NOUN + r"\W+(?:\w+\W+){0,6}?" + _BLOCK_VERB,
                _BLOCK_VERB + r"\W+(?:\w+\W+){0,6}?" + _BLOCK_NOUN,
                r"\b(?:unauthori[sz]ed|unusual (?:activity|sign-?in|login)|unknown (?:ip|device|login)"
                r"|new payee"
                r"|new device|login attempt|place on hold|placed on hold)\b",
                r"\bwill be (?:closed|cancelled|canceled|charged|disconnected)\b",
            ),
            _I,
        ),
    ),
    ("kyc", re.compile(r"\b(?:re-?|e-?)?kyc\b|\bpan\s?card\b|\baadhaa?r\b", _I)),
    (
        "premium_rate",
        re.compile(
            _alt(
                r"\b(?:txt|text|send|reply|sms)\b[^.\n]{0,40}\bto\s+[6-8]\d{4}\b",
                r"(?:£|gbp)\s?\d+(?:\.\d+)?\s?(?:/|per)\s?(?:msg|min|wk|week|txt)",
                r"\b150p\b|\b\d{2,3}p\s?(?:/|per)\s?(?:min|msg)\b|\b09\d{9}\b",
            ),
            _I,
        ),
    ),
    (
        "money_or_job_lure",
        re.compile(
            r"\b(?:"
            + _alt(
                r"work from home|part[\s-]?time (?:job|work|employee|staff)",
                r"earn (?:rs\.?|inr|\$|£|aed|n|up to)?\s?\d[\d,]*\s?"
                r"(?:daily|per day|a day|weekly|per week|per hour)",
                r"daily (?:income|earning|salary|pay)|guaranteed (?:returns?|profit|income)",
                r"double your (?:money|investment)|investment (?:opportunity|plan)|crypto|bitcoin|forex|usdt",
                r"earn\b[^\n]{0,30}\bper (?:day|month|week)|per day|/day",
                r"loan (?:approved|sanctioned)|instant loan",
            )
            + r")\b",
            _I,
        ),
    ),
    (
        "parcel_fee",
        re.compile(
            r"\b(?:parcel|package|shipment|delivery|courier)\b[^\n]{0,80}"
            r"\b(?:on hold|held|customs|re-?deliver"
            r"|unpaid|pay|fee|confirm (?:your )?address|update (?:your )?address|failed|missed|reschedule)\b",
            _I,
        ),
    ),
    (
        "payment_request",
        re.compile(
            r"\b(?:"
            + _alt(
                r"request(?:ed)? money|money request|will be debited|approve the request|collect request",
                r"send (?:me )?money|transfer (?:the )?(?:money|amount|fee)",
                r"pay (?:a |the )?(?:small |processing |release |clearance )?(?:fee|charge)",
                r"tax (?:refund|rebate|credit)|refund (?:of|is|has been)",
                r"outstanding (?:fine|toll|bill)|unpaid (?:toll|fine|bill|invoice)",
                r"unclaimed|entitlement|cash support|credit alert|payment instruction|letter of demand",
            )
            + r")\b",
            _I,
        ),
    ),
    (
        "click_action",
        re.compile(
            r"\bclick\b[^\n]{0,30}\b(?:to|and) (?:claim|verify|update|confirm|unlock|activate|avoid|redeem"
            r"|receive|collect|get your)\b",
            _I,
        ),
    ),
)
SCAM_CUES_AR: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "credential",
        re.compile(
            _alt(
                r"رمز التحقق|رمز التفعيل|كلمة (?:المرور|السر)|الرقم السري|الرمز السري",
                r"رقم البطاق|بيانات البطاق|بيانات(?:ك| حساب)|تحديث (?:بيانات|البيانات|معلومات)",
                r"ادخل|أدخل|سجل دخول|تسجيل الدخول|حسابك البنكي|رقم الحساب|الآيبان|الايبان",
            )
        ),
    ),
    ("prize", re.compile(r"فزت|فوزك|فاز|ربحت|الفائز|فائز|جائز|جاٸز|مبروك|سحب على|السحب|[اإ]ربح")),
    (
        "blocked",
        re.compile(r"[إا]يقاف|موقوف|تعليق|معلق|تجميد|مجمد|حظر|محظور|[إا]غلاق|سيتم (?:[إا]لغاء|حذف|خصم)"),
    ),
    ("money_lure", re.compile(r"قرض|تمويل فوري|بدون كفيل|استثمار|[أا]رباح|دخل يومي|ربح يومي|عمل من المنزل")),
    ("premium_rate", re.compile(r"(?:[أا]رسل|[اإ]رسال)\s+\S+\s+(?:[إا]لى|على)\s*[6-8]\d{4}\b|\b09\d{9}\b")),
)
# Genuine one-time passwords and fraud advisories: "never share this code", "we will never ask".
_OTP_WORD = (
    r"otp|one[\s-]?time[\s-]?(?:password|pin|code)|verification code|security code"
    r"|confirmation code|login code"
)
OTP_OR_ADVISORY = re.compile(
    _alt(
        r"\b(?:" + _OTP_WORD + r"|tac|pin|code|password)\b[^\n]{0,140}"
        r"\b(?:never|do not|don'?t|dont|not to|pls do not)\b[^\n]{0,25}"
        r"\b(?:share|disclose|give|tell|reveal)\b",
        r"\b(?:never|do not|don'?t|dont)\b[^\n]{0,25}\b(?:share|disclose|reveal)\b[^\n]{0,70}"
        r"\b(?:otp|code|pin|password|tac|cvv)\b",
        r"\b(?:" + _OTP_WORD + r"|tac)\b[^\n]{0,30}\b(?:is|:)\s*\d{4,8}\b",
        r"\b(?:beware|be aware|be alert|will never (?:ask|call|request)|never (?:asks?|calls?|requests?)"
        r"|report (?:spam|fraud)|fraud alert|thank you for (?:reporting|report)"
        r"|do not click on (?:unknown|suspicious))\b",
        r"(?:رمز|كود)(?: التحقق| التفعيل| الدخول)?[^\n]{0,30}(?:هو|:)\s*\d{4,8}",
        r"لا (?:تشارك|تعط|تفصح)|لن (?:نطلب|يطلب)|احذر",
    ),
    _I,
)
_COMMERCIAL_PUNCT = re.compile(r"[.,!?:;/]")
_DIGIT = re.compile(r"\d")
INVESTMENT_CHAT = re.compile(
    r"\b(?:professor|assistant|the master|stock|stocks|trading|market|nasdaq|portfolio|recommend\w*"
    r"|profit\w*|invest\w*)\b",
    _I,
)
# Alharthi scam_raw is account-level labelling of forex and stock-tip accounts: a tweet counts as a
# scam only when it solicits (WhatsApp, sign up, guaranteed profit, managed accounts, deposit).
ALHARTHI_SOLICITATION = re.compile(
    _alt(
        r"واتس|سجل|للتسجيل|اشترك|محفظ|[اأ]رباح|تواصل|الخاص|مضمون|بونص|توصيات|دبل|ضاعف",
        r"ادارة حسابات|الفترة التجريبية|مجانا|انضم|افتح حساب|ايداع|00\d{8,}",
    )
)
# Religious "Real Twitter Data" rows are scams only with a sorcery, healer, or donation cue.
RELIGIOUS_SCAM_CUE = re.compile(r"جلب|السحر|روحاني|المطلق|خواتم|مشعوذ|العانس|للتبرع|رقم الحساب|واتس|00\d{6,}")
# Off-target Arabic tweet spam: coupon codes for real retailers. Kept, but capped.
ARABIC_COUPON_SPAM = re.compile(
    r"كوبون|كود خصم|(?<![؀-ۿ])نون(?![؀-ۿ])|نمشي|اي هيرب|\bnoon\b|\bnamshi\b|\biherb\b", _I
)


def message_source_order(sources: Iterable[str], handwritten: Iterable[str]) -> list[str]:
    """Dedupe priority: hand-written synthetic, then Arabic public, then English public."""
    present = set(sources)
    hand = set(handwritten)
    known = list(HANDWRITTEN_SOURCES) + sorted(hand - set(HANDWRITTEN_SOURCES))
    known += list(ARABIC_PUBLIC_SOURCES) + list(ENGLISH_PUBLIC_SOURCES)
    order = [s for s in dict.fromkeys(known) if s in present]
    unknown = sorted(present - set(order))
    for source in unknown:
        logger.warning("Message source %s is not in the priority lists; it goes last.", source)
    return order + unknown


# Demo checks ------------------------------------------------------------------------------------


def demo_check_rows() -> list[dict[str, Any]]:
    """The hero demo messages, for sanity checks only; datasets never train on them."""

    def row(name: str, text: str, label: int, kind: str, lang: str, note: str) -> dict[str, Any]:
        return {
            "id": f"demo-{name}",
            "text": text,
            "label": label,
            "label_kind": kind,
            "lang": lang,
            "channel": "sms",
            "source": "demo_facts",
            "synthetic": True,
            "family": f"demo_{name}",
            "orig_label": note,
        }

    rows = [
        row("hero-sms-en", HERO_SMS_EN, 1, "phishing", "en", "hero fake SMS (English)"),
        row("hero-sms-ar", HERO_SMS_AR, 1, "phishing", "ar", "hero fake SMS (Arabic)"),
        row(
            "genuine-sealed-sms",
            f"{GENUINE_SEALED_TEXT} Burhan code: {DEMO_SEAL_CODE}",
            0,
            "legit",
            "en",
            "genuine sealed SMS, closing moment",
        ),
        row(
            "copy-attack-sms",
            f"{HERO_SMS_EN} Burhan code: {DEMO_SEAL_CODE}",
            1,
            "phishing",
            "en",
            "copy attack: hero scam text with the genuine code pasted on",
        ),
        row(
            "expired-sealed-sms",
            f"{EXPIRED_SEALED_TEXT} Burhan code: {DEMO_EXPIRED_CODE}",
            0,
            "legit",
            "en",
            "genuine text with an expired code; the Seal check, not the text model, flags the expiry",
        ),
        row("sister-scam-sms", SISTER_SCAM_SMS, 1, "phishing", "en", "sister-site scam SMS"),
    ]
    for i, text in enumerate(HERO_REPORT_VARIANTS_EN, start=1):
        rows.append(row(f"hero-report-en-{i}", text, 1, "phishing", "en", "citizen report wording (English)"))
    for i, text in enumerate(HERO_REPORT_VARIANTS_AR, start=1):
        rows.append(row(f"hero-report-ar-{i}", text, 1, "phishing", "ar", "citizen report wording (Arabic)"))
    # Arabic rows carry the canonical Arabic spelling, the same text the models see (and the splits
    # carry), so scoring this file directly matches what the engine scores.
    for item in rows:
        item["text"] = common.canonical_model_text(item["text"], item["lang"])
    return rows


def demo_lookalike_domains(ts_path: Path = DEMO_LOOKALIKES_TS) -> frozenset[str]:
    """The demo look-alike domains: the built-in list plus any candidate in the demo fixtures."""
    domains = set(DEMO_LOOKALIKE_DOMAINS)
    if ts_path.exists():
        found = re.findall(r'candidate:\s*"([^"]+)"', ts_path.read_text(encoding="utf-8"))
        domains.update(d.strip().lower() for d in found if d.strip())
    return frozenset(domains)


def _domain_pattern(domains: Iterable[str]) -> re.Pattern[str] | None:
    ordered = sorted(set(domains), key=lambda d: (-len(d), d))
    if not ordered:
        return None
    alternatives = "|".join(re.escape(d) for d in ordered)
    return re.compile(rf"(?<![\w\-])(?:{alternatives})(?![\w\-])", re.IGNORECASE)


def find_demo_matches(
    rows: Sequence[Mapping[str, Any]],
    demo_rows: Sequence[Mapping[str, Any]],
    demo_domains: Iterable[str],
    cutoff: float = DEMO_FUZZY_CUTOFF,
) -> dict[int, str]:
    """Indexes of rows that copy a demo text (exact key, fuzzy key, or a demo look-alike domain)."""
    from rapidfuzz import fuzz, process

    demo_keys = sorted({dedupe_key(common.canonical_model_text(r["text"], r.get("lang"))) for r in demo_rows})
    raw_demo_keys = {dedupe_key(t) for t in (HERO_SMS_EN, HERO_SMS_AR, *HERO_REPORT_VARIANTS_AR)}
    pattern = _domain_pattern(demo_domains)
    flagged: dict[int, str] = {}
    keys = [r["_key"] if "_key" in r else dedupe_key(r["text"]) for r in rows]
    exact = set(demo_keys)
    for i, (row, key) in enumerate(zip(rows, keys, strict=True)):
        original = row.get("_raw", row["text"])
        if key in exact or dedupe_key(original) in raw_demo_keys:
            flagged[i] = "demo_text_exact"
        elif pattern is not None and pattern.search(original):
            flagged[i] = "demo_lookalike_domain"
    for demo_key in demo_keys:
        low, high = 0.6 * len(demo_key), 1.6 * len(demo_key)
        index = [i for i, key in enumerate(keys) if i not in flagged and low <= len(key) <= high]
        if not index:
            continue
        matches = process.extract(
            demo_key, [keys[i] for i in index], scorer=fuzz.ratio, score_cutoff=cutoff, limit=None
        )
        for _, _, position in matches:
            flagged[index[position]] = "demo_text_near"
    return flagged


# Message dedupe, caps, and splits ---------------------------------------------------------------


def dedupe_messages(
    rows: Sequence[dict[str, Any]], drops: defaultdict[str, Counter[str]] | None = None
) -> list[dict[str, Any]]:
    """Keep the first row of every dedupe key, with rows already ordered by source priority.

    A key that carries both labels inside one source is ambiguous: every row of it in that source
    is dropped and later sources cannot claim it either.
    """
    drops = drops if drops is not None else defaultdict(Counter)
    claimed: dict[str, tuple[str, int] | None] = {}
    kept: list[dict[str, Any]] = []
    start = 0
    while start < len(rows):
        source = rows[start]["source"]
        end = start
        while end < len(rows) and rows[end]["source"] == source:
            end += 1
        block = rows[start:end]
        labels: defaultdict[str, set[int]] = defaultdict(set)
        for row in block:
            labels[row["_key"]].add(row["label"])
        seen_here: set[str] = set()
        for row in block:
            key = row["_key"]
            if key in claimed:
                owner = claimed[key]
                if owner is None:
                    drops[source]["blocked_ambiguous_key"] += 1
                elif owner[1] != row["label"]:
                    drops[source]["cross_source_label_conflict"] += 1
                else:
                    drops[source]["duplicate_of_earlier_source"] += 1
                continue
            if len(labels[key]) > 1:
                drops[source]["label_conflict_within_source"] += 1
                continue
            if key in seen_here:
                drops[source]["duplicate_within_source"] += 1
                continue
            seen_here.add(key)
            kept.append(row)
        for key, found in labels.items():
            if key not in claimed:
                claimed[key] = (source, next(iter(found))) if len(found) == 1 else None
        start = end
    return kept


def apply_source_caps(
    rows: Sequence[dict[str, Any]],
    caps: Mapping[str, int],
    seed: str = SEED,
    drops: defaultdict[str, Counter[str]] | None = None,
) -> list[dict[str, Any]]:
    """Keep at most caps[source] rows of a source, chosen by stable hash (a seeded random sample)."""
    drops = drops if drops is not None else defaultdict(Counter)
    keep_ids: set[str] = set()
    for source, cap in caps.items():
        members = [r for r in rows if r["source"] == source]
        if len(members) > cap:
            members.sort(key=lambda r: stable_hash(seed, "cap", r["id"]))
            drops[source]["source_cap"] += len(members) - cap
            members = members[:cap]
        keep_ids.update(r["id"] for r in members)
    return [r for r in rows if r["source"] not in caps or r["id"] in keep_ids]


@dataclass(frozen=True)
class PatternCap:
    """At most cap rows of (source, label) whose original text matches pattern (None: every row)."""

    source: str
    label: int
    pattern: re.Pattern[str] | None
    cap: int
    reason: str
    orig_label: str | None = None


# Off-target Arabic tweet spam is kept as a minority of the Arabic positives instead of half of
# them: coupon codes for real retailers (which made the retailer's name a scam word) and sexual
# solicitation are not the government-impersonation scams Burhan is for.
# Machine-translated Arabic SMS was mostly legitimate (UCI and OpenTextShield ham) while LLM-written
# Arabic SMS was mostly scam, so "translated" read as "legitimate"; the translated ham is capped so
# the positive rate of each origin is closer (the counts are in data_slices.origin).
PATTERN_CAPS: tuple[PatternCap, ...] = (
    PatternCap("alharthi_ar_lowquality_tweets", 1, ARABIC_COUPON_SPAM, 300, "off_target_coupon_spam_cap"),
    PatternCap("alzobudi_ar_spam_ham_tweets", 1, None, 300, "off_target_sexual_spam_cap"),
    # The rest of Alharthi's clean_labeled spam (weight-loss and adult products, follower sales) is
    # off-target too and was 40 percent of the Arabic positives; it is kept as a minority.
    PatternCap(
        "alharthi_ar_lowquality_tweets", 1, None, 4_000, "off_target_tweet_spam_cap", "clean_labeled:1"
    ),
    PatternCap("uci_sms_mt_adeenilyas", 0, None, 1_000, "machine_translated_ham_cap"),
    PatternCap("uci_sms_mt_m2m100", 0, None, 2_000, "machine_translated_ham_cap"),
    PatternCap("opentextshield_sms_mt", 0, None, 2_500, "machine_translated_ham_cap"),
)


def apply_pattern_caps(
    rows: Sequence[dict[str, Any]],
    caps: Sequence[PatternCap] = PATTERN_CAPS,
    seed: str = SEED,
    drops: defaultdict[str, Counter[str]] | None = None,
) -> list[dict[str, Any]]:
    drops = drops if drops is not None else defaultdict(Counter)
    removed: set[str] = set()
    for cap in caps:
        members = [
            r
            for r in rows
            if r["source"] == cap.source
            and r["label"] == cap.label
            and (cap.orig_label is None or r["orig_label"] == cap.orig_label)
            and (cap.pattern is None or cap.pattern.search(r.get("_raw", r["text"])))
        ]
        if len(members) > cap.cap:
            members.sort(key=lambda r: stable_hash(seed, "pattern-cap", cap.reason, r["id"]))
            for row in members[cap.cap :]:
                removed.add(row["id"])
            drops[cap.source][cap.reason] += len(members) - cap.cap
    return [r for r in rows if r["id"] not in removed]


# Label filters --------------------------------------------------------------------------------

# Label-1 rows of these sources are mostly genuine promotions, quotes and operator notices, so they
# are kept only with a scam cue.
STRICT_CUE_SOURCES = frozenset({"exais_sms", "revised_indian_sms", "alsantali_ar_sms_spam"})
# These mix promotions and scams (SpamHunter is lemmatised and digit-masked, so cues miss more): a
# row without a scam cue is dropped when it reads as a promotion or carries no link or phone number.
SOFT_CUE_SOURCES = frozenset({"spamhunter", "super_sms"})
# Only these original labels of these sources are soft-filtered (their phishing class is kept).
SOFT_CUE_ORIG_LABELS = {"opentextshield_sms_mt": frozenset({"spam"})}
# Sources whose label 1 holds genuine OTP messages, carrier fraud advisories and bank alerts.
OTP_FILTERED_SOURCES = frozenset({"spamhunter", "super_sms", "scamshield_sidzzz", "opentextshield_sms_mt"})
# What each drop reason says about the removed rows, for the manifest.
FILTER_REASON_KIND = {
    "promo_spam_commercial_format": "promo_spam",
    "commercial_corpus_format_ham": "format_shortcut_ham",
    "promo_spam_telemarketing": "promo_spam",
    "promo_spam_no_scam_cue": "promo_spam",
    "otp_or_fraud_advisory_not_scam": "legit_otp_or_advisory",
    "investment_group_chat_in_ham": "scam_chat_in_ham",
    "chat_fragment_in_ham": "fragment",
    "account_level_label_noise": "not_scam_by_content",
    "religious_no_scam_cue": "not_scam_by_content",
}


def scam_cues(text: str, arabic: bool = False) -> list[str]:
    """The scam cues a text carries (empty when none); Arabic texts are checked in both languages."""
    found = [name for name, pattern in SCAM_CUES_EN if pattern.search(text)]
    if arabic:
        found += [f"ar_{name}" for name, pattern in SCAM_CUES_AR if pattern.search(text)]
    urgent = _URGENCY_EN.search(text) or (arabic and _URGENCY_AR.search(text))
    if urgent and CUE_LINK.search(text):
        found.append("link_and_urgency")
    return found


def is_commercial_corpus_format(text: str) -> bool:
    """super_sms rows lowercased with digits and punctuation stripped (a commercial-SMS corpus)."""
    return text == text.lower() and not _DIGIT.search(text) and not _COMMERCIAL_PUNCT.search(text)


def label_filter_reason(row: Mapping[str, Any]) -> str | None:
    """Why a row must be dropped under the label policy, or None to keep it."""
    source, label, orig = row["source"], row["label"], row["orig_label"]
    raw = row.get("_raw", row["text"])
    if source == "super_sms" and is_commercial_corpus_format(raw):
        return "promo_spam_commercial_format" if label == 1 else "commercial_corpus_format_ham"
    if source == "scamshield_sidzzz":
        if orig == "General Spam / Telemarketing":
            return "promo_spam_telemarketing"
        if label == 0 and INVESTMENT_CHAT.search(raw):
            return "investment_group_chat_in_ham"
        if label == 0 and len(raw.split()) <= 3:
            return "chat_fragment_in_ham"
    if label == 1 and source in OTP_FILTERED_SOURCES and OTP_OR_ADVISORY.search(raw):
        if not (CUE_LINK.search(raw) or CUE_PHONE_CTA.search(raw)):
            return "otp_or_fraud_advisory_not_scam"
    if label == 1 and source in STRICT_CUE_SOURCES and not scam_cues(raw, arabic=row["lang"] != "en"):
        return "promo_spam_no_scam_cue"
    soft = source in SOFT_CUE_SOURCES or orig in SOFT_CUE_ORIG_LABELS.get(source, ())
    if label == 1 and soft and not scam_cues(raw, arabic=row["lang"] != "en"):
        if PROMO_CUE.search(raw) or not (CUE_LINK.search(raw) or CUE_PHONE_CTA.search(raw)):
            return "promo_spam_no_scam_cue"
    if source == "alharthi_ar_lowquality_tweets" and orig == "RawData_SCAM_Tweet":
        if not ALHARTHI_SOLICITATION.search(raw):
            return "account_level_label_noise"
    if source == "religious_scam_tweets" and label == 1 and "Real Twitter Data" in orig:
        if not RELIGIOUS_SCAM_CUE.search(raw):
            return "religious_no_scam_cue"
    return None


_MENTION = re.compile(r"@\w+")
_NOT_WORD_OR_SPACE = re.compile(r"[^\w\s]|_|\d")


def alharthi_style_clean(text: str) -> str:
    """The cleaning the Alharthi authors applied to their clean_labeled tweets, for the scam_raw
    rows: canonical Arabic spelling with links as one token, then no mentions, hashtag signs,
    digits, emoji or punctuation, so both labels of that source share one format."""
    out = common.canonical_arabic(text)
    out = _MENTION.sub(" ", out)
    out = _NOT_WORD_OR_SPACE.sub(" ", out)
    return " ".join(out.split())


def apply_label_filters(
    rows: Sequence[dict[str, Any]],
    drops: defaultdict[str, Counter[str]],
    notes: defaultdict[str, Counter[str]],
) -> list[dict[str, Any]]:
    """Drop rows that break the label policy (logged per reason) and reformat Alharthi scam_raw."""
    kept = []
    for row in rows:
        reason = label_filter_reason(row)
        if reason is not None:
            drops[row["source"]][reason] += 1
            continue
        if row["source"] == "alharthi_ar_lowquality_tweets" and row["orig_label"] == "RawData_SCAM_Tweet":
            row["text"] = alharthi_style_clean(row["_raw"])
            row["_key"] = dedupe_key(row["text"])
            notes[row["source"]]["scam_raw_cleaned_like_clean_labeled"] += 1
            if not row["text"]:
                drops[row["source"]]["empty"] += 1
                continue
        kept.append(row)
    return kept


# Near-duplicate clusters ----------------------------------------------------------------------
#
# dedupe_key only catches near-exact copies. The same Enron or SpamAssassin mail sits in several
# email corpora with different preprocessing, and templated sets differ only in a store name, so
# rows are also clustered: MinHash LSH over word 3-grams of a stronger key (subject, reply and list
# prefixes, quoted lines and header lines removed) with an exact Jaccard check, plus character
# n-gram cosine for the templated Arabic sources. Every cluster goes to one split.

NEAR_DUP_JACCARD = 0.7
MINHASH_PERMS = 64
MINHASH_BANDS = 16
MINHASH_MAX_SHINGLES = 256
# Signature agreement below this is not worth an exact Jaccard check.
MINHASH_ESTIMATE_FLOOR = 0.5
TEMPLATE_COSINE = 0.8
TEMPLATED_ARABIC_SOURCES = (
    "religious_scam_tweets",
    "haseen_ar_phishing",
    "apg_jo_arabic_phishing",
    "tabayn_ar_sms",
    "zeyadkarim_ar_phishing_10k",
    "sultannizar_dialectal_phishing",
    "sanad_sa_bank_sms",
    "egyptian_pii_call_scripts",
    # The two Arabic translations of UCI SMS, so a held-out translation cannot leak through the other.
    "uci_sms_mt_m2m100",
    "uci_sms_mt_adeenilyas",
)
_STRONG_PREFIX = re.compile(r"^\s*(?:(?:subject|re|fwd?|aw|sv)\s*:\s*|\[[^\]\n]{1,24}\]\s*)+", re.IGNORECASE)
_QUOTED_LINE = re.compile(r"^\s*>.*$", re.MULTILINE)
_HEADER_LINE = re.compile(
    r"^\s*(?:from|to|sent|cc|bcc|date|subject|reply-to)\s*:.*$", re.MULTILINE | re.IGNORECASE
)
_MASK64 = np.uint64(0xFFFFFFFFFFFFFFFF)
_MIX1 = np.uint64(0xBF58476D1CE4E5B9)
_MIX2 = np.uint64(0x94D049BB133111EB)
_GRAM1 = np.uint64(0x9E3779B97F4A7C15)
_GRAM2 = np.uint64(0xC2B2AE3D27D4EB4F)


def strong_key(text: str) -> str:
    """dedupe_key after removing subject, reply and list prefixes, quoted lines and header lines."""
    out = _STRONG_PREFIX.sub("", text)
    out = _QUOTED_LINE.sub(" ", out)
    out = _HEADER_LINE.sub(" ", out)
    return dedupe_key(out)


def _mix64(x: np.ndarray) -> np.ndarray:
    """The splitmix64 finaliser: a fast, well-mixed, deterministic 64-bit hash of each element."""
    with np.errstate(over="ignore"):
        x = (x ^ (x >> np.uint64(30))) * _MIX1
        x = (x ^ (x >> np.uint64(27))) * _MIX2
        return x ^ (x >> np.uint64(31))


class _TokenHasher:
    def __init__(self) -> None:
        self.cache: dict[str, int] = {}

    def __call__(self, token: str) -> int:
        value = self.cache.get(token)
        if value is None:
            value = int.from_bytes(hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest(), "big")
            self.cache[token] = value
        return value


def shingle_sets(keys: Sequence[str], max_shingles: int = MINHASH_MAX_SHINGLES) -> list[np.ndarray]:
    """Sorted unique 64-bit hashes of the word 3-grams of every key (the key itself if shorter)."""
    hasher = _TokenHasher()
    out: list[np.ndarray] = []
    empty = np.zeros(0, dtype=np.uint64)
    for key in keys:
        tokens = key.split()[: max_shingles + 2]
        if not tokens:
            out.append(empty)
            continue
        h = np.fromiter((hasher(t) for t in tokens), dtype=np.uint64, count=len(tokens))
        with np.errstate(over="ignore"):
            if len(h) < 3:
                grams = _mix64(
                    np.array([np.bitwise_xor.reduce(h * _GRAM1) + np.uint64(len(h))], dtype=np.uint64)
                )
            else:
                grams = _mix64(h[:-2] * _GRAM1 + h[1:-1] * _GRAM2 + h[2:])
        out.append(np.unique(grams))
    return out


def minhash_signatures(sets: Sequence[np.ndarray], seed: str, perms: int = MINHASH_PERMS) -> np.ndarray:
    """MinHash signatures of shape (len(sets), perms); an empty set gets the all-ones signature."""
    sizes = np.fromiter((len(s) for s in sets), dtype=np.int64, count=len(sets))
    signature = np.full((len(sets), perms), _MASK64, dtype=np.uint64)
    present = np.flatnonzero(sizes > 0)
    if not len(present):
        return signature
    flat = np.concatenate([sets[i] for i in present])
    starts = np.concatenate(([0], np.cumsum(sizes[present])[:-1]))
    salts = np.array([stable_hash(seed, "minhash", str(p)) for p in range(perms)], dtype=np.uint64)
    for p in range(perms):
        signature[present, p] = np.minimum.reduceat(_mix64(flat ^ salts[p]), starts)
    return signature


def _band_keys(signature: np.ndarray, band: int, rows_per_band: int) -> np.ndarray:
    cols = signature[:, band * rows_per_band : (band + 1) * rows_per_band]
    key = np.zeros(len(signature), dtype=np.uint64)
    with np.errstate(over="ignore"):
        for c in range(cols.shape[1]):
            key = _mix64(key * _GRAM1 + cols[:, c])
    return key


def jaccard(a: np.ndarray, b: np.ndarray) -> float:
    if not len(a) or not len(b):
        return 0.0
    inter = np.intersect1d(a, b, assume_unique=True).size
    return inter / (len(a) + len(b) - inter)


class UnionFind:
    def __init__(self, n: int) -> None:
        self.parent = list(range(n))

    def find(self, x: int) -> int:
        parent = self.parent
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(self, a: int, b: int) -> bool:
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return False
        if ra < rb:
            self.parent[rb] = ra
        else:
            self.parent[ra] = rb
        return True


def _bucket_runs(keys: np.ndarray, valid: np.ndarray) -> Iterable[np.ndarray]:
    """Groups of row indexes that share a band key (only groups of two or more)."""
    index = np.flatnonzero(valid)
    order = index[np.argsort(keys[index], kind="stable")]
    sorted_keys = keys[order]
    if len(order) < 2:
        return
    edges = np.flatnonzero(sorted_keys[1:] != sorted_keys[:-1]) + 1
    bounds = np.concatenate(([0], edges, [len(order)]))
    for start, end in zip(bounds[:-1], bounds[1:], strict=True):
        if end - start >= 2:
            yield order[start:end]


def minhash_pairs(
    sets: Sequence[np.ndarray],
    signature: np.ndarray,
    threshold: float = NEAR_DUP_JACCARD,
    bands: int = MINHASH_BANDS,
    union: UnionFind | None = None,
) -> tuple[UnionFind, int]:
    """Union every LSH candidate pair whose exact Jaccard is at least threshold; returns the
    union-find and the number of verified pairs that joined two clusters."""
    union = union if union is not None else UnionFind(len(sets))
    rows_per_band = signature.shape[1] // bands
    valid = np.fromiter((len(s) > 0 for s in sets), dtype=bool, count=len(sets))
    joined = 0
    for band in range(bands):
        keys = _band_keys(signature, band, rows_per_band)
        for members in _bucket_runs(keys, valid):
            remaining = list(members)
            while len(remaining) > 1:
                leader, rest = remaining[0], np.array(remaining[1:])
                agree = (signature[rest] == signature[leader]).mean(axis=1)
                matched = set()
                for j, est in zip(rest, agree, strict=True):
                    if est < MINHASH_ESTIMATE_FLOOR:
                        continue
                    if union.find(int(j)) == union.find(int(leader)):
                        matched.add(int(j))
                        continue
                    if jaccard(sets[leader], sets[j]) >= threshold:
                        joined += union.union(int(leader), int(j))
                        matched.add(int(j))
                remaining = [int(j) for j in remaining[1:] if int(j) not in matched]
    return union, joined


def template_pairs(
    rows: Sequence[Mapping[str, Any]],
    sources: Iterable[str] = TEMPLATED_ARABIC_SOURCES,
    threshold: float = TEMPLATE_COSINE,
    union: UnionFind | None = None,
    chunk: int = 1500,
) -> tuple[UnionFind, int]:
    """Union rows of the templated sources whose masked character 3-5-gram TF-IDF cosine is at
    least threshold, within each source (template siblings differ in a name or a number)."""
    from sklearn.feature_extraction.text import TfidfVectorizer

    union = union if union is not None else UnionFind(len(rows))
    by_source: defaultdict[str, list[int]] = defaultdict(list)
    wanted = set(sources)
    for i, row in enumerate(rows):
        if row["source"] in wanted:
            by_source[row["source"]].append(i)
    joined = 0
    for source in sorted(by_source):
        index = by_source[source]
        if len(index) < 2:
            continue
        texts = [rows[i]["_key"] for i in index]
        vectorizer = TfidfVectorizer(
            analyzer="char_wb", ngram_range=(3, 5), min_df=2, sublinear_tf=True, dtype=np.float32
        )
        try:
            matrix = vectorizer.fit_transform(texts)
        except ValueError:
            continue
        for start in range(0, len(index), chunk):
            block = (matrix[start : start + chunk] @ matrix.T).toarray()
            hits = np.argwhere(block >= threshold)
            for a, b in hits:
                a_global = start + int(a)
                if a_global < int(b):
                    joined += union.union(index[a_global], index[int(b)])
    return union, joined


@dataclass
class ClusterResult:
    key_of: dict[str, str]  # row id -> cluster key (the smallest _key in the cluster)
    stats: dict[str, Any]


def near_duplicate_clusters(rows: Sequence[dict[str, Any]], seed: str = SEED) -> ClusterResult:
    """Cluster rows (MinHash word 3-grams plus templated-Arabic cosine) and rewrite the family of
    templated-source rows in multi-row clusters to a cluster id."""
    sets = shingle_sets([strong_key(r["text"]) for r in rows])
    signature = minhash_signatures(sets, seed)
    union, minhash_joined = minhash_pairs(sets, signature)
    union, template_joined = template_pairs(rows, union=union)
    members: defaultdict[int, list[int]] = defaultdict(list)
    for i in range(len(rows)):
        members[union.find(i)].append(i)
    key_of: dict[str, str] = {}
    sizes: Counter[int] = Counter()
    cross_source = 0
    clustered_by_source: Counter[str] = Counter()
    templated = set(TEMPLATED_ARABIC_SOURCES)
    family_rewrites = 0
    for group in members.values():
        key = min(rows[i]["_key"] for i in group)
        sizes[min(len(group), 10)] += 1
        if len({rows[i]["source"] for i in group}) > 1:
            cross_source += 1
        for i in group:
            key_of[rows[i]["id"]] = key
            if len(group) > 1:
                clustered_by_source[rows[i]["source"]] += 1
                if rows[i]["source"] in templated:
                    rows[i]["family"] = f"{rows[i]['source']}:tpl{stable_hash(seed, 'tpl', key) % 16**8:08x}"
                    family_rewrites += 1
    stats = {
        "method": (
            f"MinHash LSH ({MINHASH_PERMS} permutations, {MINHASH_BANDS} bands) over word 3-grams of the "
            f"strong key, exact Jaccard >= {NEAR_DUP_JACCARD}; plus character 3-5-gram TF-IDF cosine >= "
            f"{TEMPLATE_COSINE} within the templated Arabic sources; clusters by union-find."
        ),
        "rows": len(rows),
        "clusters": len(members),
        "multi_row_clusters": sum(1 for g in members.values() if len(g) > 1),
        "rows_in_multi_row_clusters": sum(len(g) for g in members.values() if len(g) > 1),
        "cross_source_clusters": cross_source,
        "minhash_pairs_joined": minhash_joined,
        "template_pairs_joined": template_joined,
        "cluster_size_histogram": {("10+" if k == 10 else str(k)): v for k, v in sorted(sizes.items())},
        "clustered_rows_by_source": _counter_dict(clustered_by_source),
        "templated_family_rewrites": family_rewrites,
    }
    return ClusterResult(key_of=key_of, stats=stats)


def near_duplicate_leaks(
    splits: Mapping[str, Sequence[Mapping[str, Any]]],
    seed: str = SEED + ":leak-check",
    threshold: float = NEAR_DUP_JACCARD,
    max_train_candidates: int = 64,
) -> dict[str, Any]:
    """An independent check (other hash seeds than the clustering): for every val and test row,
    is there a train row with exact word-3-gram Jaccard >= threshold among its LSH candidates?"""
    names = [n for n in SPLITS if n in splits]
    rows = [(name, row) for name in names for row in splits[name]]
    sets = shingle_sets([strong_key(row["text"]) for _, row in rows])
    signature = minhash_signatures(sets, seed)
    is_train = np.array([name == "train" for name, _ in rows], dtype=bool)
    valid = np.fromiter((len(s) > 0 for s in sets), dtype=bool, count=len(sets))
    rows_per_band = signature.shape[1] // MINHASH_BANDS
    leaked: dict[int, tuple[int, float]] = {}
    for band in range(MINHASH_BANDS):
        keys = _band_keys(signature, band, rows_per_band)
        for members in _bucket_runs(keys, valid):
            train_members = members[is_train[members]]
            other = [int(i) for i in members[~is_train[members]] if int(i) not in leaked]
            if not len(train_members) or not other:
                continue
            for i in other:
                agree = (signature[train_members] == signature[i]).mean(axis=1)
                order = np.argsort(-agree, kind="stable")[:max_train_candidates]
                for j in train_members[order]:
                    if (signature[j] == signature[i]).mean() < MINHASH_ESTIMATE_FLOOR:
                        break
                    score = jaccard(sets[i], sets[int(j)])
                    if score >= threshold:
                        leaked[i] = (int(j), score)
                        break
    result: dict[str, Any] = {"threshold": threshold, "by_split": {}, "by_source": {}, "examples": []}
    for name in names:
        if name == "train":
            continue
        idx = [i for i, (n, _) in enumerate(rows) if n == name]
        hits = [i for i in idx if i in leaked]
        result["by_split"][name] = {
            "rows": len(idx),
            "with_train_neighbour": len(hits),
            "share": round(len(hits) / len(idx), 5) if idx else 0.0,
        }
        per_source: Counter[str] = Counter(rows[i][1]["source"] for i in hits)
        for source, count in per_source.items():
            result["by_source"].setdefault(name, {})[source] = count
    for i, (j, score) in sorted(leaked.items())[:10]:
        result["examples"].append(
            {
                "row": rows[i][1]["id"],
                "split": rows[i][0],
                "train_row": rows[j][1]["id"],
                "jaccard": round(score, 3),
            }
        )
    return result


# Families and splits --------------------------------------------------------------------------

# The hand-written family hold-out of messages_v1 before new families were added, kept fixed so the
# Arabic scam families and the existing legitimate families stay where they were.
PINNED_FAMILY_SPLITS: dict[str, str] = {
    **{f: "test" for f in ("hajj_umrah_registration", "health_insurance_renewal", "national_lottery_prize")},
    "vehicle_registration_renewal": "test",
    "charity_zakat_donation": "val",
    "telecom_points_redeem": "val",
    **{
        f: "test"
        for f in (
            "gov_anti_scam_awareness_warning",
            "hajj_official_portal_notice",
            "ride_hailing_receipt",
            "telecom_bundle_activated",
            "telecom_monthly_bill",
            "utility_bill_ready_official",
            "vaccination_reminder",
            "visa_status_update_official",
        )
    },
    **{
        f: "val"
        for f in (
            "emirates_id_ready_collection",
            "survey_or_census_official",
            "toll_balance_low_official",
            "vehicle_renewal_reminder_official",
        )
    },
    **{
        f: "train"
        for f in (
            "business_license_renewal",
            "crypto_government_backed",
            "delivery_cod_payment_link",
            "driving_license_points",
            "fake_police_cybercrime_officer",
            "family_emergency_whatsapp",
            "investment_government_scheme",
            "job_offer_government",
            "labour_permit_wps_salary",
            "school_fee_refund",
            "shopping_prize_mall",
            "telecom_sim_suspension",
            "trade_license_fine",
            "appointment_reminder_gov",
            "bank_card_dispatched",
            "bank_transaction_alert",
            "court_hearing_official",
            "fine_issued_official_channel",
            "fine_paid_receipt",
            "health_appointment_reminder",
            "job_application_received_official",
            "otp_code_plain",
            "salary_credited",
            "school_announcement",
            "tax_return_reminder_official",
            "uae_pass_login_notice",
            "vat_registration_confirmation",
            "business_license_issued",
            "charity_donation_receipt_official",
            "emergency_public_alert",
            "food_delivery_receipt",
            "license_renewed_confirmation",
            "parcel_delivered",
            "parcel_out_for_delivery",
            "personal_family_friends",
            "personal_work_colleagues",
            "refund_processed_legit",
            "retail_promo_legit",
            "weather_alert_official",
        )
    },
}
# uci_sms_mt_m2m100 is train only (UCI-derived), but a tenth of its legitimate rows goes to test so
# the "machine-translated means legitimate" shortcut can be measured. Rows whose cluster touches
# train are dropped instead, like the test-only benchmarks.
MT_TEST_HOLDOUT = {"uci_sms_mt_m2m100": (0, 0.1)}


def family_polarity(rows: Iterable[Mapping[str, Any]]) -> dict[str, str]:
    """scam, legit, or mixed for every family, from the labels of its rows."""
    labels: defaultdict[str, set[int]] = defaultdict(set)
    for row in rows:
        labels[row["family"]].add(int(row["label"]))
    return {
        family: ("mixed" if len(found) > 1 else "scam" if 1 in found else "legit")
        for family, found in labels.items()
    }


def choose_heldout_families(
    polarity: Mapping[str, str],
    seed: str = SEED,
    keep_in_train: Iterable[str] = KEEP_IN_TRAIN_FAMILIES,
    test_share: float = FAMILY_TEST_SHARE,
    val_share: float = FAMILY_VAL_SHARE,
    pinned: Mapping[str, str] | None = None,
) -> dict[str, str]:
    """A split for every family: pinned families keep their split; of the others, about test_share
    of each polarity go to test and val_share to val.

    Family ids are shared across languages, so a held-out family is held out in English and Arabic
    at once. Families in keep_in_train always go to train.
    """
    keep = set(keep_in_train)
    pinned = dict(pinned or {})
    result: dict[str, str] = {}
    for pol in sorted(set(polarity.values())):
        families = sorted(f for f, p in polarity.items() if p == pol and f not in pinned)
        n_test = round(len(families) * test_share)
        n_val = round(len(families) * val_share)
        eligible = [f for f in families if f not in keep]
        random.Random(f"{seed}:families:{pol}").shuffle(eligible)
        test, val = set(eligible[:n_test]), set(eligible[n_test : n_test + n_val])
        for family in families:
            result[family] = "test" if family in test else "val" if family in val else "train"
    for family in polarity:
        if family in pinned:
            result[family] = "train" if family in keep else pinned[family]
    return result


def is_mt_holdout(row: Mapping[str, Any], seed: str = SEED) -> bool:
    rule = MT_TEST_HOLDOUT.get(row["source"])
    return bool(rule) and row["label"] == rule[0] and unit_interval(seed, "mt-holdout", row["id"]) < rule[1]


def split_messages(
    rows: Sequence[dict[str, Any]],
    handwritten: Iterable[str],
    seed: str = SEED,
    train_only: Iterable[str] = TRAIN_ONLY_SOURCES,
    test_only: Iterable[str] = TEST_ONLY_SOURCES,
    keep_in_train: Iterable[str] = KEEP_IN_TRAIN_FAMILIES,
    pinned: Mapping[str, str] | None = None,
    cluster_of: Mapping[str, str] | None = None,
    drops: defaultdict[str, Counter[str]] | None = None,
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, str]]:
    """Split deduplicated rows. Returns the splits and the split of every hand-written family.

    Hand-written synthetic rows are split by family. Public rows are split by near-duplicate
    cluster (cluster_of maps a row id to its cluster key; by default every row is its own
    cluster): a cluster with a train-only row goes wholly to train, a cluster with a hand-written row
    follows that row's family, a cluster with a test-only row goes to test, and every other cluster
    is assigned 80/10/10 inside its (source, label) stratum by a seeded hash of the cluster key. A
    test-only row (or a machine-translation holdout row) whose cluster ends up outside test is
    dropped. Every split is shuffled by a seeded hash so files never come out grouped by source.
    """
    drops = drops if drops is not None else defaultdict(Counter)
    hand, train_set, test_set = set(handwritten), set(train_only), set(test_only)
    hand_rows = [r for r in rows if r["source"] in hand]
    family_split = choose_heldout_families(
        family_polarity(hand_rows),
        seed,
        keep_in_train,
        pinned=PINNED_FAMILY_SPLITS if pinned is None else pinned,
    )
    cluster_of = cluster_of or {}
    clusters: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        clusters[cluster_of.get(row["id"], row["_key"])].append(row)
    out: dict[str, list[dict[str, Any]]] = {name: [] for name in SPLITS}
    free: defaultdict[tuple[str, int], list[tuple[str, list[dict[str, Any]]]]] = defaultdict(list)
    for key, members in clusters.items():
        holdout = [r for r in members if r["source"] in test_set or is_mt_holdout(r, seed)]
        forced = {family_split[r["family"]] for r in members if r["source"] in hand}
        if any(r["source"] in train_set and not is_mt_holdout(r, seed) for r in members):
            forced.add("train")
        if "train" in forced:
            target = "train"
        elif forced:
            target = "test" if "test" in forced else "val"
        elif holdout:
            target = "test"
        else:
            counts = Counter((r["source"], r["label"]) for r in members)
            stratum = min(counts, key=lambda s: (-counts[s], s))
            free[stratum].append((key, members))
            continue
        for row in members:
            if row["source"] in hand:
                out[family_split[row["family"]]].append(row)
            elif (row["source"] in test_set or is_mt_holdout(row, seed)) and target != "test":
                drops[row["source"]]["near_duplicate_of_other_split"] += 1
            else:
                out[target].append(row)
    for _stratum, items in sorted(free.items()):
        items.sort(key=lambda kv: stable_hash(seed, "split", kv[0]))
        total = sum(len(m) for _, m in items)
        n_test, n_val = round(total * PUBLIC_TEST_SHARE), round(total * PUBLIC_VAL_SHARE)
        filled = Counter()
        for _key, members in items:
            name = "test" if filled["test"] < n_test else "val" if filled["val"] < n_val else "train"
            filled[name] += len(members)
            out[name].extend(members)
    for name in SPLITS:
        out[name].sort(key=lambda r: stable_hash(seed, "order", r["id"]))
    return out, family_split


MAX_NEAR_DUP_LEAK_SHARE = 0.01
# No benchmark row may have a near-duplicate in train.
LEAK_FREE_SOURCES = frozenset({"scamguardbench"})


def message_split_problems(
    splits: Mapping[str, Sequence[Mapping[str, Any]]],
    demo_rows: Sequence[Mapping[str, Any]],
    handwritten: Iterable[str],
    leaks: Mapping[str, Any] | None = None,
    token_report: Mapping[str, Any] | None = None,
) -> list[str]:
    """Broken invariants: a key or id in two splits, a demo text in a split, a split family, and
    (when the reports are given) near-duplicate leaks into val or test above 1 percent, any
    benchmark row with a train near-duplicate, or a single-source single-label placeholder token."""
    problems: list[str] = []
    if leaks is not None:
        for name, entry in leaks.get("by_split", {}).items():
            if entry["share"] >= MAX_NEAR_DUP_LEAK_SHARE:
                problems.append(
                    f"{entry['with_train_neighbour']} {name} rows ({entry['share']:.2%}) "
                    "have a train near-duplicate"
                )
        for name, per_source in leaks.get("by_source", {}).items():
            for source in sorted(LEAK_FREE_SOURCES & set(per_source)):
                problems.append(f"{per_source[source]} {source} rows in {name} have a train near-duplicate")
    if token_report is not None:
        for entry in token_report.get("violations", []):
            problems.append(
                f"placeholder token {entry['token']!r} is single-source and single-label in train"
            )
    owner: dict[str, str] = {}
    ids: set[str] = set()
    for name, rows in splits.items():
        for row in rows:
            key = dedupe_key(row["text"])
            if owner.setdefault(key, name) != name:
                problems.append(f"text key in {owner[key]} and {name}: {row['id']}")
            if row["id"] in ids:
                problems.append(f"duplicate id {row['id']}")
            ids.add(row["id"])
    for demo in demo_rows:
        key = dedupe_key(demo["text"])
        if key in owner:
            problems.append(f"demo text {demo['id']} is in {owner[key]}")
    hand = set(handwritten)
    family_splits: defaultdict[str, set[str]] = defaultdict(set)
    for name, rows in splits.items():
        for row in rows:
            if row["source"] in hand:
                family_splits[row["family"]].add(name)
    for family, names in sorted(family_splits.items()):
        if len(names) > 1:
            problems.append(f"family {family} is in {sorted(names)}")
    return problems[:50]


def message_split_stats(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    def tally(key: str) -> dict[str, dict[str, int]]:
        out: dict[str, dict[str, int]] = {}
        for row in rows:
            value = str(row[key]).lower() if isinstance(row[key], bool) else str(row[key])
            entry = out.setdefault(value, {"rows": 0, "positives": 0, "synthetic": 0})
            entry["rows"] += 1
            entry["positives"] += int(row["label"])
            entry["synthetic"] += int(bool(row["synthetic"]))
        return dict(sorted(out.items(), key=lambda kv: (-kv[1]["rows"], kv[0])))

    positives = sum(int(r["label"]) for r in rows)
    return {
        "rows": len(rows),
        "positives": positives,
        "negatives": len(rows) - positives,
        "synthetic": sum(int(bool(r["synthetic"])) for r in rows),
        "by_lang": tally("lang"),
        "by_synthetic": tally("synthetic"),
        "by_label_kind": tally("label_kind"),
        "by_channel": tally("channel"),
        "by_source": tally("source"),
    }


# Message build ----------------------------------------------------------------------------------

# Where the text of a row came from. Machine translations are public data written by a human in
# another language, so they are not marked synthetic, but they are not natural Arabic either.
MACHINE_TRANSLATED_SOURCES = frozenset(
    {
        "salloum_bilingual_phish_email",
        "ar_phish_legit_emails_1250",
        "alzahrani_ar_phish_emails",
        "uci_sms_mt_adeenilyas",
        "uci_sms_mt_m2m100",
        "opentextshield_sms_mt",
    }
)
ORIGINS = ("natural", "machine_translated", "llm_synthetic", "handwritten_synthetic")


def origin_of(row: Mapping[str, Any], handwritten: Iterable[str] = HANDWRITTEN_SOURCES) -> str:
    """natural, machine_translated, llm_synthetic (LLM-written or templated public sets), or
    handwritten_synthetic (the Burhan sets)."""
    if row["source"] in set(handwritten):
        return "handwritten_synthetic"
    if row["synthetic"]:
        return "llm_synthetic"
    if row["source"] in MACHINE_TRANSLATED_SOURCES:
        return "machine_translated"
    return "natural"


# Tokens that look like placeholders or markup: bracket and angle tags, masked digits, entities,
# separator runs. A frequent one that is single-source and single-label is a source fingerprint.
_PLACEHOLDER_TOKEN = re.compile(
    r"^(?:<[^>]{1,24}>|\[[^\]]{1,24}\]|\{[^}]{1,24}\}|x{3,}|&\w+;|_{3,}\w*|={3,}|-{4,}|\*{3,}|#{2,}\w*)$",
    re.IGNORECASE,
)
TOKEN_MIN_COUNT = 300
TOKEN_MAX_LABEL_SHARE = 0.98
TOKEN_MAX_SOURCE_SHARE = 0.9


def token_purity_report(rows: Sequence[Mapping[str, Any]], top: int = 25) -> dict[str, Any]:
    """Tokens with at least 300 train rows whose majority label share is above 0.98 while more than
    90 percent of their rows come from one source. Placeholder-like tokens are violations (the build
    fails); other tokens are reported as topical source confounds."""
    labels: defaultdict[str, list[int]] = defaultdict(lambda: [0, 0])
    sources: defaultdict[str, Counter[str]] = defaultdict(Counter)
    for row in rows:
        for token in {w.lower().strip(".,:;!?()\"'") for w in row["text"].split()}:
            if token:
                labels[token][int(row["label"])] += 1
                sources[token][row["source"]] += 1
    flagged = []
    for token, (neg, pos) in labels.items():
        total = neg + pos
        if total < TOKEN_MIN_COUNT:
            continue
        source, count = sources[token].most_common(1)[0]
        if max(neg, pos) / total > TOKEN_MAX_LABEL_SHARE and count / total > TOKEN_MAX_SOURCE_SHARE:
            flagged.append(
                {
                    "token": token,
                    "rows": total,
                    "label1_share": round(pos / total, 4),
                    "source": source,
                    "source_share": round(count / total, 4),
                }
            )
    flagged.sort(key=lambda e: (-e["rows"], e["token"]))
    violations = [e for e in flagged if _PLACEHOLDER_TOKEN.match(e["token"])]
    topical = [e for e in flagged if not _PLACEHOLDER_TOKEN.match(e["token"])]
    return {
        "rule": (
            f"token in at least {TOKEN_MIN_COUNT} train rows, majority label share above "
            f"{TOKEN_MAX_LABEL_SHARE}, "
            f"more than {int(TOKEN_MAX_SOURCE_SHARE * 100)} percent of its rows from one source"
        ),
        "violations": violations,
        "topical_count": len(topical),
        "topical_top": topical[:top],
    }


_LINK_OR_TOKEN = re.compile(r"https?://|www\.|" + common.ARABIC_URL_TOKEN, re.IGNORECASE)
_LATIN_LETTER = re.compile(r"[A-Za-z]")


def message_slices(build: MessageBuild) -> dict[str, Any]:
    """Data-only tracked slices: origin by language and label, the Arabic link label rate, Latin
    letters in Arabic, the off-target share of Arabic positives, and hand-written balance."""
    out: dict[str, Any] = {}
    origin: dict[str, Any] = {}
    for name in SPLITS:
        table: defaultdict[str, dict[str, list[int]]] = defaultdict(lambda: {o: [0, 0] for o in ORIGINS})
        for row in build.splits[name]:
            table[f"{row['lang']}:{row['channel'] if row['channel'] == 'sms' else 'other'}"][
                origin_of(row, build.handwritten)
            ][int(row["label"])] += 1
            table[row["lang"]][origin_of(row, build.handwritten)][int(row["label"])] += 1
        origin[name] = {
            key: {
                o: {"rows": n0 + n1, "label1_rate": round(n1 / (n0 + n1), 4) if n0 + n1 else None}
                for o, (n0, n1) in per.items()
                if n0 + n1
            }
            for key, per in sorted(table.items())
        }
    out["origin"] = origin
    natural: dict[str, Any] = {}
    for lang in ("en", "ar", "mixed"):
        rows = [r for n in SPLITS for r in build.splits[n] if r["lang"] == lang]
        sms = [r for r in rows if r["channel"] == "sms"]
        natural[lang] = {
            "rows": len(rows),
            "natural_share": round(
                sum(origin_of(r, build.handwritten) == "natural" for r in rows) / len(rows), 4
            )
            if rows
            else None,
            "sms_rows": len(sms),
            "sms_natural_share": round(
                sum(origin_of(r, build.handwritten) == "natural" for r in sms) / len(sms), 4
            )
            if sms
            else None,
        }
    out["natural_share_by_lang"] = natural
    ar_train = [r for r in build.splits["train"] if r["lang"] == "ar"]

    def rate(rows: Sequence[Mapping[str, Any]], test: Callable[[Mapping[str, Any]], bool]) -> dict[str, Any]:
        hit = [r for r in rows if test(r)]
        miss = [r for r in rows if not test(r)]
        return {
            "rows_with": len(hit),
            "label1_rate_with": round(sum(r["label"] for r in hit) / len(hit), 4) if hit else None,
            "rows_without": len(miss),
            "label1_rate_without": round(sum(r["label"] for r in miss) / len(miss), 4) if miss else None,
        }

    out["arabic_train_link_label_rate"] = rate(ar_train, lambda r: bool(_LINK_OR_TOKEN.search(r["text"])))
    out["arabic_train_latin_label_rate"] = rate(ar_train, lambda r: bool(_LATIN_LETTER.search(r["text"])))
    tweet_spam = {"alharthi_ar_lowquality_tweets", "kaddoura_ar_spam_tweets", "alzobudi_ar_spam_ham_tweets"}
    ar_pos = [r for r in ar_train if r["label"] == 1]
    off = [r for r in ar_pos if r["source"] in tweet_spam]
    out["arabic_train_off_target_positive_share"] = {
        "sources": sorted(tweet_spam),
        "rows": len(off),
        "of_positives": len(ar_pos),
        "share": round(len(off) / len(ar_pos), 4) if ar_pos else None,
        "coupon_rows": sum(1 for r in off if ARABIC_COUPON_SPAM.search(r["text"])),
    }
    hand: dict[str, Any] = {}
    for name in SPLITS:
        counts = Counter(
            (r["lang"], r["label"]) for r in build.splits[name] if r["source"] in set(build.handwritten)
        )
        hand[name] = {f"{lang}:label{label}": n for (lang, label), n in sorted(counts.items())}
    out["handwritten_rows_by_split"] = hand
    return out


@dataclass
class MessageBuild:
    splits: dict[str, list[dict[str, Any]]]
    demo_rows: list[dict[str, Any]]
    family_split: dict[str, str]
    handwritten: list[str]
    drops: defaultdict[str, Counter[str]]
    notes: defaultdict[str, Counter[str]]
    input_rows: Counter[str]
    inputs: list[dict[str, Any]] = field(default_factory=list)
    cluster_stats: dict[str, Any] = field(default_factory=dict)
    leaks: dict[str, Any] | None = None
    token_report: dict[str, Any] | None = None
    audit: dict[str, Any] | None = None


def read_message_inputs(
    paths: Sequence[Path],
) -> tuple[dict[str, list[dict[str, Any]]], list[dict[str, Any]]]:
    by_source: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    inputs = []
    for path in paths:
        rows = common.read_jsonl(path)
        inputs.append(
            {"path": common.display_path(path), "rows": len(rows), "sha256": common.file_sha256(path)}
        )
        for row in rows:
            by_source[str(row.get("source") or path.stem)].append(row)
    return dict(by_source), inputs


def build_messages(
    synthetic_paths: Sequence[Path],
    public_paths: Sequence[Path],
    seed: str = SEED,
    caps: Mapping[str, int] = SOURCE_CAPS,
    demo_domains: Iterable[str] = DEMO_LOOKALIKE_DOMAINS,
    pattern_caps: Sequence[PatternCap] = PATTERN_CAPS,
    cluster: bool = True,
) -> MessageBuild:
    synthetic, synthetic_inputs = read_message_inputs(synthetic_paths)
    public, public_inputs = read_message_inputs(public_paths)
    overlap = set(synthetic) & set(public)
    if overlap:
        raise ValueError(f"Sources appear in both synthetic and public files: {sorted(overlap)}")
    by_source = {**synthetic, **public}
    handwritten = sorted(synthetic)
    drops: defaultdict[str, Counter[str]] = defaultdict(Counter)
    notes: defaultdict[str, Counter[str]] = defaultdict(Counter)
    input_rows: Counter[str] = Counter({source: len(rows) for source, rows in by_source.items()})

    candidates: list[dict[str, Any]] = []
    for source in message_source_order(by_source, handwritten):
        for raw in by_source[source]:
            record, reason = normalize_message_record(raw)
            if record is None:
                drops[source][reason or "invalid_record"] += 1
                continue
            if record.pop("_status") == "truncated":
                notes[source]["truncated_to_2000_chars"] += 1
            if record.pop("_kind_fixed"):
                notes[source][f"label_kind_set_to_{record['label_kind']}"] += 1
            if record.pop("_lang_detected"):
                notes[source]["lang_detected"] += 1
            if record.pop("_relabelled"):
                notes[source]["relabelled_0_legitimate_religious_post"] += 1
            if record.pop("_canonical"):
                notes[source]["canonical_arabic_spelling"] += 1
            if record["text"] != record["_raw"] and record["lang"] == "en":
                notes[source]["canonical_spelling_on_en_row"] += 1
            original = str(raw.get("text", ""))
            if strip_source_artefacts(original.translate(_DASHES)) != original.translate(_DASHES):
                notes[source]["source_artefacts_rewritten"] += 1
            candidates.append(record)

    candidates = apply_label_filters(candidates, drops, notes)
    demo_rows = demo_check_rows()
    flagged = find_demo_matches(candidates, demo_rows, demo_domains)
    for index, reason in flagged.items():
        drops[candidates[index]["source"]][reason] += 1
    candidates = [row for i, row in enumerate(candidates) if i not in flagged]

    kept = dedupe_messages(candidates, drops)
    kept = apply_source_caps(kept, caps, seed, drops)
    kept = apply_pattern_caps(kept, pattern_caps, seed, drops)
    for row in kept:
        row.pop("_raw", None)
    ids = Counter(row["id"] for row in kept)
    duplicated = [i for i, n in ids.items() if n > 1]
    if duplicated:
        raise ValueError(f"Duplicate message ids across sources, for example {duplicated[:3]}")
    clusters = near_duplicate_clusters(kept, seed) if cluster else None
    splits, family_split = split_messages(
        kept, handwritten, seed, cluster_of=clusters.key_of if clusters else None, drops=drops
    )
    return MessageBuild(
        splits=splits,
        demo_rows=demo_rows,
        family_split=family_split,
        handwritten=handwritten,
        drops=drops,
        notes=notes,
        input_rows=input_rows,
        inputs=synthetic_inputs + public_inputs,
        cluster_stats=clusters.stats if clusters else {},
    )


def message_split_policy(source: str, handwritten: Iterable[str]) -> str:
    if source in set(handwritten):
        return "by family (held-out families go entirely to val or test)"
    if source in TRAIN_ONLY_SOURCES:
        extra = " (a tenth of the legitimate rows is held out for test)" if source in MT_TEST_HOLDOUT else ""
        return "train only (UCI-derived: translations or paraphrases of UCI SMS)" + extra
    if source in TEST_ONLY_SOURCES:
        return "test only (evaluation benchmark or sanity set; rows with a train near-duplicate dropped)"
    return "80/10/10 by near-duplicate cluster, stratified by source and label"


# URLs -------------------------------------------------------------------------------------------


@dataclass(slots=True)
class UrlRow:
    url: str
    label: int
    source: str
    synthetic: bool
    group: str
    kind: str
    target_brand: str | None
    popular: bool
    rd: str
    bucket: str
    rank: int
    cell: str = ""
    uae_ae: bool = False
    uae_place: bool = False
    has_subdomain: bool = False
    uae_benign: bool = False
    split_key: str = ""
    chosen: bool = False

    def record(self) -> dict[str, Any]:
        return {
            "url": self.url,
            "label": self.label,
            "source": self.source,
            "synthetic": self.synthetic,
            "group": self.group,
            "kind": self.kind,
            "target_brand": self.target_brand,
        }


def url_key(url: str) -> str:
    """Exact-URL identity: lowercased, scheme and a leading www. removed, trailing slashes removed."""
    key = _SCHEME_RE.sub("", url.strip().lower())
    if key.startswith("www."):
        key = key[4:]
    return key.rstrip("/")


def _split_rest(url: str) -> tuple[bool, str, str]:
    match = _SCHEME_RE.match(url)
    rest = url[match.end() :] if match else url
    cuts = [i for i in (rest.find("/"), rest.find("?"), rest.find("#")) if i >= 0]
    cut = min(cuts) if cuts else len(rest)
    return bool(match), rest[:cut], rest[cut:]


def url_host(url: str) -> str:
    _, authority, _ = _split_rest(url.strip())
    host = authority.rsplit("@", 1)[-1]
    if host.startswith("["):
        host = host[1:].split("]", 1)[0]
    else:
        host = host.split(":", 1)[0]
    return host.lower().rstrip(".")


def url_format(url: str) -> str:
    """domain (bare host), path_noscheme, scheme_nopath, or scheme_path (reported, not balanced)."""
    has_scheme, _, tail = _split_rest(url.strip())
    has_path = tail not in ("", "/")
    if has_scheme:
        return "scheme_path" if has_path else "scheme_nopath"
    return "path_noscheme" if has_path else "domain"


def url_bucket(url: str) -> str:
    """path when the URL has a path, query, or fragment beyond a lone slash; nopath otherwise."""
    _, _, tail = _split_rest(url.strip())
    return "nopath" if tail in ("", "/") else "path"


def url_scheme(url: str) -> str:
    match = _SCHEME_RE.match(url)
    return match.group(0)[:-3].lower() if match else "none"


def url_surface(url: str) -> tuple[str, str, bool, bool]:
    """(path bucket, scheme, leading www., trailing slash on an empty path) of a URL string."""
    _, authority, tail = _split_rest(url.strip())
    host = authority.rsplit("@", 1)[-1].lower()
    return url_bucket(url), url_scheme(url), host.startswith("www."), tail == "/"


def url_cell(url: str) -> str:
    bucket, scheme, www, slash = url_surface(url)
    return f"{bucket}|{scheme}|{'www' if www else '-'}|{'slash' if slash else '-'}"


def canonical_url(url: str) -> str:
    """The URL without its surface form: no scheme, no leading www. (when a domain remains), no
    trailing slash on an empty path, and a lowercased host. The sources wrote URLs with different
    surfaces (one added https://www. to every benign host), which would otherwise predict the label."""
    _, authority, tail = _split_rest(url.strip())
    userinfo, sep, hostport = authority.rpartition("@")
    hostport = hostport.lower()
    if hostport.startswith("www.") and "." in hostport[4:].split(":", 1)[0]:
        hostport = hostport[4:]
    if tail == "/":
        tail = ""
    return f"{userinfo}{sep}{hostport}{tail}"


def surface_url(canonical: str, has_subdomain: bool, is_ip: bool, seed: str = SEED) -> str:
    """Put a surface back on a canonical URL, chosen by a seeded hash of the URL and never by its
    label: no scheme, https, or http; www. on some hosts without a subdomain; a trailing slash on
    some empty paths."""
    key = url_key(canonical)
    u = unit_interval(seed, "surface-scheme", key)
    scheme = ""
    edge = 0.0
    for name, share in URL_SCHEME_SHARES:
        edge += share
        if u < edge:
            scheme = "" if name == "none" else f"{name}://"
            break
    _, authority, tail = _split_rest(canonical)
    if not has_subdomain and not is_ip and unit_interval(seed, "surface-www", key) < URL_WWW_SHARE:
        userinfo, sep, hostport = authority.rpartition("@")
        authority = f"{userinfo}{sep}www.{hostport}"
    if not tail and unit_interval(seed, "surface-slash", key) < URL_SLASH_SHARE:
        tail = "/"
    return f"{scheme}{authority}{tail}"


def _safe_url(url: str) -> str:
    return url.replace("\u2014", "%E2%80%94").replace("\u2013", "%E2%80%93")


_IPV4 = re.compile(r"^\d{1,3}(?:\.\d{1,3}){3}$")


def make_url_row(raw: Mapping[str, Any], seed: str = SEED) -> UrlRow | None:
    """A UrlRow from a sourcing record, or None when the record is unusable."""
    url, label, source, group = raw.get("url"), raw.get("label"), raw.get("source"), raw.get("group")
    if not isinstance(url, str) or label not in (0, 1) or not isinstance(source, str):
        return None
    url = _safe_url(url.strip())
    if not url or any(ch.isspace() for ch in url):
        return None
    canonical = canonical_url(url)
    host = url_host(canonical)
    if not host:
        return None
    synthetic = bool(raw.get("synthetic"))
    if not isinstance(group, str) or not group:
        group = registrable(host) or host
    # Public groups are already the registrable domain; synthetic look-alikes carry the imitated
    # official domain as their group, so their own registrable domain is computed here.
    rd = (registrable(host) or host) if source in FORCED_URL_SOURCES else group.lower()
    is_ip = bool(_IPV4.match(host)) or ":" in host
    has_subdomain = host != rd
    surfaced = surface_url(canonical, has_subdomain, is_ip, seed)
    brand = raw.get("target_brand")
    brand = brand.translate(_DASHES) if isinstance(brand, str) and brand else None
    # kind is recomputed from the string: domain is a bare host (no scheme, no slash, no path).
    has_scheme, _, tail = _split_rest(surfaced)
    kind = "domain" if not has_scheme and not tail else "url"
    uae_ae = host == "ae" or host.endswith(".ae")
    uae_place = bool(UAE_PLACE_TOKEN.search(host))
    return UrlRow(
        url=surfaced,
        label=int(label),
        source=sys.intern(source),
        synthetic=synthetic,
        group=sys.intern(group.lower()),
        kind=sys.intern(kind),
        target_brand=sys.intern(brand) if brand else None,
        popular=bool(raw.get("on_popular_domain")),
        rd=sys.intern(rd.lower()),
        bucket=sys.intern(url_bucket(surfaced)),
        rank=stable_hash(seed, "url", url_key(canonical)),
        cell=sys.intern(url_cell(surfaced)),
        uae_ae=uae_ae,
        uae_place=uae_place,
        has_subdomain=has_subdomain,
        uae_benign=int(label) == 0 and source not in FORCED_URL_SOURCES and (uae_ae or uae_place),
    )


def url_input_files(directory: Path = INTERIM_URL_DIR) -> list[Path]:
    files = {p.name: p for p in directory.glob("*.jsonl") if p.name not in URL_SKIP_FILES}
    ordered = [files.pop(name) for name in URL_FILE_ORDER if name in files]
    for name in sorted(files):
        logger.warning("URL file %s is not in URL_FILE_ORDER; it goes last.", name)
        ordered.append(files[name])
    return ordered


def load_url_rows(
    paths: Sequence[Path],
    seed: str = SEED,
    drops: defaultdict[str, Counter[str]] | None = None,
    changes: defaultdict[str, Counter[str]] | None = None,
) -> tuple[list[UrlRow], list[dict[str, Any]]]:
    """Read every URL file in priority order, dropping exact duplicates and flagged conflicts."""
    drops = drops if drops is not None else defaultdict(Counter)
    changes = changes if changes is not None else defaultdict(Counter)
    seen: set[int] = set()
    rows: list[UrlRow] = []
    inputs = []
    for path in paths:
        count = 0
        with path.open(encoding="utf-8") as handle:
            for line in handle:
                if not line.strip():
                    continue
                count += 1
                raw = json.loads(line)
                source = str(raw.get("source") or path.stem)
                if raw.get("label_conflict"):
                    drops[source]["cross_source_label_conflict"] += 1
                    continue
                row = make_url_row(raw, seed)
                if row is None:
                    drops[source]["invalid_record"] += 1
                    continue
                if raw.get("kind") != row.kind:
                    changes[source][f"kind_set_to_{row.kind}"] += 1
                key_hash = stable_hash("dedupe", url_key(row.url))
                if key_hash in seen:
                    drops[source]["duplicate_url"] += 1
                    continue
                seen.add(key_hash)
                rows.append(row)
        inputs.append({"path": common.display_path(path), "rows": count, "sha256": common.file_sha256(path)})
        logger.info("Read %s: %d rows", path.name, count)
    return rows, inputs


def official_entities(
    catalog_entries: Sequence[Mapping[str, Any]], official_domains: Iterable[str]
) -> dict[str, str]:
    """Map every official domain to an entity key; domains sharing a brand or entity name join."""
    parent: dict[str, str] = {}

    def find(x: str) -> str:
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: str, b: str) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)

    domains: set[str] = {d.lower() for d in official_domains}
    for entry in catalog_entries:
        domain = str(entry.get("domain", "")).lower()
        if not domain:
            continue
        domains.add(domain)
        for label in ("target_brand", "entity_name"):
            if entry.get(label):
                union(f"d:{domain}", f"{label}:{str(entry[label]).strip().lower()}")
    result = {}
    for domain in sorted(domains):
        root = find(f"d:{domain}")
        members = sorted(k[2:] for k in list(parent) if k.startswith("d:") and find(k) == root)
        result[domain] = "entity:" + (members[0] if members else domain)
    return result


def assign_split_keys(rows: Sequence[UrlRow], entity_of: Mapping[str, str]) -> dict[str, str]:
    """Give every row the key its split is chosen by; returns entity_of with merged entity keys.

    Official rows and the look-alikes of an official entity share the entity key; any public row on
    the registrable domain of a look-alike joins that entity too, so no registrable domain can end
    up in two splits. Two entities whose look-alikes share a registrable domain are merged. Every
    other row is keyed by its registrable domain.
    """
    parent: dict[str, str] = {}

    def find(x: str) -> str:
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    rd_entity: dict[str, str] = {}
    for row in rows:
        if row.group in entity_of:
            entity = find(entity_of[row.group])
            previous = rd_entity.setdefault(row.rd, entity)
            if find(previous) != entity:
                a, b = sorted((find(previous), entity))
                parent[b] = a
    for row in rows:
        if row.group in entity_of:
            row.split_key = find(entity_of[row.group])
        elif row.rd in rd_entity:
            row.split_key = find(rd_entity[row.rd])
        else:
            row.split_key = "group:" + row.group
    return {domain: find(entity) for domain, entity in entity_of.items()}


def entity_splits(
    entity_keys: Iterable[str],
    pilot_keys: Iterable[str],
    sampling: UrlSampling = DEFAULT_SAMPLING,
    seed: str = SEED,
) -> dict[str, str]:
    """Hold out about 20 percent of official entities for test and 10 percent for val."""
    keys = sorted(set(entity_keys))
    pilot = set(pilot_keys)
    n_test = round(len(keys) * sampling.entity_test_share)
    n_val = round(len(keys) * sampling.entity_val_share)
    eligible = [k for k in keys if k not in pilot]
    random.Random(f"{seed}:entities").shuffle(eligible)
    test, val = set(eligible[:n_test]), set(eligible[n_test : n_test + n_val])
    return {k: ("test" if k in test else "val" if k in val else "train") for k in keys}


def group_split(key: str, sampling: UrlSampling = DEFAULT_SAMPLING, seed: str = SEED) -> str:
    u = unit_interval(seed, "group-split", key)
    if u < sampling.group_test_share:
        return "test"
    if u < sampling.group_test_share + sampling.group_val_share:
        return "val"
    return "train"


def water_fill(available: Mapping[str, int], need: int) -> dict[str, int]:
    """Share need rows across sources as evenly as their sizes allow (deterministic)."""
    alloc = {key: 0 for key in available}
    remaining = need
    open_keys = sorted(k for k, v in available.items() if v > 0)
    while remaining > 0 and open_keys:
        share = max(1, remaining // len(open_keys))
        still_open = []
        for key in open_keys:
            if remaining <= 0:
                break
            give = min(share, available[key] - alloc[key], remaining)
            alloc[key] += give
            remaining -= give
            if alloc[key] < available[key]:
                still_open.append(key)
        open_keys = still_open
    return alloc


def _spread_by_group(rows: Sequence[UrlRow]) -> list[UrlRow]:
    """Order rows so every group is visited before any group repeats (round robin by rank)."""
    position: Counter[str] = Counter()
    keyed = []
    for row in sorted(rows, key=lambda r: r.rank):
        keyed.append((position[row.group], row.rank, row))
        position[row.group] += 1
    return [row for _, _, row in sorted(keyed, key=lambda t: (t[0], t[1]))]


def _cap_per_group(rows: Sequence[UrlRow], cap: int) -> list[UrlRow]:
    kept, count = [], Counter()
    for row in sorted(rows, key=lambda r: (r.group, r.rank)):
        if count[row.group] < cap:
            kept.append(row)
            count[row.group] += 1
    return kept


def proportional_fill(
    target: int, weights: Mapping[str, float], capacity: Mapping[str, int]
) -> dict[str, int]:
    """Share target across keys in proportion to their weights, never above a key's capacity
    (what a full key cannot take is shared among the others). Deterministic."""
    alloc = {key: 0 for key in weights}
    remaining = target
    open_keys = sorted(k for k in weights if weights[k] > 0 and capacity.get(k, 0) > 0)
    while remaining > 0 and open_keys:
        total = sum(weights[k] for k in open_keys)
        gave = 0
        for key in open_keys:
            share = int(remaining * weights[key] / total)
            give = min(share, capacity[key] - alloc[key])
            alloc[key] += give
            gave += give
        remaining -= gave
        if gave == 0:
            # Rounding left a few rows: give them one at a time, heaviest key first.
            for key in sorted(open_keys, key=lambda k: (-weights[k], k)):
                if remaining <= 0:
                    break
                if alloc[key] < capacity[key]:
                    alloc[key] += 1
                    remaining -= 1
        open_keys = [k for k in open_keys if alloc[k] < capacity[k]]
    return alloc


@dataclass
class UrlSelection:
    splits: dict[str, list[UrlRow]]
    drops: defaultdict[str, Counter[str]]
    cells: dict[str, Any]
    pool_sizes: dict[str, Any]
    slice_caps: dict[str, Any] = field(default_factory=dict)


def _in_slice(row: UrlRow, name: str) -> bool:
    return row.uae_ae if name == "ae_suffix" else row.uae_place


def cap_uae_slices(
    chosen: list[UrlRow],
    spare: Mapping[str, list[UrlRow]],
    max_rate: float,
) -> dict[str, Any]:
    """Swap synthetic look-alikes out of the .ae and UAE-place-token slices until their label-1
    rate is at most max_rate; each one removed is replaced by an unused public phishing row of the
    same surface cell outside both slices, so the cells stay balanced."""
    report: dict[str, Any] = {}
    removed_ids: set[int] = set()
    for name in ("ae_suffix", "place_token"):
        members = [r for r in chosen if id(r) not in removed_ids and _in_slice(r, name)]
        benign = sum(1 for r in members if r.label == 0)
        phishing = sum(1 for r in members if r.label == 1)
        allowed = int(benign * max_rate / (1 - max_rate))
        excess = max(0, phishing - allowed)
        lookalikes = _spread_by_group([r for r in members if r.source in LOOKALIKE_URL_SOURCES])
        # Drop from the end of the round robin, so the most repeated entities lose rows first.
        to_remove = lookalikes[::-1][:excess]
        swapped = 0
        for row in to_remove:
            pool = spare.get(row.cell, [])
            while pool and (pool[-1].chosen or pool[-1].uae_ae or pool[-1].uae_place):
                pool.pop()
            if not pool:
                continue
            replacement = pool.pop()
            replacement.chosen = True
            chosen.append(replacement)
            removed_ids.add(id(row))
            row.chosen = False
            swapped += 1
        report[name] = {
            "benign": benign,
            "phishing_before": phishing,
            "lookalikes_swapped_out": swapped,
            "phishing_after": phishing - swapped,
            "label1_rate_after": round((phishing - swapped) / max(1, benign + phishing - swapped), 4),
        }
    chosen[:] = [r for r in chosen if id(r) not in removed_ids]
    return report


def _cell_capacity(forced: Sequence[UrlRow], public: Sequence[UrlRow], label: int, share: float) -> int:
    """Rows a cell can give one label; look-alikes count only up to share of the cell."""
    if label == 0:
        return len(forced) + len(public)
    look = sum(1 for r in forced if r.source in LOOKALIKE_URL_SOURCES)
    other = len(forced) - look
    return other + len(public) + min(look, int((other + len(public) + look) * share))


def select_urls(
    rows: Sequence[UrlRow],
    split_of: Callable[[UrlRow], str],
    official_domains: Iterable[str],
    demo_domains: Iterable[str],
    sampling: UrlSampling = DEFAULT_SAMPLING,
    drops: defaultdict[str, Counter[str]] | None = None,
) -> UrlSelection:
    """Sample balanced train, val, and test splits plus the test_hard set.

    Labels are balanced inside every surface cell (path or not, scheme, www., trailing slash), so no
    surface form predicts the label. Official rows and benign UAE hosts (.ae or a UAE place name)
    are always kept; synthetic look-alikes fill at most synthetic_max_share of a phishing cell and
    are then capped inside the UAE slices.
    """
    drops = drops if drops is not None else defaultdict(Counter)
    official = {d.lower() for d in official_domains}
    demo = {d.lower() for d in demo_domains} | {registrable(d) for d in demo_domains}
    demo.discard("")
    pools: dict[str, dict[int, list[UrlRow]]] = {s: {0: [], 1: []} for s, _ in sampling.split_shares}
    hard_pool: list[UrlRow] = []
    for row in rows:
        if row.rd in demo or row.group in demo:
            drops[row.source]["demo_lookalike_domain"] += 1
            continue
        if row.label == 1 and row.source not in FORCED_URL_SOURCES and row.group in official:
            drops[row.source]["phishing_label_on_official_domain"] += 1
            continue
        if row.label == 1 and row.popular and row.source not in FORCED_URL_SOURCES:
            hard_pool.append(row)
            continue
        pools[split_of(row)][row.label].append(row)

    pool_sizes: dict[str, Any] = {}
    cells: dict[str, Any] = {}
    slice_caps: dict[str, Any] = {}
    out: dict[str, list[UrlRow]] = {}
    for split_name, split_share in sampling.split_shares:
        # forced[label][cell] and public[label][cell]
        forced: dict[int, defaultdict[str, list[UrlRow]]] = {0: defaultdict(list), 1: defaultdict(list)}
        public: dict[int, defaultdict[str, list[UrlRow]]] = {0: defaultdict(list), 1: defaultdict(list)}
        for label in (0, 1):
            pool = pools[split_name][label]
            plain = [r for r in pool if r.source not in FORCED_URL_SOURCES and not r.uae_benign]
            capped = _cap_per_group(plain, sampling.group_cap)
            uae = _cap_per_group([r for r in pool if r.uae_benign], sampling.group_cap)
            pool_sizes[f"{split_name}_label{label}"] = {
                "public_before_group_cap": len(plain),
                "public_after_group_cap": len(capped),
                "uae_benign_forced": len(uae),
                "official_or_lookalike": sum(1 for r in pool if r.source in FORCED_URL_SOURCES),
            }
            for r in capped:
                public[label][r.cell].append(r)
            for r in uae + [r for r in pool if r.source in OFFICIAL_URL_SOURCES]:
                forced[label][r.cell].append(r)
            for r in _spread_by_group([r for r in pool if r.source in LOOKALIKE_URL_SOURCES]):
                forced[label][r.cell].append(r)
        chosen: list[UrlRow] = []
        spare: dict[str, list[UrlRow]] = {}
        per_label = sampling.total * split_share / 2
        for bucket, bucket_share in sampling.bucket_shares:
            target = round(per_label * bucket_share)
            names = sorted(
                {c for label in (0, 1) for c in (*forced[label], *public[label]) if c.startswith(bucket)}
            )
            weights = {c: float(sum(len(forced[lb][c]) + len(public[lb][c]) for lb in (0, 1))) for c in names}

            capacity = {
                c: min(
                    _cell_capacity(forced[0][c], public[0][c], 0, sampling.synthetic_max_share),
                    _cell_capacity(forced[1][c], public[1][c], 1, sampling.synthetic_max_share),
                )
                for c in names
            }
            alloc = proportional_fill(target, weights, capacity)
            for c in names:
                count = alloc.get(c, 0)
                cell: dict[str, Any] = {"per_label": count, "capacity": capacity[c]}
                for label in (0, 1):
                    rows_forced = forced[label][c]
                    if label == 1:
                        look = [r for r in rows_forced if r.source in LOOKALIKE_URL_SOURCES]
                        rest = [r for r in rows_forced if r.source not in LOOKALIKE_URL_SOURCES]
                        rows_forced = rest + look[: int(count * sampling.synthetic_max_share)]
                    kept_forced = rows_forced[:count]
                    if len(rows_forced) > count:
                        cell[f"label{label}_forced_trimmed"] = len(rows_forced) - count
                    need = count - len(kept_forced)
                    by_source: defaultdict[str, list[UrlRow]] = defaultdict(list)
                    for r in public[label][c]:
                        by_source[r.source].append(r)
                    fill = water_fill({s: len(v) for s, v in by_source.items()}, need)
                    picked = list(kept_forced)
                    leftover: list[UrlRow] = []
                    for source in sorted(by_source):
                        ordered = sorted(by_source[source], key=lambda r: r.rank)
                        picked.extend(ordered[: fill[source]])
                        leftover.extend(ordered[fill[source] :])
                    if label == 1:
                        spare[c] = sorted(leftover, key=lambda r: -r.rank)
                    cell[f"label{label}"] = {
                        "forced": len(kept_forced),
                        "chosen": len(picked),
                        "by_source": {s: n for s, n in sorted(fill.items()) if n},
                    }
                    for r in picked:
                        r.chosen = True
                    chosen.extend(picked)
                cells[f"{split_name}:{c}"] = cell
        slice_caps[split_name] = cap_uae_slices(chosen, spare, sampling.uae_slice_max_label_rate)
        out[split_name] = sorted(chosen, key=lambda r: r.rank)

    hard = _cap_per_group(hard_pool, sampling.hard_group_cap)
    hard = sorted(hard, key=lambda r: r.rank)[: sampling.hard_max_rows]
    hard_groups = Counter(r.group for r in hard)
    contrast_pool: defaultdict[str, list[UrlRow]] = defaultdict(list)
    for row in rows:
        if row.label == 0 and not row.chosen and row.group in hard_groups and row.rd not in demo:
            contrast_pool[row.group].append(row)
    contrast = []
    for group in sorted(hard_groups):
        contrast.extend(sorted(contrast_pool[group], key=lambda r: r.rank)[: hard_groups[group]])
    for r in hard + contrast:
        r.chosen = True
    out["test_hard"] = sorted(hard + contrast, key=lambda r: r.rank)
    pool_sizes["test_hard"] = {"phishing_on_popular_domains": len(hard_pool), "chosen": len(hard)}
    return UrlSelection(splits=out, drops=drops, cells=cells, pool_sizes=pool_sizes, slice_caps=slice_caps)


def url_split_problems(splits: Mapping[str, Sequence[UrlRow]]) -> list[str]:
    """Broken invariants: a group, registrable domain, or split key in two of train, val, and test,
    one URL in two files, or a surface cell of a main split whose labels are not balanced."""
    problems: list[str] = []
    main = [name for name in SPLITS if name in splits]
    for attr in ("group", "rd", "split_key"):
        owner: dict[str, str] = {}
        for name in main:
            for row in splits[name]:
                value = getattr(row, attr)
                if owner.setdefault(value, name) != name:
                    problems.append(f"{attr} {value} is in {owner[value]} and {name}")
                    break
    seen: dict[str, str] = {}
    for name, rows in splits.items():
        for row in rows:
            key = url_key(row.url)
            if seen.setdefault(key, name) != name:
                problems.append(f"url {row.url} is in {seen[key]} and {name}")
    for name in main:
        counts = Counter((url_cell(r.url), r.label) for r in splits[name])
        for cell in sorted({c for c, _ in counts}):
            if counts[(cell, 0)] != counts[(cell, 1)]:
                problems.append(
                    f"{name} cell {cell}: {counts[(cell, 0)]} benign, {counts[(cell, 1)]} phishing"
                )
    return problems[:50]


MAX_SURFACE_LOOKUP_ACCURACY = 0.52
MAX_SURFACE_SPREAD_POINTS = 3.0


def surface_lookup_accuracy(train: Sequence[UrlRow], test: Sequence[UrlRow]) -> float | None:
    """Test accuracy of a lookup table from (path, scheme, www., trailing slash) to the train
    majority label; 0.5 means the surface carries no label information."""
    if not train or not test:
        return None
    table: defaultdict[str, Counter[int]] = defaultdict(Counter)
    for row in train:
        table[url_cell(row.url)][row.label] += 1
    correct = 0
    for row in test:
        votes = table.get(url_cell(row.url))
        guess = (1 if votes[1] > votes[0] else 0) if votes else 1
        correct += int(guess == row.label)
    return round(correct / len(test), 4)


def url_split_stats(rows: Sequence[UrlRow]) -> dict[str, Any]:
    def table(values: Iterable[tuple[str, int]]) -> dict[str, dict[str, Any]]:
        counts: defaultdict[str, Counter[int]] = defaultdict(Counter)
        for value, label in values:
            counts[value][label] += 1
        result = {}
        for value, c in sorted(counts.items(), key=lambda kv: (-sum(kv[1].values()), kv[0])):
            total = c[0] + c[1]
            result[value] = {"rows": total, "positives": c[1], "label_rate": round(c[1] / total, 4)}
        return result

    positives = sum(r.label for r in rows)
    subdomain = Counter(r.label for r in rows if r.has_subdomain)
    per_label = Counter(r.label for r in rows)
    uae_benign = [
        r for r in rows if r.label == 0 and r.source not in OFFICIAL_URL_SOURCES and (r.uae_ae or r.uae_place)
    ]
    return {
        "rows": len(rows),
        "positives": positives,
        "negatives": len(rows) - positives,
        "synthetic": sum(r.synthetic for r in rows),
        "groups": len({r.group for r in rows}),
        "by_kind": table((r.kind, r.label) for r in rows),
        "by_format": table((url_format(r.url), r.label) for r in rows),
        "by_cell": table((url_cell(r.url), r.label) for r in rows),
        "by_scheme": table((url_scheme(r.url), r.label) for r in rows),
        "by_synthetic": table((str(r.synthetic).lower(), r.label) for r in rows),
        "by_source": table((r.source, r.label) for r in rows),
        "uae_slices": {
            "ae_suffix": table(("ae_suffix", r.label) for r in rows if r.uae_ae).get("ae_suffix"),
            "place_token": table(("place_token", r.label) for r in rows if r.uae_place).get("place_token"),
            "benign_uae_commercial_rows": len(uae_benign),
        },
        "host_below_registrable_share": {
            f"label{label}": round(subdomain[label] / per_label[label], 4) if per_label[label] else None
            for label in (0, 1)
        },
    }


@dataclass
class UrlBuild:
    selection: UrlSelection
    entity_of: dict[str, str]
    entity_split: dict[str, str]
    entity_names: dict[str, list[str]]
    drops: defaultdict[str, Counter[str]]
    changes: defaultdict[str, Counter[str]]
    input_rows: Counter[str]
    inputs: list[dict[str, Any]]
    demo_domains: frozenset[str]


def build_urls(
    paths: Sequence[Path],
    catalog_path: Path = OFFICIAL_CATALOG,
    sampling: UrlSampling = DEFAULT_SAMPLING,
    seed: str = SEED,
    demo_domains: frozenset[str] = DEMO_LOOKALIKE_DOMAINS,
) -> UrlBuild:
    drops: defaultdict[str, Counter[str]] = defaultdict(Counter)
    changes: defaultdict[str, Counter[str]] = defaultdict(Counter)
    rows, inputs = load_url_rows(paths, seed, drops, changes)
    input_rows: Counter[str] = Counter()
    for row in rows:
        input_rows[row.source] += 1
    for source, reasons in drops.items():
        input_rows[source] += sum(reasons.values())
    catalog = common.read_json(catalog_path).get("entries", []) if catalog_path.exists() else []
    official_domains = {r.group for r in rows if r.source in OFFICIAL_URL_SOURCES}
    entity_of = assign_split_keys(rows, official_entities(catalog, official_domains))
    entity_keys = {r.split_key for r in rows if r.split_key.startswith("entity:")}
    pilot = {entity_of[d] for d in PILOT_OFFICIAL_DOMAINS if d in entity_of}
    entity_split = entity_splits(entity_keys, pilot, sampling, seed)
    group_cache: dict[str, str] = {}

    def split_of(row: UrlRow) -> str:
        key = row.split_key
        if key in entity_split:
            return entity_split[key]
        if key not in group_cache:
            group_cache[key] = group_split(key, sampling, seed)
        return group_cache[key]

    selection = select_urls(rows, split_of, set(entity_of), demo_domains, sampling, drops)
    names: defaultdict[str, list[str]] = defaultdict(list)
    for domain, key in entity_of.items():
        names[key].append(domain)
    return UrlBuild(
        selection=selection,
        entity_of=entity_of,
        entity_split=entity_split,
        entity_names={k: sorted(v) for k, v in names.items()},
        drops=drops,
        changes=changes,
        input_rows=input_rows,
        inputs=inputs,
        demo_domains=demo_domains,
    )


def url_demo_rows(demo_domains: Iterable[str]) -> list[dict[str, Any]]:
    """The demo look-alike domains and the hero link, for sanity checks only (never in a split)."""
    rows = [
        {
            "url": "https://fujairah-refund.com/claim",
            "label": 1,
            "source": "demo_facts",
            "synthetic": True,
            "group": "fujairah.ae",
            "kind": "url",
            "target_brand": "Fujairah Government",
        }
    ]
    for domain in sorted(demo_domains):
        rows.append(
            {
                "url": domain,
                "label": 1,
                "source": "demo_facts",
                "synthetic": True,
                "group": "fujairah.ae",
                "kind": "domain",
                "target_brand": "Fujairah Government",
            }
        )
    return rows


# Cards ------------------------------------------------------------------------------------------


def _cell(value: Any) -> str:
    return str(value).replace("|", "/").replace("\n", " ")


def _table(headers: Sequence[str], rows: Iterable[Sequence[Any]]) -> str:
    return common.md_table(headers, ([_cell(c) for c in row] for row in rows))


def _pct(part: int, whole: int) -> str:
    return f"{100 * part / whole:.1f}%" if whole else "n/a"


def source_card(slug: str, used: Mapping[str, Mapping[str, int]], extra: Mapping[str, Any]) -> str:
    info = SOURCES.get(slug)
    name = info["name"] if info else slug
    used_rows = [
        [split, counts.get("rows", 0), counts.get("positives", 0), counts.get("synthetic", 0)]
        for split, counts in used.items()
    ]
    total = sum(r[1] for r in used_rows)
    lines = [
        f"# {name}",
        "",
        f"Dataset card for the source {slug} in {extra['dataset']}. Generated by "
        "burhan_engine.training.datasets; rebuild instead of editing by hand.",
        "",
        _table(
            ("Field", "Value"),
            [
                ("Source slug", slug),
                ("Name", name),
                ("Where it came from", info["url"] if info else "not recorded"),
                ("Licence as found", info["licence"] if info else "not recorded"),
                ("Language", info["language"] if info else extra.get("language", "not recorded")),
                ("Label mapping", info["labels"] if info else "not recorded"),
                ("Rows in the input files", extra.get("input_rows", 0)),
                ("Rows used in all splits", total),
                ("Split policy", extra.get("split_policy", "")),
            ],
        ),
        "",
        "## Rows used per split",
        "",
        _table(("Split", "Rows", "Label 1", "Synthetic"), used_rows or [("none", 0, 0, 0)]),
        "",
    ]
    removed = extra.get("drops") or {}
    if removed:
        lines += ["## Rows removed by the assembly step", "", _table(("Reason", "Rows"), removed.items()), ""]
    notes = extra.get("notes") or {}
    if notes:
        lines += ["## Changes made by the assembly step", "", _table(("Change", "Rows"), notes.items()), ""]
    problems = (info["problems"] if info else []) + list(extra.get("problems", []))
    lines += ["## Known problems", ""]
    lines += [f"- {p}" for p in problems] or ["- None recorded."]
    lines += ["", "## Licence note", "", LICENCE_STATEMENT, ""]
    return "\n".join(lines)


def _used_by_source(splits: Mapping[str, Sequence[Any]], getter: Callable[[Any], tuple[str, int, bool]]):
    used: defaultdict[str, dict[str, dict[str, int]]] = defaultdict(dict)
    for name, rows in splits.items():
        for row in rows:
            source, label, synthetic = getter(row)
            entry = used[source].setdefault(name, {"rows": 0, "positives": 0, "synthetic": 0})
            entry["rows"] += 1
            entry["positives"] += label
            entry["synthetic"] += int(synthetic)
    return used


def write_cards(
    directory: Path,
    msg: MessageBuild | None,
    msg_manifest: Mapping[str, Any] | None,
    urls: UrlBuild | None,
    url_manifest: Mapping[str, Any] | None,
) -> list[Path]:
    written: list[Path] = []
    index_rows: list[tuple[str, str, str]] = []
    if msg is not None and msg_manifest is not None:
        used = _used_by_source(msg.splits, lambda r: (r["source"], int(r["label"]), bool(r["synthetic"])))
        for slug in sorted(msg.input_rows):
            extra = {
                "dataset": MESSAGES_VERSION,
                "input_rows": msg.input_rows[slug],
                "split_policy": message_split_policy(slug, msg.handwritten),
                "drops": _counter_dict(msg.drops.get(slug, {})),
                "notes": _counter_dict(msg.notes.get(slug, {})),
            }
            if slug in SOURCE_CAPS:
                extra["problems"] = [f"Capped at {SOURCE_CAPS[slug]:,} rows by a seeded sample."]
            path = directory / "messages" / f"{slug}.md"
            common.write_text(path, source_card(slug, used.get(slug, {}), extra))
            written.append(path)
            index_rows.append((MESSAGES_VERSION, slug, f"messages/{slug}.md"))
        path = directory / "messages_v1.md"
        common.write_text(path, messages_card(msg, msg_manifest))
        written.append(path)
    if urls is not None and url_manifest is not None:
        used = _used_by_source(urls.selection.splits, lambda r: (r.source, r.label, r.synthetic))
        for slug in sorted(urls.input_rows):
            extra = {
                "dataset": URLS_VERSION,
                "input_rows": urls.input_rows[slug],
                "split_policy": url_split_policy(slug),
                "drops": _counter_dict(urls.drops.get(slug, {})),
                "notes": _counter_dict(urls.changes.get(slug, {})),
            }
            path = directory / "urls" / f"{slug}.md"
            common.write_text(path, source_card(slug, used.get(slug, {}), extra))
            written.append(path)
            index_rows.append((URLS_VERSION, slug, f"urls/{slug}.md"))
        path = directory / "urls_v1.md"
        common.write_text(path, urls_card(urls, url_manifest))
        written.append(path)
    # Listed from disk, so a run that rebuilds only one dataset keeps the other's cards in the index.
    index_rows = [
        (version, card.stem, f"{folder}/{card.name}")
        for folder, version in (("messages", MESSAGES_VERSION), ("urls", URLS_VERSION))
        for card in sorted((directory / folder).glob("*.md"))
    ]
    index = [
        "# Burhan dataset cards",
        "",
        "Generated by burhan_engine.training.datasets (pnpm ml:data). The combined cards are "
        "messages_v1.md and urls_v1.md; every source has its own card below.",
        "",
        _table(("Dataset", "Source", "Card"), sorted(index_rows)),
        "",
        LICENCE_STATEMENT,
        "",
    ]
    if index_rows:
        path = directory / "README.md"
        common.write_text(path, "\n".join(index))
        written.append(path)
    return written


def url_split_policy(source: str) -> str:
    if source in OFFICIAL_URL_SOURCES or source in LOOKALIKE_URL_SOURCES:
        return "by official entity (about 20 percent of entities held out for test, 10 percent for val)"
    return (
        "by registrable domain (80/10/10 by seeded hash), sampled per label and URL format; phishing rows "
        "on popular domains go to test_hard only"
    )


def _fmt(value: Any) -> str:
    if value is None:
        return "n/a"
    if isinstance(value, float):
        return f"{value:.3f}"
    return str(value)


def _tracked_message_lines(audit: Mapping[str, Any] | None, data: Mapping[str, Any]) -> list[str]:
    lines = ["## Tracked slices", ""]
    lines += [
        "Recomputed on every build. The data-only slices count rows; the model slices come from small "
        "fixed-seed probe models in burhan_engine.training.dataset_audit (a format-only gradient-boosting "
        "model and a hashed character and word TF-IDF logistic baseline, threshold 0.5), not the production "
        "models. They show whether the shortcuts found in the audit of 10 Nov 2026 are still in the data.",
        "",
    ]
    link = data.get("arabic_train_link_label_rate", {})
    latin = data.get("arabic_train_latin_label_rate", {})
    off = data.get("arabic_train_off_target_positive_share", {})
    lines += [
        _table(
            ("Data slice (train)", "Rows with", "Label 1 rate with", "Rows without", "Label 1 rate without"),
            [
                (
                    "Arabic rows with a link (link token " + common.ARABIC_URL_TOKEN + ")",
                    link.get("rows_with"),
                    _fmt(link.get("label1_rate_with")),
                    link.get("rows_without"),
                    _fmt(link.get("label1_rate_without")),
                ),
                (
                    "Arabic rows with Latin letters",
                    latin.get("rows_with"),
                    _fmt(latin.get("label1_rate_with")),
                    latin.get("rows_without"),
                    _fmt(latin.get("label1_rate_without")),
                ),
            ],
        ),
        "",
        f"Off-target Arabic positives (tweet spam from {', '.join(off.get('sources', []))}): "
        f"{off.get('rows')} of {off.get('of_positives')} Arabic train positives ({_fmt(off.get('share'))}); "
        f"coupon-code rows among them: {off.get('coupon_rows')}.",
        "",
    ]
    natural = data.get("natural_share_by_lang", {})
    lines += [
        "### Origin of the text",
        "",
        "natural is text a person wrote in that language; machine_translated is public data translated by a "
        "machine (not marked synthetic, because a human wrote the original); llm_synthetic is public "
        "LLM-written or templated sets; handwritten_synthetic is the Burhan sets.",
        "",
        _table(
            ("Language", "Rows", "Natural share", "SMS rows", "SMS natural share"),
            [
                (
                    lang,
                    v.get("rows"),
                    _fmt(v.get("natural_share")),
                    v.get("sms_rows"),
                    _fmt(v.get("sms_natural_share")),
                )
                for lang, v in natural.items()
            ],
        ),
        "",
    ]
    origin_rows = []
    for key, per in data.get("origin", {}).get("train", {}).items():
        if key in ("ar", "ar:sms"):
            for origin, v in per.items():
                origin_rows.append((key, origin, v["rows"], _fmt(v["label1_rate"])))
    if origin_rows:
        lines += [_table(("Train slice", "Origin", "Rows", "Label 1 rate"), origin_rows), ""]
    if not audit:
        return lines + ["Model slices were not computed for this build (run without --no-audit).", ""]
    fmt_only = audit.get("format_only_gbm", {})
    base = audit.get("baseline", {})
    lines += [
        "### Probe models",
        "",
        _table(
            ("Slice", "Value"),
            [
                *(
                    (
                        f"Format-only GBM, {lang} test ROC-AUC (accuracy, majority-class accuracy)",
                        f"{_fmt(v.get('test_roc_auc'))} ({_fmt(v.get('test_accuracy'))}, "
                        f"{_fmt(v.get('majority_class_accuracy'))})",
                    )
                    for lang, v in fmt_only.items()
                ),
                ("Baseline test ROC-AUC, all", _fmt(base.get("test", {}).get("roc_auc"))),
                *(
                    (f"Baseline test ROC-AUC, {lang}", _fmt(v.get("roc_auc")))
                    for lang, v in base.get("test_by_lang", {}).items()
                ),
            ],
        ),
        "",
    ]
    recall = audit.get("heldout_scam_recall", {})
    lines += [
        "### Held-out hand-written scam recall",
        "",
        _table(
            ("Split and language", "Rows", "Recall", "Families"),
            [(k, v["n"], _fmt(v["recall"]), ", ".join(v["families"])) for k, v in sorted(recall.items())],
        ),
        "",
    ]
    if "test:ar" in recall:
        lines += [f"Arabic held-out scam recall (test): {_fmt(recall['test:ar']['recall'])}.", ""]
    fams = audit.get("heldout_legit_family_fpr", {})
    lines += [
        "### False positive rate of the held-out legitimate families",
        "",
        _table(
            ("Split:family:language", "Rows", "False positive rate"),
            [(k, v["n"], _fmt(v["false_positive_rate"])) for k, v in sorted(fams.items())],
        ),
        "",
    ]
    arfpr = audit.get("arabic_legit_test_fpr", {})
    near = audit.get("arabic_test_near_duplicate_free", {})
    mt = audit.get("machine_translation_holdout", {})
    lines += [
        _table(
            ("Slice", "Rows", "Value"),
            [
                (
                    "Arabic legit test rows with a link: false positive rate",
                    arfpr.get("with_link", {}).get("n"),
                    _fmt(arfpr.get("with_link", {}).get("fpr")),
                ),
                (
                    "Arabic legit test rows without a link: false positive rate",
                    arfpr.get("without_link", {}).get("n"),
                    _fmt(arfpr.get("without_link", {}).get("fpr")),
                ),
                (
                    "Arabic legit test rows with Latin letters: false positive rate",
                    arfpr.get("with_latin", {}).get("n"),
                    _fmt(arfpr.get("with_latin", {}).get("fpr")),
                ),
                (
                    "Arabic test rows with an Arabic train neighbour at cosine 0.8",
                    near.get("rows_with_neighbour"),
                    _fmt(near.get("share_with_neighbour")),
                ),
                (
                    "Arabic test ROC-AUC, all rows",
                    near.get("all", {}).get("n"),
                    _fmt(near.get("all", {}).get("roc_auc")),
                ),
                (
                    "Arabic test ROC-AUC, near-duplicate-free rows",
                    near.get("near_duplicate_free", {}).get("n"),
                    _fmt(near.get("near_duplicate_free", {}).get("roc_auc")),
                ),
                (
                    "Arabic test recall, near-duplicate-free rows",
                    near.get("near_duplicate_free", {}).get("positives"),
                    _fmt(near.get("near_duplicate_free", {}).get("recall")),
                ),
                (
                    "Machine-translation holdout (uci_sms_mt_m2m100 ham): false positive rate",
                    mt.get("n"),
                    _fmt(mt.get("false_positive_rate")),
                ),
            ],
        ),
        "",
    ]
    bench = audit.get("benchmarks", {})
    if bench:
        lines += [
            "### Benchmarks (test only)",
            "",
            _table(
                ("Source", "Rows", "Label 1", "Accuracy", "ROC-AUC"),
                [
                    (k, v.get("n"), v.get("positives"), _fmt(v.get("accuracy")), _fmt(v.get("roc_auc")))
                    for k, v in sorted(bench.items())
                ],
            ),
            "",
        ]
    return lines


def messages_card(build: MessageBuild, manifest: Mapping[str, Any]) -> str:
    splits = manifest["splits"]
    comp_rows = []
    for name in SPLITS:
        s = splits[name]
        for lang, info in s["by_lang"].items():
            comp_rows.append(
                (
                    name,
                    lang,
                    info["rows"],
                    info["positives"],
                    info["rows"] - info["positives"],
                    info["synthetic"],
                )
            )
    lang_totals: defaultdict[str, Counter[str]] = defaultdict(Counter)
    for name in SPLITS:
        for lang, info in splits[name]["by_lang"].items():
            lang_totals[lang]["rows"] += info["rows"]
            lang_totals[lang]["synthetic"] += info["synthetic"]
    hand_rows: defaultdict[str, Counter[str]] = defaultdict(Counter)
    for name in SPLITS:
        for row in build.splits[name]:
            if row["source"] in build.handwritten:
                hand_rows[row["lang"]]["rows"] += 1
    syn_rows = [
        (
            lang,
            t["rows"],
            t["synthetic"],
            _pct(t["synthetic"], t["rows"]),
            hand_rows[lang]["rows"],
            _pct(hand_rows[lang]["rows"], t["rows"]),
        )
        for lang, t in sorted(lang_totals.items())
    ]
    hand_split = manifest.get("data_slices", {}).get("handwritten_rows_by_split", {})
    hand_split_rows = [
        (
            name,
            *(
                hand_split.get(name, {}).get(k, 0)
                for k in ("en:label1", "en:label0", "ar:label1", "ar:label0")
            ),
        )
        for name in SPLITS
    ]
    used = _used_by_source(build.splits, lambda r: (r["source"], int(r["label"]), bool(r["synthetic"])))
    source_rows = []
    for slug in message_source_order(build.input_rows, build.handwritten):
        counts = used.get(slug, {})
        info = SOURCES.get(slug)
        source_rows.append(
            (
                slug,
                build.input_rows[slug],
                sum(c["rows"] for c in counts.values()),
                sum(c["positives"] for c in counts.values()),
                counts.get("train", {}).get("rows", 0),
                counts.get("val", {}).get("rows", 0),
                counts.get("test", {}).get("rows", 0),
                message_split_policy(slug, build.handwritten).split(" (")[0],
                info["licence"] if info else "not recorded",
            )
        )
    held = manifest["heldout_families"]
    fam_rows = []
    for pol in sorted(held["by_polarity"]):
        entry = held["by_polarity"][pol]
        fam_rows.append((pol, "test", ", ".join(entry["test"]) or "none"))
        fam_rows.append((pol, "val", ", ".join(entry["val"]) or "none"))
    demo_rows = [(r["id"], r["lang"], r["label"], r["orig_label"]) for r in build.demo_rows]
    drop_totals: Counter[str] = Counter()
    for reasons in build.drops.values():
        drop_totals.update(reasons)
    filters = manifest.get("label_filters", {})
    near = manifest.get("near_duplicates", {})
    clusters = near.get("clusters", {})
    leak = near.get("leak_check") or {}
    token = manifest.get("token_purity") or {}
    lines = [
        "# Burhan messages dataset v1 (messages_v1)",
        "",
        "Training data for Model B, the Arabic and English scam-message classifier: a TF-IDF baseline "
        "trained locally and a transformer fine-tuned on a Colab GPU. Generated by "
        "burhan_engine.training.datasets; rebuild instead of editing by hand.",
        "",
        "## Composition",
        "",
        _table(("Split", "Language", "Rows", "Label 1", "Label 0", "Synthetic"), comp_rows),
        "",
        _table(
            ("Split", "Rows", "Label 1", "Label 1 share", "Synthetic"),
            [
                (
                    n,
                    splits[n]["rows"],
                    splits[n]["positives"],
                    _pct(splits[n]["positives"], splits[n]["rows"]),
                    splits[n]["synthetic"],
                )
                for n in SPLITS
            ],
        ),
        "",
        "Class balance is left as it is (no oversampling); training scripts weight the classes.",
        "",
        "### Synthetic share per language (all splits)",
        "",
        "Synthetic counts every row marked synthetic: the hand-written Burhan sets plus public sets that "
        "are LLM-written or templated. Hand-written is the Burhan sets alone. Machine translations are not "
        "counted as synthetic; the origin table under Tracked slices separates them.",
        "",
        _table(
            ("Language", "Rows", "Synthetic", "Synthetic share", "Hand-written", "Hand-written share"),
            syn_rows,
        ),
        "",
        "### Hand-written rows per split",
        "",
        _table(
            ("Split", "English label 1", "English label 0", "Arabic label 1", "Arabic label 0"),
            hand_split_rows,
        ),
        "",
        "### Sources",
        "",
        "In dedupe priority order. Rows used is after cleaning, the label filters, demo removal, dedupe "
        "and caps.",
        "",
        _table(
            (
                "Source",
                "Input rows",
                "Rows used",
                "Label 1",
                "Train",
                "Val",
                "Test",
                "Split",
                "Licence as found",
            ),
            source_rows,
        ),
        "",
        "## Label policy",
        "",
        "label 1 means scam, phishing, fraud, or spam; label 0 means legitimate traffic: official and "
        "business notifications (legit), personal messages (ham), and legitimate marketing (promo). "
        "label_kind keeps the finer kind. Promotions are treated as legitimate because Burhan judges "
        "impersonation and fraud, and an honest offer from a real sender is not either. Several public "
        "sources label every commercial message spam, so their rows are filtered (next section) instead "
        "of trained on as scams.",
        "",
        "### Label filters",
        "",
        "Applied before dedupe and splitting; every removed row is counted by reason in the manifest "
        "(label_filters, drops).",
        "",
        "- super_sms: every row (both labels) in the lowercased, digit- and punctuation-free format of its "
        "commercial-versus-personal part (in that format every brand SMS was spam and every chat ham).",
        "- scamshield_sidzzz: General Spam / Telemarketing dropped (genuine operator and retail promotions); "
        "label-0 rows from investment-scam group chats (professor, assistant, stock tips) and one-to-three-"
        "word fragments dropped.",
        "- exais_sms, revised_indian_sms, alsantali_ar_sms_spam: label-1 rows kept only with a scam cue "
        "(credential, OTP or card request, prize, blocked or suspended account, KYC, premium-rate code, "
        "money or job lure, parcel fee, payment request, link plus urgency).",
        "- spamhunter, super_sms (rest), opentextshield_sms_mt spam: label-1 rows without a scam cue dropped "
        "when they read as promotions or carry no link or phone number.",
        "- spamhunter, super_sms, scamshield_sidzzz, opentextshield_sms_mt: label-1 OTP messages and fraud "
        "advisories without a link or phone call to action dropped.",
        "- alharthi RawData_SCAM_Tweet: kept only with a solicitation cue (account_level_label_noise "
        "otherwise), then cleaned the way the authors cleaned clean_labeled.",
        "- religious_scam_tweets: the source's Legitimate Religious Post class relabelled 0; Real Twitter "
        "rows kept as 1 only with a sorcery, healer or donation cue.",
        "- Off-target caps: alharthi coupon-code spam and alzobudi sexual-solicitation spam at 300 rows "
        "each, and the rest of alharthi clean_labeled spam at 4,000 rows.",
        "- Origin balance caps: machine-translated Arabic ham (uci_sms_mt_adeenilyas 1,000, "
        "uci_sms_mt_m2m100 2,000, opentextshield_sms_mt 2,500 rows), so translated text is not mostly "
        "legitimate while LLM-written text is mostly scam.",
        "",
        _table(("Removed rows by kind", "Rows"), (filters.get("by_label_kind") or {}).items()),
        "",
        _table(("Removed rows by reason", "Rows"), (filters.get("by_reason") or {}).items()),
        "",
        "## Model text and cleaning",
        "",
        "- Source artefacts rewritten in every source before the dedupe key: masked digits (XXXX) become a "
        "digit run, NUS placeholders (<#>, <DECIMAL>, <TIME>, <DATE>) become values, a leading Subject: "
        "and mailing-list tags ([R], [opensuse], [DMDX] and similar) are removed, separator runs are "
        "removed, and HTML mail is reduced to its visible text.",
        "- Canonical Arabic spelling on every Arabic or mixed row: " + manifest.get("model_text", ""),
        "- Whitespace normalised; em and en dashes replaced with a hyphen. Dropped: empty texts, texts that "
        "are mostly undecoded base64, and non-email texts over 2,000 characters (emails are cut to 2,000).",
        "- lang is kept when the source gives en, ar, or mixed, and otherwise detected from the share of "
        "Arabic-script letters (70 percent or more is ar, 15 to 70 percent is mixed).",
        "- Near-exact dedupe across all sources: NFKC, casefold, Arabic letter forms folded, links, emails "
        "and digits masked, punctuation removed. The first row of a key wins, by source priority. A key "
        "with both labels inside one source is dropped as ambiguous.",
        f"- Source caps: {', '.join(f'{k} {v:,}' for k, v in SOURCE_CAPS.items())} (seeded sample).",
        "",
        _table(("Reason rows were removed", "Rows"), _counter_dict(drop_totals).items()),
        "",
        "## Near-duplicate clusters",
        "",
        clusters.get("method", ""),
        "",
        _table(
            ("Measure", "Value"),
            [
                ("Rows clustered", clusters.get("rows")),
                ("Clusters with two or more rows", clusters.get("multi_row_clusters")),
                ("Rows in those clusters", clusters.get("rows_in_multi_row_clusters")),
                ("Clusters spanning sources", clusters.get("cross_source_clusters")),
                (
                    "Templated-source rows whose family became a cluster id",
                    clusters.get("templated_family_rewrites"),
                ),
                *(
                    (
                        f"{name} rows with a train near-duplicate (independent check)",
                        f"{v['with_train_neighbour']} ({_fmt(v['share'])})",
                    )
                    for name, v in leak.get("by_split", {}).items()
                ),
            ],
        ),
        "",
        "The independent check uses other hash seeds than the clustering; the build fails when more than "
        f"{int(MAX_NEAR_DUP_LEAK_SHARE * 100)} percent of val or test rows have a train neighbour at word "
        "3-gram Jaccard 0.7 or more, or when any scamguardbench row has one.",
        "",
        "## Split method",
        "",
        "- Hand-written synthetic rows are split by family. The hold-out of the first messages_v1 build is "
        "pinned (so the Arabic versions of the English scam families are held out with them); new families "
        "get about 20 percent of each polarity to test and 10 percent to val by a seeded shuffle. The same "
        "family id in English and Arabic goes to the same split. These families always stay in train: "
        + ", ".join(sorted(KEEP_IN_TRAIN_FAMILIES))
        + ".",
        "- Public rows are split by near-duplicate cluster: a cluster goes wholly to one split, 80/10/10 "
        "inside its main (source, label) stratum by a seeded hash of the cluster key. A cluster with a "
        "train-only row goes to train; a test-only row whose cluster lands outside test is dropped.",
        "- Train only: " + ", ".join(sorted(TRAIN_ONLY_SOURCES)) + ". These are UCI SMS and its translations "
        "or paraphrases. A seeded tenth of uci_sms_mt_m2m100 ham goes to test as a machine-translation "
        "slice (its English originals stay in train, so a multilingual model may still recognise them).",
        "- Test only: " + ", ".join(sorted(TEST_ONLY_SOURCES)) + ".",
        "",
        "### Held-out hand-written families",
        "",
        _table(("Families", "Split", "Held out"), fam_rows),
        "",
    ]
    missing = held.get("keep_in_train_missing") or []
    if missing:
        lines += ["Kept-in-train families with no rows: " + ", ".join(missing) + ".", ""]
    lines += _tracked_message_lines(build.audit, manifest.get("data_slices", {}))
    lines += [
        "## Placeholder and source tokens",
        "",
        "Rule: " + token.get("rule", "") + ". Placeholder-like tokens that break it fail the build; "
        f"{token.get('topical_count', 0)} ordinary words still do (topic and source confounds, for example "
        + ", ".join(f"{e['token']} ({e['source']})" for e in token.get("topical_top", [])[:10])
        + ").",
        "",
        "## Demo checks",
        "",
        "demo_checks.jsonl holds the hero demo messages for sanity checks only, with Arabic rows in the "
        "canonical spelling the models see. Any row whose key equals a demo text, whose key is at least 85 "
        "percent similar to one, or that contains a demo look-alike domain was removed from every split.",
        "",
        _table(("Id", "Language", "Label", "What it is"), demo_rows),
        "",
        "## Assumptions",
        "",
        "- Sources marked synthetic by inference (templated or LLM-written per the sourcing notes) are "
        "treated as synthetic even when their cards do not say so.",
        "- Unlabelled Gulf tweets are assumed to be ham; some spam is surely among them.",
        "- The scam-cue filters keep a promotion-heavy label-1 row only when it shows a scam cue; some real "
        "scams without a cue are lost and some promotions with one stay.",
        "",
        "## Known limits",
        "",
        "- Hand-written Arabic scams now exist (Arabic versions of the 20 English families and 16 "
        "government-impersonation families), but they are written for this project, mostly from templates, "
        "and have not been reviewed by a native speaker. Native, human-written Arabic SMS is still scarce "
        "(see the origin table): most Arabic SMS is machine-translated or LLM-written, and Arabic negatives "
        "lean on tweets.",
        "- The round-2 hand-written families come from compositional templates, so rows inside a family are "
        "similar; the held-out families measure generalisation to unseen schemes in the same writing style.",
        "- Format shortcuts remain in some sources: lemmatised and digit-masked text (spamhunter), "
        "lowercased and stripped text (telegram, zefang), placeholders such as [FAKE LINK] (emunah), "
        "example.com domains (jawbreaker), publisher-cleaned Arabic tweets. The format-only probe above "
        "measures how much is left.",
        "- Topic confounds: deysi (data requests against promotions), clair (State Department mail against "
        "419 letters), Kaddoura (news accounts against spam), Gulf tweets (COVID-era chatter, all ham).",
        "- Arabic links become one token in model text, so the message model cannot read Arabic link hosts; "
        "the URL model scores links separately.",
        "- Label semantics still differ across sources (phishing sometimes means casino spam); see the "
        "source cards.",
        "",
        "## Licences",
        "",
        LICENCE_STATEMENT,
        "",
        "## Rebuild",
        "",
        "From the repository root: pnpm ml:data. From services/engine: uv run python -m "
        "burhan_engine.training.datasets (add --no-audit to skip the probe models). The inputs are the "
        "data/interim files from the sourcing steps and the committed data/synthetic files. The build is "
        "deterministic (seed " + SEED + ").",
        "",
    ]
    return "\n".join(lines)


def urls_card(build: UrlBuild, manifest: Mapping[str, Any]) -> str:
    splits = manifest["splits"]
    names = (*SPLITS, "test_hard")
    overview = [
        (
            n,
            splits[n]["rows"],
            splits[n]["positives"],
            _pct(splits[n]["positives"], splits[n]["rows"]),
            splits[n]["synthetic"],
            splits[n]["groups"],
        )
        for n in names
    ]
    cell_rows = []
    for n in SPLITS:
        for cell, info in splits[n]["by_cell"].items():
            cell_rows.append((n, cell, info["rows"], info["positives"], info["label_rate"]))
    kind_rows = []
    for n in names:
        for kind, info in splits[n]["by_kind"].items():
            kind_rows.append((n, kind, info["rows"], info["positives"], info["label_rate"]))
    uae_rows = []
    for n in SPLITS:
        sl = splits[n]["uae_slices"]
        for key in ("ae_suffix", "place_token"):
            if sl.get(key):
                uae_rows.append((n, key, sl[key]["rows"], sl[key]["positives"], sl[key]["label_rate"]))
        uae_rows.append((n, "benign UAE commercial (not official)", sl["benign_uae_commercial_rows"], 0, 0.0))
    caps = manifest.get("uae_slice_caps", {})
    cap_rows = [
        (n, key, v["benign"], v["phishing_before"], v["lookalikes_swapped_out"], v["label1_rate_after"])
        for n, per in caps.items()
        for key, v in per.items()
    ]
    used = _used_by_source(build.selection.splits, lambda r: (r.source, r.label, r.synthetic))
    source_rows = []
    for slug in sorted(build.input_rows, key=lambda s: -build.input_rows[s]):
        counts = used.get(slug, {})
        source_rows.append(
            (
                slug,
                build.input_rows[slug],
                sum(counts.get(n, {}).get("rows", 0) for n in SPLITS),
                counts.get("test_hard", {}).get("rows", 0),
                sum(counts.get(n, {}).get("positives", 0) for n in names),
                SOURCES[slug]["licence"] if slug in SOURCES else "not recorded",
            )
        )
    held = manifest["heldout_entities"]
    entity_rows = [(split, len(held[split]), "; ".join(held[split])) for split in ("test", "val")]
    drop_totals: Counter[str] = Counter()
    for reasons in build.drops.values():
        drop_totals.update(reasons)
    surface = manifest.get("surface", {})
    tracked = manifest.get("tracked_slices") or {}
    lines = [
        "# Burhan URL dataset v1 (urls_v1)",
        "",
        "Training data for Model A, the LightGBM domain and URL risk model. Generated by "
        "burhan_engine.training.datasets; rebuild instead of editing by hand. URLs are stored as strings "
        "only: nothing in the build fetches, opens, or resolves any of them.",
        "",
        "## Composition",
        "",
        _table(("Split", "Rows", "Label 1", "Label 1 share", "Synthetic", "Registrable domains"), overview),
        "",
        "## Surface form",
        "",
        surface.get("method", ""),
        "Shares: scheme "
        + ", ".join(f"{name} {share}" for name, share in surface.get("scheme_shares", []))
        + f"; www. on {surface.get('www_share_of_hosts_without_subdomain')} of hosts without a subdomain; a "
        f"trailing slash on {surface.get('trailing_slash_share_of_empty_paths')} of empty paths. Labels are "
        "then "
        "balanced inside every cell of (path or not, scheme, www., trailing slash), so a lookup table on "
        "those four reaches "
        + ", ".join(f"{k} {v}" for k, v in surface.get("lookup_table_accuracy", {}).items())
        + f" accuracy (the build fails above {surface.get('max_lookup_table_accuracy')}). The engine URL "
        "features also read the canonical form, so the same host scores the same in every surface.",
        "",
        _table(("Split", "Cell (path, scheme, www, slash)", "Rows", "Label 1", "Label rate"), cell_rows),
        "",
        "kind domain is a bare host (no scheme, no slash); kind url is anything else. kind follows the "
        "surface, which is label-independent:",
        "",
        _table(("Split", "Kind", "Rows", "Label 1", "Label rate"), kind_rows),
        "",
        "## UAE slices",
        "",
        "Almost every .ae host and every host with a UAE place name (dubai, sharjah, uae, emirates and so "
        "on) in the sources was a synthetic look-alike, which taught a model that such hosts are phishing. "
        "Every benign host of this kind is now kept (Tranco .ae and place-name hosts from the full top "
        "million included), split by registrable domain, and synthetic look-alikes are swapped for other "
        f"public phishing rows of the same surface cell until each slice is at most "
        f"{manifest['sampling'].get('uae_slice_max_label_rate')} phishing.",
        "",
        _table(("Split", "Slice", "Rows", "Label 1", "Label rate"), uae_rows),
        "",
        _table(
            ("Split", "Slice", "Benign", "Phishing before", "Look-alikes swapped out", "Label 1 rate after"),
            cap_rows,
        ),
        "",
    ]
    if tracked:
        cf = tracked.get("surface_counterfactual", {})
        lines += [
            "## Tracked slices",
            "",
            "From a fixed-seed probe (" + tracked.get("model", "") + "), not the production model.",
            "",
            _table(
                ("Slice", "Value"),
                [
                    ("Probe test ROC-AUC", _fmt(tracked.get("test", {}).get("roc_auc"))),
                    *(
                        (f"Benign test hosts flagged, written as {k}", _fmt(v))
                        for k, v in cf.get("flagged_share", {}).items()
                    ),
                    ("Spread across surfaces (points)", _fmt(cf.get("spread_points"))),
                    *(
                        (
                            f"Benign UAE commercial {split}: false positive rate (rows)",
                            f"{_fmt(v.get('false_positive_rate'))} ({v.get('n')})",
                        )
                        for split, v in (
                            ("val", tracked.get("benign_uae_commercial_val", {})),
                            ("test", tracked.get("benign_uae_commercial_test", {})),
                        )
                        if v
                    ),
                ],
            ),
            "",
            _table(
                ("Probe URL", "Probability"), [(u, _fmt(p)) for u, p in tracked.get("probes", {}).items()]
            ),
            "",
        ]
    lines += [
        "### Sources",
        "",
        _table(
            (
                "Source",
                "Input rows",
                "Rows in train, val, test",
                "Rows in test_hard",
                "Label 1 used",
                "Licence as found",
            ),
            source_rows,
        ),
        "",
        "## Method",
        "",
        "- Exact-URL dedupe across all files (lowercased, scheme, a leading www. and trailing slashes "
        "removed); the first file in priority order wins: own data, then curated feeds, then big merges. "
        "URLs that two sources label differently were flagged by the sourcing step and are dropped.",
        "- Group-aware split: every row is keyed by its registrable domain, and train, val, and test get "
        "80/10/10 of the keys by a seeded hash, so no registrable domain appears in two splits.",
        "- Official entities: the genuine UAE domains and the synthetic look-alikes built from them share "
        "one "
        "key per entity, and public rows on the registrable domain of a look-alike join that entity too. "
        "About 20 percent of entities are held out entirely for test and 10 percent for val; the pilot "
        "entity (Government of Fujairah) stays in train.",
        "- Sampling: at most about "
        + f"{manifest['sampling']['total']:,}"
        + " rows, half per label in every "
        "split, half of each label with a path, balanced per surface cell. Inside a cell, rows are shared "
        "evenly across sources (water-filling), with at most "
        f"{manifest['sampling']['group_cap']} public rows "
        "per registrable domain, label, and split. Synthetic look-alikes fill at most "
        f"{int(manifest['sampling']['synthetic_max_share'] * 100)} percent of a phishing cell. Every genuine "
        "official row and every benign UAE host that survives dedupe and the group cap is kept.",
        "- Phishing rows on popular domains (registrable domain in the Tranco top 100k) are never in train, "
        "val, or test; a sample of them, with benign rows on the same domains that no split uses, forms "
        "test_hard.jsonl. test_hard shares registrable domains with train by design.",
        "- Public phishing rows on official UAE domains are dropped as label noise, and every row on a demo "
        "look-alike domain is kept out of all splits (demo_checks.jsonl lists them).",
        "",
        _table(("Reason rows were removed", "Rows"), _counter_dict(drop_totals).items()),
        "",
        "### Held-out official entities",
        "",
        _table(("Split", "Entities", "Domains"), entity_rows),
        "",
        "## Assumptions",
        "",
        "- Tranco ranks, curated benign URL sets, and the official list are benign; popular does not mean "
        "safe, which is why popular-domain phishing is reported separately.",
        "- A synthetic look-alike is phishing-like even though it was never registered or visited.",
        "",
        "## Known limits",
        "",
        "- Benign UAE commercial hosts are still few (see the UAE slices); the held-out slice is small, so "
        "its false positive rate is noisy.",
        "- Phishing hosts sit below the registrable domain more often than benign hosts ("
        + ", ".join(f"{k} {v}" for k, v in splits["train"]["host_below_registrable_share"].items())
        + " in train), partly because Tranco lists only registrable domains; subdomain features may learn "
        "some of that source difference.",
        "- Because popular-domain phishing is excluded from training, the model sees almost no phishing "
        "hosted on big platforms; test_hard shows how it does there.",
        "- ISCX and Kaggle-era benign URLs are old; PhreshPhish adds 2024 to 2025 benign URLs.",
        "- A synthetic look-alike may be a real legitimate site that is in none of the benign lists.",
        "",
        "## Licences",
        "",
        LICENCE_STATEMENT,
        "",
        "## Rebuild",
        "",
        "From the repository root: pnpm ml:data. From services/engine: uv run python -m "
        "burhan_engine.training.datasets. Deterministic (seed " + SEED + ").",
        "",
    ]
    return "\n".join(lines)


# Manifests and bundle ---------------------------------------------------------------------------


def _sources_manifest(slugs: Iterable[str], used: Mapping[str, Mapping[str, Mapping[str, int]]]):
    result = {}
    for slug in slugs:
        info = SOURCES.get(slug)
        result[slug] = {
            "name": info["name"] if info else slug,
            "licence_as_found": info["licence"] if info else "not recorded",
            "url": info["url"] if info else "",
            "rows_used": {split: counts["rows"] for split, counts in used.get(slug, {}).items()},
        }
    return result


ORIGIN_BY_SOURCE_NOTE = {
    **{slug: "machine_translated" for slug in sorted(MACHINE_TRANSLATED_SOURCES)},
    "synthetic_scam_en": "handwritten_synthetic",
    "synthetic_scam_ar": "handwritten_synthetic",
    "synthetic_legit_en": "handwritten_synthetic",
    "synthetic_legit_ar": "handwritten_synthetic",
}


def label_filter_summary(build: MessageBuild) -> dict[str, Any]:
    """Rows removed by the label policy filters and caps, by reason, kind and source."""
    reasons = set(FILTER_REASON_KIND) | {c.reason for c in PATTERN_CAPS}
    by_reason: Counter[str] = Counter()
    by_kind: Counter[str] = Counter()
    by_source: dict[str, dict[str, int]] = {}
    for source, counts in sorted(build.drops.items()):
        for reason, n in counts.items():
            if reason in reasons:
                by_reason[reason] += n
                by_kind[
                    FILTER_REASON_KIND.get(
                        reason, "origin_balance_cap" if "machine" in reason else "off_target_cap"
                    )
                ] += n
                by_source.setdefault(source, {})[reason] = n
    return {
        "by_reason": _counter_dict(by_reason),
        "by_label_kind": _counter_dict(by_kind),
        "by_source": by_source,
        "relabelled": {
            s: dict(c)
            for s, c in sorted(build.notes.items())
            if c.get("relabelled_0_legitimate_religious_post")
        },
    }


def message_manifest(build: MessageBuild, files: Mapping[str, Mapping[str, Any]]) -> dict[str, Any]:
    polarity = family_polarity(
        r for name in SPLITS for r in build.splits[name] if r["source"] in build.handwritten
    )
    by_polarity: dict[str, dict[str, list[str]]] = {}
    for family, pol in sorted(polarity.items()):
        entry = by_polarity.setdefault(pol, {"train": [], "val": [], "test": []})
        entry[build.family_split[family]].append(family)
    present = set(polarity)
    used = _used_by_source(build.splits, lambda r: (r["source"], int(r["label"]), bool(r["synthetic"])))
    return {
        "version": MESSAGES_VERSION,
        "description": "Arabic and English scam-message classification data for Burhan Model B.",
        "split_method": (
            "Hand-written synthetic rows split by family (the messages_v1 hold-out is pinned; new families "
            "get about 20 percent of scam and of legit families to test, 10 percent to val); public rows "
            "80/10/10 "
            "by near-duplicate cluster, stratified by source and label; UCI-derived sources train only, "
            "except a tenth of uci_sms_mt_m2m100 ham in test; benchmarks test only."
        ),
        "seed": SEED,
        "record_schema": list(MESSAGE_KEYS),
        "label_policy": (
            "label 1 = scam, phishing, fraud, or spam; label 0 = legit, ham, or promo (legitimate "
            "marketing). label_kind is made to agree with the label."
        ),
        "files": dict(files),
        "splits": {name: message_split_stats(build.splits[name]) for name in SPLITS},
        "heldout_families": {
            "by_polarity": by_polarity,
            "keep_in_train": sorted(KEEP_IN_TRAIN_FAMILIES),
            "keep_in_train_missing": sorted(KEEP_IN_TRAIN_FAMILIES - present),
            "pinned_from_messages_v1": dict(sorted(PINNED_FAMILY_SPLITS.items())),
        },
        "model_text": (
            "Arabic and mixed rows carry the canonical Arabic spelling (training.common.canonical_arabic): "
            "alef forms to bare alef, taa marbuta to haa, alef maqsura to yaa, hamza on waw or yaa to hamza, "
            "no diacritics or tatweel, ASCII digits, every link replaced by the token "
            + common.ARABIC_URL_TOKEN
            + ". The engine applies the same mapping before scoring (normalize_text for the baseline, "
            "canonical_model_text for the transformer). English rows are unchanged."
        ),
        "label_filters": label_filter_summary(build),
        "near_duplicates": {
            "clusters": build.cluster_stats,
            "leak_check": build.leaks,
            "max_leak_share": MAX_NEAR_DUP_LEAK_SHARE,
        },
        "token_purity": build.token_report,
        "pattern_caps": [
            {
                "source": c.source,
                "label": c.label,
                "orig_label": c.orig_label,
                "cap": c.cap,
                "reason": c.reason,
            }
            for c in PATTERN_CAPS
        ],
        "mt_test_holdout": {s: {"label": r[0], "share": r[1]} for s, r in MT_TEST_HOLDOUT.items()},
        "origin_by_source": {
            slug: ORIGIN_BY_SOURCE_NOTE.get(slug, "")
            for slug in message_source_order(build.input_rows, build.handwritten)
            if slug in ORIGIN_BY_SOURCE_NOTE
        },
        "data_slices": message_slices(build),
        "tracked_slices": build.audit,
        "demo_checks": [r["id"] for r in build.demo_rows],
        "source_priority": message_source_order(build.input_rows, build.handwritten),
        "train_only_sources": sorted(TRAIN_ONLY_SOURCES),
        "test_only_sources": sorted(TEST_ONLY_SOURCES),
        "source_caps": dict(SOURCE_CAPS),
        "drops": {s: _counter_dict(c) for s, c in sorted(build.drops.items())},
        "changes": {s: _counter_dict(c) for s, c in sorted(build.notes.items())},
        "inputs": build.inputs,
        "sources": _sources_manifest(message_source_order(build.input_rows, build.handwritten), used),
        "licence_note": LICENCE_STATEMENT,
    }


def url_manifest(
    build: UrlBuild, files: Mapping[str, Mapping[str, Any]], sampling: UrlSampling
) -> dict[str, Any]:
    splits = build.selection.splits
    used = _used_by_source(splits, lambda r: (r.source, r.label, r.synthetic))
    held: dict[str, list[str]] = {"test": [], "val": []}
    for key, split in sorted(build.entity_split.items()):
        if split in held:
            held[split].append(", ".join(build.entity_names.get(key, [key.removeprefix("entity:")])))
    return {
        "version": URLS_VERSION,
        "description": "Phishing and benign URLs and domains for Burhan Model A.",
        "split_method": (
            "Group-aware: registrable domains 80/10/10 by seeded hash; official entities and their "
            "synthetic look-alikes held out together (about 20 percent of entities to test, 10 percent "
            "to val, pilot in train); labels balanced inside each URL format; popular-domain phishing "
            "only in test_hard."
        ),
        "seed": SEED,
        "record_schema": list(URL_KEYS),
        "sampling": {
            "total": sampling.total,
            "split_shares": [list(x) for x in sampling.split_shares],
            "bucket_shares": [list(x) for x in sampling.bucket_shares],
            "group_cap": sampling.group_cap,
            "synthetic_max_share": sampling.synthetic_max_share,
            "hard_max_rows": sampling.hard_max_rows,
            "hard_group_cap": sampling.hard_group_cap,
        },
        "files": dict(files),
        "splits": {name: url_split_stats(rows) for name, rows in splits.items()},
        "surface": {
            "method": (
                "Every URL is reduced to a canonical form (no scheme, no leading www., no trailing slash on "
                "an empty path, lowercased host) and given a surface by a seeded hash of the URL, never of "
                "its label."
            ),
            "scheme_shares": [list(x) for x in URL_SCHEME_SHARES],
            "www_share_of_hosts_without_subdomain": URL_WWW_SHARE,
            "trailing_slash_share_of_empty_paths": URL_SLASH_SHARE,
            "lookup_table_accuracy": {
                name: surface_lookup_accuracy(splits["train"], splits[name]) for name in ("val", "test")
            },
            "max_lookup_table_accuracy": MAX_SURFACE_LOOKUP_ACCURACY,
        },
        "uae_slice_caps": build.selection.slice_caps,
        "cells": build.selection.cells,
        "pool_sizes": build.selection.pool_sizes,
        "heldout_entities": held,
        "pilot_domains": sorted(PILOT_OFFICIAL_DOMAINS),
        "excluded_demo_domains": sorted(build.demo_domains),
        "drops": {s: _counter_dict(c) for s, c in sorted(build.drops.items())},
        "changes": {s: _counter_dict(c) for s, c in sorted(build.changes.items())},
        "inputs": build.inputs,
        "sources": _sources_manifest(sorted(build.input_rows), used),
        "licence_note": LICENCE_STATEMENT,
    }


def write_bundle(zip_path: Path, members: Sequence[tuple[Path, str]]) -> str:
    """A deterministic zip (fixed timestamps and order); returns its SHA-256."""
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = zip_path.with_suffix(".zip.tmp")
    with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for source, arcname in members:
            info = zipfile.ZipInfo(arcname, date_time=ZIP_DATE_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            with source.open("rb") as src, archive.open(info, "w", force_zip64=True) as dst:
                shutil.copyfileobj(src, dst, 1 << 20)
    tmp.replace(zip_path)
    return common.file_sha256(zip_path) or ""


def find_drive_folder() -> Path | None:
    """The Burhan_Colab folder in the one synced Google Drive on this Mac, if there is exactly one."""
    roots = sorted(Path.home().glob("Library/CloudStorage/GoogleDrive-*/My Drive"))
    return roots[0] / DRIVE_FOLDER if len(roots) == 1 else None


# Main -------------------------------------------------------------------------------------------


def _strip_private(row: Mapping[str, Any]) -> dict[str, Any]:
    return {key: row[key] for key in MESSAGE_KEYS}


def run_messages(out_dir: Path) -> tuple[MessageBuild, dict[str, Any], dict[str, Any]]:
    synthetic_paths = sorted(SYNTHETIC_MESSAGE_DIR.glob("*.jsonl"))
    public_paths = sorted(INTERIM_MESSAGE_DIR.glob("*.jsonl"))
    if not public_paths:
        raise FileNotFoundError(f"No public message files in {common.display_path(INTERIM_MESSAGE_DIR)}")
    build = build_messages(synthetic_paths, public_paths, demo_domains=demo_lookalike_domains())
    logger.info("messages: clusters built; checking near-duplicate leaks with independent hashes")
    build.leaks = near_duplicate_leaks(build.splits)
    build.token_report = token_purity_report(build.splits["train"])
    problems = message_split_problems(
        build.splits, build.demo_rows, build.handwritten, leaks=build.leaks, token_report=build.token_report
    )
    if problems:
        raise RuntimeError("Message split invariants failed: " + "; ".join(problems[:5]))
    files = {}
    for name in SPLITS:
        rows, sha = write_jsonl(out_dir / f"{name}.jsonl", (_strip_private(r) for r in build.splits[name]))
        files[name] = {"rows": rows, "sha256": sha}
    rows, sha = write_jsonl(out_dir / "demo_checks.jsonl", build.demo_rows)
    files["demo_checks"] = {"rows": rows, "sha256": sha}
    manifest = message_manifest(build, files)
    common.write_json(out_dir / "manifest.json", manifest)
    return build, manifest, files


def run_urls(out_dir: Path, sampling: UrlSampling) -> tuple[UrlBuild, dict[str, Any]]:
    paths = url_input_files()
    if not paths:
        raise FileNotFoundError(f"No URL files in {common.display_path(INTERIM_URL_DIR)}")
    build = build_urls(paths, sampling=sampling, demo_domains=demo_lookalike_domains())
    problems = url_split_problems(build.selection.splits)
    for name in ("val", "test"):
        accuracy = surface_lookup_accuracy(build.selection.splits["train"], build.selection.splits[name])
        if accuracy is not None and accuracy > MAX_SURFACE_LOOKUP_ACCURACY:
            problems.append(f"surface lookup table reaches {accuracy} accuracy on {name}")
    if problems:
        raise RuntimeError("URL split invariants failed: " + "; ".join(problems[:5]))
    files = {}
    for name, rows in build.selection.splits.items():
        count, sha = write_jsonl(out_dir / f"{name}.jsonl", (r.record() for r in rows))
        files[name] = {"rows": count, "sha256": sha}
    count, sha = write_jsonl(out_dir / "demo_checks.jsonl", url_demo_rows(build.demo_domains))
    files["demo_checks"] = {"rows": count, "sha256": sha}
    manifest = url_manifest(build, files, sampling)
    common.write_json(out_dir / "manifest.json", manifest)
    return build, manifest


def _check_no_dashes(paths: Iterable[Path]) -> None:
    for path in paths:
        if not path.exists() or path.suffix not in (".jsonl", ".json", ".md"):
            continue
        with path.open(encoding="utf-8") as handle:
            for line_no, line in enumerate(handle, start=1):
                if "\u2014" in line or "\u2013" in line:
                    raise RuntimeError(f"{common.display_path(path)} line {line_no} has an em or en dash")


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--only", choices=("all", "messages", "urls"), default="all")
    parser.add_argument("--url-total", type=int, default=UrlSampling.total)
    parser.add_argument("--no-drive", action="store_true", help="Do not copy the bundle to Google Drive.")
    parser.add_argument("--drive-dir", type=Path, help="Folder for the bundle copy (default: auto-detect).")
    parser.add_argument("--no-audit", action="store_true", help="Skip the tracked-slice probe models.")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")

    msg_build = msg_manifest = url_build = url_man = None
    msg_dir, url_dir = PROCESSED_DIR / "messages", PROCESSED_DIR / "urls"
    if args.only in ("all", "messages"):
        msg_build, msg_manifest, _ = run_messages(msg_dir)
        for name in SPLITS:
            s = msg_manifest["splits"][name]
            logger.info(
                "messages %s: %d rows, %d label 1, %d synthetic",
                name,
                s["rows"],
                s["positives"],
                s["synthetic"],
            )
    if args.only in ("all", "urls"):
        sampling = UrlSampling(total=args.url_total)
        url_build, url_man = run_urls(url_dir, sampling)
        for name, s in url_man["splits"].items():
            logger.info("urls %s: %d rows, %d label 1", name, s["rows"], s["positives"])
    if not args.no_audit:
        from burhan_engine.training import dataset_audit

        if msg_build is not None and msg_manifest is not None:
            logger.info("Auditing the message splits (tracked slices)")
            msg_build.audit = dataset_audit.message_tracked_slices(
                msg_build.splits,
                msg_build.handwritten,
                msg_build.family_split,
                msg_build.demo_rows,
                sorted(TEST_ONLY_SOURCES),
            )
            msg_manifest["tracked_slices"] = msg_build.audit
            common.write_json(msg_dir / "manifest.json", msg_manifest)
        if url_build is not None and url_man is not None:
            logger.info("Auditing the URL splits (tracked slices)")
            url_man["tracked_slices"] = dataset_audit.url_tracked_slices(url_build.selection.splits)
            spread = url_man["tracked_slices"]["surface_counterfactual"]["spread_points"]
            if spread is not None and spread >= MAX_SURFACE_SPREAD_POINTS:
                raise RuntimeError(f"Benign hosts flagged vary by {spread} points across URL surfaces")
            common.write_json(url_dir / "manifest.json", url_man)

    written = write_cards(CARDS_DIR, msg_build, msg_manifest, url_build, url_man)
    if msg_build is not None and msg_manifest is not None:
        members = [(msg_dir / f"{n}.jsonl", f"{BUNDLE_FOLDER}/{n}.jsonl") for n in (*SPLITS, "demo_checks")]
        members += [
            (msg_dir / "manifest.json", f"{BUNDLE_FOLDER}/manifest.json"),
            (CARDS_DIR / "messages_v1.md", f"{BUNDLE_FOLDER}/messages_v1.md"),
        ]
        zip_path = PROCESSED_DIR / BUNDLE_NAME
        sha = write_bundle(zip_path, members)
        drive_dir = None if args.no_drive else (args.drive_dir or find_drive_folder())
        drive_copy = None
        if drive_dir is not None:
            drive_dir.mkdir(parents=True, exist_ok=True)
            target = drive_dir / BUNDLE_NAME
            shutil.copyfile(zip_path, target)
            if common.file_sha256(target) != sha:
                raise RuntimeError("The Google Drive copy of the bundle does not match the local zip")
            # Never record the absolute Drive path: it holds the owner's account name.
            drive_copy = f"{drive_dir.name}/{BUNDLE_NAME}"
            if args.drive_dir is None:
                drive_copy = f"Google Drive: My Drive/{drive_copy}"
            logger.info("Copied the bundle to %s", drive_copy)
        # Added after zipping, so the manifest inside the zip cannot carry its own zip's hash.
        msg_manifest["bundle"] = {
            "file": common.display_path(zip_path),
            "sha256": sha,
            "bytes": zip_path.stat().st_size,
            "members": [arc for _, arc in members],
            "drive_copy": drive_copy,
            "note": "The manifest inside the zip is identical except for this bundle entry.",
        }
        common.write_json(msg_dir / "manifest.json", msg_manifest)
        logger.info("Bundle %s sha256 %s", common.display_path(zip_path), sha)
    outputs = list(written)
    for directory in (msg_dir, url_dir):
        outputs += sorted(directory.glob("*.json*")) if directory.exists() else []
    _check_no_dashes(outputs)
    logger.info("Wrote %d dataset cards to %s", len(written), common.display_path(CARDS_DIR))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
