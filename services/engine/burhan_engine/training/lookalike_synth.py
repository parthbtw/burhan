"""Deterministic look-alike domain generator and synthetic URL builder for the link model.

generate(domain, limit) returns look-alike candidates of an official registrable domain, each paired
with the fuzzer that produced it. Candidates are interleaved round-robin across fuzzers, so any prefix
of the list is balanced. The output is strings only: nothing here resolves, fetches, or visits a
candidate.

Typo-style fuzzers never emit a candidate inside a restricted suffix (gov.ae, ac.ae, .abudhabi, and so
on), because nobody outside government can register there. For those domains the typo is placed on an
open suffix instead (dubaipolise.ae, dubaipolise.com), which is what real impersonation looks like.

Run as a module to rebuild the URL training files from the official catalogue (the optional benign
list drops look-alikes that are really popular unrelated sites, such as space.com):

    uv run python -m burhan_engine.training.lookalike_synth \\
        --catalog ../../data/interim/meta/uae_official_catalog.json --out-dir ../../data/interim/urls \\
        --known-benign ../../data/interim/urls/public_tranco.jsonl
"""

from __future__ import annotations

import argparse
import json
import random
import re
import string
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

import idna
import tldextract

FUZZERS: tuple[str, ...] = (
    "omission",
    "repetition",
    "transposition",
    "replacement",
    "insertion",
    "homoglyph",
    "idn_homoglyph",
    "hyphenation",
    "tld_swap",
    "gov_affix",
    "combosquat",
    "transliteration",
    "subdomain_abuse",
)

# Look-alikes used by the live demo. They must never appear in training data.
RESERVED_DEMO_DOMAINS = frozenset("fujairah-refund.com fujairah-fees.net fujairahpay.com".split())

SWAP_TLDS = tuple("com net org info xyz online site top co".split())
COMBO_TLDS = tuple("com net ae online site info xyz top org co".split())
COMBO_KEYWORDS = tuple(
    "refund pay payment fees fine fines portal services eservices secure verify gov uae ae finance"
    " login update".split()
)
# Attacker-owned base domains for subdomain abuse are built per official domain from these words, so
# the same base rarely appears under two different official domains (no leakage across groups).
CANONICAL_ATTACKER_BASE = "secure-pay.xyz"
ATTACKER_WORDS = tuple(
    "secure verify gov account auth claim refund pay portal eservices update online my uae service login"
    " web app citizen official".split()
)
ATTACKER_TAILS = tuple(
    "pay portal center gateway login session now check services hub desk online access help info point zone"
    " net link web".split()
)
ATTACKER_TLDS = tuple("xyz top online site info cc live click shop icu com net buzz".split())
ABUSE_BASES_PER_DOMAIN = 11
ABUSE_TAILS_PER_DOMAIN = 6

# Suffixes only government, academic, or the emirate itself can register under.
_RESTRICTED_SUBSTITUTES: dict[str, tuple[str, ...]] = {
    "gov.ae": ("ae", "com"),
    "ac.ae": ("ae", "com"),
    "sch.ae": ("ae", "com"),
    "mil.ae": ("ae", "com"),
    "abudhabi": ("ae", "com"),
    "dubai": ("ae", "com"),
    "edu": ("com", "org"),
}

# QWERTY neighbours (letters and digits only, so candidates stay valid hostnames).
_ADJACENT = {
    "1": "2q", "2": "3wq1", "3": "4ew2", "4": "5re3", "5": "6tr4",
    "6": "7yt5", "7": "8uy6", "8": "9iu7", "9": "0oi8", "0": "po9",
    "q": "12wa", "w": "3esaq2", "e": "4rdsw3", "r": "5tfde4", "t": "6ygfr5",
    "y": "7uhgt6", "u": "8ijhy7", "i": "9okju8", "o": "0plki9", "p": "lo0",
    "a": "qwsz", "s": "edxzaw", "d": "rfcxse", "f": "tgvcdr", "g": "yhbvft",
    "h": "ujnbgy", "j": "ikmnhu", "k": "olmji", "l": "kop",
    "z": "asx", "x": "zsdc", "c": "xdfv", "v": "cfgb", "b": "vghn", "n": "bhjm", "m": "njk",
}  # fmt: skip

_LATIN_HOMOGLYPHS = {
    "m": ("rn", "nn"),
    "w": ("vv",),
    "l": ("1", "i"),
    "i": ("1", "l"),
    "o": ("0",),
    "0": ("o",),
    "1": ("l",),
    "d": ("cl",),
    "rn": ("m",),
    "vv": ("w",),
    "cl": ("d",),
}

# Cyrillic letters that render like Latin ones (mixed-script IDN attacks), as code points.
_CYRILLIC = {
    "a": chr(0x0430), "c": chr(0x0441), "e": chr(0x0435), "o": chr(0x043E), "p": chr(0x0440),
    "x": chr(0x0445), "y": chr(0x0443), "i": chr(0x0456), "j": chr(0x0458), "s": chr(0x0455),
    "h": chr(0x04BB), "d": chr(0x0501), "q": chr(0x051B), "w": chr(0x051D), "l": chr(0x04CF),
}  # fmt: skip

# Common romanisations of Arabic place and state names.
_TRANSLITERATIONS = {
    name: tuple(variants.split())
    for name, variants in {
        "fujairah": "fujeirah fujaira fujayrah fujeira fujaerah fujaireh alfujairah fudjairah",
        "abudhabi": "abudabi abuzabi abudhaby abuthabi abudhabe",
        "dubai": "dubay dubei dubaai dobai dubayy",
        "sharjah": "sharja shariqah sharjeh sharijah alsharjah",
        "ajman": "ajmaan agman adjman ujman",
        "ummalquwain": "ummalqaiwain umalquwain ummalqiwain ummulquwain",
        "rasalkhaimah": "raskhaimah rasalkhaima rasalkhaymah rasulkhaimah",
        "alain": "alein alayn alaain",
        "emirates": "emarates emirats imarat emarat",
    }.items()
}

# Labels this short (mof, rta, dm) skip the fuzzers that would mostly land on unrelated real domains.
SHORT_LABEL = 3

_LABEL_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
_EXTRACT = tldextract.TLDExtract(cache_dir=None, suffix_list_urls=())


def split_domain(domain: str) -> tuple[str, str]:
    """Split a registrable domain into (label, public suffix) with the bundled suffix list."""
    parts = _EXTRACT(domain)
    if not parts.domain or not parts.suffix or parts.subdomain:
        raise ValueError(f"expected a registrable domain, got {domain!r}")
    return parts.domain, parts.suffix


def registrable(host: str) -> str:
    """Registrable domain of any hostname (empty string when it has none)."""
    parts = _EXTRACT(host)
    return f"{parts.domain}.{parts.suffix}" if parts.domain and parts.suffix else ""


def is_valid_hostname(host: str) -> bool:
    if not host or len(host) > 253:
        return False
    for label in host.split("."):
        if not _LABEL_RE.match(label):
            return False
        if label[2:4] == "--" and not label.startswith("xn--"):
            return False
    return True


def _dedupe(items: Iterable[str]) -> list[str]:
    return list(dict.fromkeys(items))


def _omission(label: str) -> list[str]:
    if len(label) <= SHORT_LABEL:
        return []
    return _dedupe(label[:i] + label[i + 1 :] for i in range(len(label)))


def _repetition(label: str) -> list[str]:
    if len(label) <= SHORT_LABEL:
        return []
    return _dedupe(label[:i] + c + label[i:] for i, c in enumerate(label) if c.isalnum())


def _transposition(label: str) -> list[str]:
    if len(label) <= SHORT_LABEL:
        return []
    return _dedupe(
        label[:i] + label[i + 1] + label[i] + label[i + 2 :]
        for i in range(len(label) - 1)
        if label[i] != label[i + 1]
    )


def _replacement(label: str) -> list[str]:
    if len(label) <= SHORT_LABEL:
        return []
    return _dedupe(label[:i] + k + label[i + 1 :] for i, c in enumerate(label) for k in _ADJACENT.get(c, ""))


def _insertion(label: str) -> list[str]:
    if len(label) <= SHORT_LABEL:
        return []
    out = []
    for i in range(1, len(label) - 1):
        for k in _ADJACENT.get(label[i], ""):
            out.append(label[:i] + k + label[i:])
            out.append(label[: i + 1] + k + label[i + 1 :])
    return _dedupe(out)


def _homoglyph(label: str) -> list[str]:
    if len(label) < 3:
        return []
    out = []
    for source, targets in _LATIN_HOMOGLYPHS.items():
        start = label.find(source)
        while start != -1:
            for target in targets:
                out.append(label[:start] + target + label[start + len(source) :])
            start = label.find(source, start + 1)
    return _dedupe(out)


def _idn_homoglyph(label: str) -> list[str]:
    if len(label) < 3:
        return []
    out = []
    for i, c in enumerate(label):
        if c in _CYRILLIC:
            try:
                out.append(idna.alabel(label[:i] + _CYRILLIC[c] + label[i + 1 :]).decode("ascii"))
            except idna.IDNAError:
                continue
    return _dedupe(out)


def _hyphenation(label: str) -> list[str]:
    if len(label) < 5:
        return []
    return _dedupe(
        label[:i] + "-" + label[i:] for i in range(1, len(label)) if label[i - 1] != "-" and label[i] != "-"
    )


def _transliteration(label: str) -> list[str]:
    out = []
    for name, variants in _TRANSLITERATIONS.items():
        if name in label:
            out.extend(label.replace(name, variant, 1) for variant in variants)
    return _dedupe(out)


def _on_suffix(variants: list[str], suffix: str) -> list[str]:
    """Attach label variants to the suffix, moving restricted suffixes to open ones."""
    substitutes = _RESTRICTED_SUBSTITUTES.get(suffix)
    if not substitutes:
        return [f"{v}.{suffix}" for v in variants]
    return [f"{v}.{substitutes[i % len(substitutes)]}" for i, v in enumerate(variants)]


def _tld_swap(label: str, suffix: str) -> list[str]:
    # A two or three letter acronym on another TLD (mof.com, dm.net) is almost always an unrelated
    # real site, so short labels only get the forms that still carry the UAE context.
    short = len(label) <= SHORT_LABEL
    out = [] if short else [f"{label}.{t}" for t in SWAP_TLDS if t != suffix]
    out.append(f"{label}-ae.com")
    if not short and suffix != "ae" and not suffix.endswith(".ae"):
        out.append(f"{label}.ae")
    if suffix in _RESTRICTED_SUBSTITUTES:
        out += ([] if short else [f"{label}.ae"]) + [f"{label}-gov.ae", f"{label}-gov-ae.com"]
    return _dedupe(out)


def _gov_affix(label: str) -> list[str]:
    return [
        f"gov-{label}.com",
        f"{label}gov.com",
        f"{label}-gov.com",
        f"gov{label}.com",
        f"egov-{label}.com",
        f"{label}-egov.com",
        f"gov-{label}.net",
        f"{label}gov.net",
        f"{label}-gov.ae",
        f"{label}gov.ae",
        f"uaegov-{label}.com",
        f"{label}-uaegov.com",
        f"gov-{label}.online",
        f"{label}-gov.site",
    ]


def _combosquat(label: str) -> list[str]:
    out = []
    n = len(COMBO_TLDS)
    for i, keyword in enumerate(COMBO_KEYWORDS):
        forms = (f"{label}-{keyword}", f"{label}{keyword}", f"{keyword}-{label}")
        out += [f"{form}.{COMBO_TLDS[(i * 3 + j) % n]}" for j, form in enumerate(forms)]
    for i, keyword in enumerate(COMBO_KEYWORDS):
        second = COMBO_KEYWORDS[(i + 5) % len(COMBO_KEYWORDS)]
        if second != keyword:
            out.append(f"{label}-{keyword}-{second}.{COMBO_TLDS[(i + 1) % n]}")
    return _dedupe(out)


def _subdomain_abuse(domain: str) -> list[str]:
    """The official domain as a subdomain of an attacker domain, in two shapes.

    fujairah.ae.secure-pay.xyz (whole domain on the left) and fujairah.ae-verify.top (the official
    name runs into the attacker label, so a quick read still sees fujairah.ae).
    """
    rng = random.Random(f"{domain}|subdomain_abuse")
    bases = [CANONICAL_ATTACKER_BASE]
    while len(bases) < ABUSE_BASES_PER_DOMAIN + 1:
        word, tail = rng.choice(ATTACKER_WORDS), rng.choice(ATTACKER_TAILS)
        base = f"{word}-{tail}.{rng.choice(ATTACKER_TLDS)}"
        if word != tail and base not in bases:
            bases.append(base)
    out = [f"{domain}.{base}" for base in bases]
    while len(out) < len(bases) + ABUSE_TAILS_PER_DOMAIN:
        tail = rng.choice(ATTACKER_WORDS)
        if rng.random() < 0.5:
            tail += "-" + rng.choice(ATTACKER_TAILS)
        host = f"{domain}-{tail}.{rng.choice(ATTACKER_TLDS)}"
        if host not in out:
            out.append(host)
    return out


def candidates_by_fuzzer(domain: str) -> dict[str, list[str]]:
    """Every raw candidate per fuzzer, before validation and cross-fuzzer de-duplication."""
    label, suffix = split_domain(domain)
    return {
        "omission": _on_suffix(_omission(label), suffix),
        "repetition": _on_suffix(_repetition(label), suffix),
        "transposition": _on_suffix(_transposition(label), suffix),
        "replacement": _on_suffix(_replacement(label), suffix),
        "insertion": _on_suffix(_insertion(label), suffix),
        "homoglyph": _on_suffix(_homoglyph(label), suffix),
        "idn_homoglyph": _on_suffix(_idn_homoglyph(label), suffix),
        "hyphenation": _on_suffix(_hyphenation(label), suffix),
        "tld_swap": _tld_swap(label, suffix),
        "gov_affix": _gov_affix(label),
        "combosquat": _combosquat(label),
        "transliteration": _on_suffix(_transliteration(label), suffix),
        "subdomain_abuse": _subdomain_abuse(domain),
    }


def generate(domain: str, limit: int | None = None) -> list[tuple[str, str]]:
    """Look-alike candidates of an official registrable domain as (candidate, fuzzer) pairs.

    Each candidate appears once, credited to the first fuzzer in FUZZERS that produced it. Within a
    fuzzer the order is a shuffle seeded by the domain, and the fuzzers are interleaved round-robin,
    so the result is the same on every run and any prefix covers every applicable fuzzer.
    """
    domain = domain.strip().lower().rstrip(".")
    raw = candidates_by_fuzzer(domain)
    seen = {domain}
    queues: list[tuple[str, list[str]]] = []
    for fuzzer in FUZZERS:
        items = []
        for host in raw[fuzzer]:
            if host not in seen and is_valid_hostname(host):
                seen.add(host)
                items.append(host)
        random.Random(f"{domain}|{fuzzer}").shuffle(items)
        if items:
            queues.append((fuzzer, items))

    result: list[tuple[str, str]] = []
    depth = 0
    while queues and (limit is None or len(result) < limit):
        remaining = []
        for fuzzer, items in queues:
            if depth < len(items):
                result.append((items[depth], fuzzer))
                if limit is not None and len(result) >= limit:
                    return result
                remaining.append((fuzzer, items))
        queues = remaining
        depth += 1
    return result


# Synthetic dataset builder: phishing-style URLs on look-alikes, plus benign official URLs.


@dataclass(frozen=True)
class OfficialDomain:
    domain: str
    brand: str
    sector: str


def _table(text: str) -> dict[str, tuple[str, ...]]:
    """Parse lines of 'key: item item ...' (items never contain spaces); a repeated key extends its list."""
    out: dict[str, tuple[str, ...]] = {}
    for line in text.strip().splitlines():
        key, _, items = line.partition(":")
        out[key.strip()] = out.get(key.strip(), ()) + tuple(items.split())
    return out


_GENERIC_PHISH_PATHS = tuple(
    """
    / /?ref={ref} /claim /claim?ref={ref} /refund /refund?ref={ref} /refund/claim?amount={amount}&ref={ref}
    /pay /pay?inv={inv} /pay/fines /pay/fines?ref={ref} /login /login.php /login?session={tok}
    /verify-account /verify-account?id={n} /verify /account/verify?token={tok} /update /update-details
    /secure/login /secure/payment?order={n} /eservices/payment /portal/login.php /index.php?id={n}
    /index.html /{lang}/refund /{lang}/claim-refund /{lang}/pay /otp /otp/verify?sid={sid} /card/confirm
    /confirm?token={tok} /billing/update /uaepass/login /uaepass/auth?redirect=/pay
    /wp-content/plugins/{slug}/pay.html /wp-includes/{slug}/login/index.php /.well-known/{slug}/verify.html
    /~{slug}/index.html /{slug}/pay.html /{slug}/{lang}/index.php /gov/ae/refund?amount={amount}&ref={ref}
    /s/{sid} /r/{sid} /payment/checkout?amount={amount}&currency=AED /notice?case={case} /fee/{ref}
    /settle?due={amount} /receipt?inv={inv} /#/login /app/#/payment /session/{tok}/confirm
    """.split()
)

_SECTOR_PHISH_PATHS = _table(
    """
    finance: /fee-refund /fee-refund/claim?ref={ref} /fees/pay?inv={inv} /finance/refund-request
    finance: /government-fees/settle /{lang}/finance/refund?case={case} /treasury/refund?amount={amount}
    tax: /vat-refund /vat-refund?trn={trn} /tax-refund/claim /excise/penalty/pay?trn={trn}
    tax: /corporate-tax/registration/verify /tax/refund-status?trn={trn}
    police: /traffic-fines /traffic-fines/pay?plate={plate} /fines/discount?plate={plate}
    police: /violations/pay?ref={ref} /police-clearance/apply /blackpoints/check
    transport: /salik/recharge /salik/topup?plate={plate} /parking/fine?ref={ref} /nol/topup
    transport: /vehicle/renewal/pay /toll/unpaid?plate={plate} /fines/pay?plate={plate}
    immigration: /visa/renew /visa/renewal/pay?app={n} /emirates-id/update /emirates-id/renew
    immigration: /overstay-fine/pay?ref={ref} /residency/verify
    labour: /work-permit/renew /wps/salary-claim?ref={ref} /labour-card/update /job-offer/accept?id={n}
    post: /track?awb={awb} /tracking?id={awb} /redelivery /redelivery/schedule?awb={awb}
    post: /customs-fee/pay?awb={awb} /parcel/held?awb={awb}
    utility: /bill/pay?account={n} /disconnection-notice /refund-deposit?account={n} /meter/update
    utility: /bill/overdue?account={n}
    health: /insurance/renew /health-card/renew /vaccination/certificate /appointment/confirm?id={n}
    education: /scholarship/apply /fees/pay?student={n} /grant/claim /certificate/attestation/pay
    bank: /online-banking/login /ib/login.aspx /card/unblock /card/reactivate?card={n} /kyc/update
    bank: /otp/verify?sid={sid} /secure/3ds?txn={n} /account/suspended /rewards/redeem
    telecom: /bill/pay?msisdn={n} /points/redeem /rewards/claim?id={n} /sim/verify /eid/update
    telecom: /prize/claim?ref={ref}
    customs: /customs/clearance?awb={awb} /customs-duty/pay?ref={ref} /shipment/release?awb={awb}
    housing: /housing-loan/approve?case={case} /ejari/renew /grant/claim?ref={ref}
    justice: /case/{case} /court-fees/pay?case={case} /summons?case={case}
    social: /support/claim?ref={ref} /benefit/claim /aid/register
    pension: /pension/update /pension/claim?ref={ref}
    economy: /license/renew /trade-license/renew?license={n} /license/penalty/pay
    municipality: /fines/pay?ref={ref} /permit/renew /inspection/fine?ref={ref}
    identity: /uaepass/login /uaepass/verify-identity /account/reactivate
    """
)

_GENERIC_OFFICIAL_PATHS = tuple(
    """
    / /en /ar /en/home /en/about-us /ar/about-us /en/services /ar/services /en/eservices
    /en/media-centre/news /en/media-centre/news/{slug}-{n} /en/contact-us /ar/contact-us /en/careers
    /en/open-data /en/privacy-policy /en/terms-and-conditions /en/faq /en/pages/default.aspx
    /ar/Pages/default.aspx /en/information-and-services /en/services/{service} /ar/services/{service}
    /{lang}/services/{service}?type=individuals /{lang}/Pages/{service}.aspx /en/search?q={service}
    /en/accessibility /en/customer-happiness-centres /en/digital-participation /en/announcements
    /en/publications /en/laws-and-regulations /en/sitemap /en/events /en/services?lang={lang}
    """.split()
)

_SECTOR_SERVICES = _table(
    """
    finance: government-fees federal-budget pay-government-fees refund-of-fees e-dirham
    finance: financial-statements procurement fee-refund-request
    tax: vat-refund-for-tourists vat-registration corporate-tax excise-tax tax-refund emaratax-login
    tax: tax-registration-number-verification
    police: traffic-fines-payment report-a-crime police-clearance-certificate lost-items fines-inquiry
    police: traffic-accident-report
    transport: pay-fines salik nol-card vehicle-licensing driving-licence-renewal parking
    transport: fines-inquiry-and-payment
    immigration: visa-services emirates-id-renewal residency-renewal entry-permits pay-fines
    immigration: track-application
    labour: work-permits wage-protection-system labour-complaints domestic-workers emiratisation
    post: track-and-trace redelivery customs-clearance po-box-renewal shipping-rates
    utility: pay-bill new-connection move-in-move-out refund-of-deposit report-an-outage
    health: health-insurance medical-fitness find-a-doctor health-card-renewal vaccination
    education: school-registration scholarships certificate-attestation equivalency school-fees
    bank: personal/cards personal/accounts online-banking help/contact-us promotions personal/loans
    bank: security-awareness
    telecom: consumer/mobile/plans support/pay-bill rewards consumer/internet store-locator
    telecom: support/fraud-awareness
    customs: customs-declaration pay-customs-duties clearance-services tariff-search
    housing: housing-loans housing-grants ejari property-registration
    justice: case-inquiry court-fees e-litigation notary-public legal-translation
    social: social-support apply-for-assistance family-services volunteering
    pension: pension-calculator registration contributions end-of-service
    economy: trade-licence business-registration consumer-protection license-renewal
    municipality: building-permits pay-fines inspection-services public-health land-services
    identity: create-account upgrade-account faq digital-signature
    """
)

_BENIGN_SUBDOMAINS = ("eservices.", "services.", "portal.", "smartservices.", "apps.", "my.", "online.")
_PHISH_SUBDOMAINS = ("secure.", "pay.", "portal.", "login.", "my.", "eservices.", "account.", "online.")
_AMOUNTS = ("150", "200", "250", "350", "420", "500", "750", "1250", "350.00", "99.50")
_GENERIC_SERVICES = ("eservices", "news", "events", "open-data", "procurement", "careers", "contact-us")


def _digits(rng: random.Random, low: int, high: int) -> str:
    return "".join(rng.choice(string.digits) for _ in range(rng.randint(low, high)))


def _fillers(rng: random.Random, slug: str, sector: str) -> dict[str, Callable[[], str]]:
    alnum = string.ascii_letters + string.digits
    return {
        "ref": lambda: rng.choice(("REF", "RF", "TX", "AE", "CL", "R")) + _digits(rng, 6, 9),
        "n": lambda: _digits(rng, 5, 10),
        "amount": lambda: rng.choice(_AMOUNTS),
        "tok": lambda: "".join(rng.choice("0123456789abcdef") for _ in range(rng.randint(16, 40))),
        "inv": lambda: "INV" + _digits(rng, 6, 8),
        "awb": lambda: rng.choice(("RR", "RA", "EE", "CP", "LX")) + _digits(rng, 9, 9) + "AE",
        "plate": lambda: rng.choice(string.ascii_uppercase) + _digits(rng, 4, 5),
        "trn": lambda: "100" + _digits(rng, 12, 12),
        "lang": lambda: rng.choice(("en", "ar")),
        "slug": lambda: rng.choice((slug, slug, "gov", "uae", "secure", "verify", "pay")),
        "case": lambda: "C" + _digits(rng, 6, 8),
        "sid": lambda: "".join(rng.choice(alnum) for _ in range(rng.randint(6, 8))),
        "service": lambda: rng.choice(_SECTOR_SERVICES.get(sector, _GENERIC_SERVICES)),
    }


def _fill(template: str, fillers: dict[str, Callable[[], str]]) -> str:
    return re.sub(r"\{(\w+)\}", lambda m: fillers[m.group(1)](), template)


def phishing_url(host: str, fuzzer: str, sector: str, slug: str, rng: random.Random) -> str:
    scheme = "https://" if rng.random() < 0.75 else "http://"
    prefix = ""
    if fuzzer != "subdomain_abuse":
        roll = rng.random()
        if roll < 0.2:
            prefix = "www."
        elif roll < 0.5:
            prefix = rng.choice(_PHISH_SUBDOMAINS)
    sector_paths = _SECTOR_PHISH_PATHS.get(sector)
    pool = sector_paths if sector_paths and rng.random() < 0.6 else _GENERIC_PHISH_PATHS
    return scheme + prefix + host + _fill(rng.choice(pool), _fillers(rng, slug, sector))


def official_url(domain: str, sector: str, slug: str, rng: random.Random) -> str:
    roll = rng.random()
    if roll < 0.55:
        prefix = "www."
    elif roll < 0.75:
        prefix = ""
    else:
        prefix = rng.choice(_BENIGN_SUBDOMAINS)
    scheme = "https://" if rng.random() < 0.95 else "http://"
    return scheme + prefix + domain + _fill(rng.choice(_GENERIC_OFFICIAL_PATHS), _fillers(rng, slug, sector))


def build_official_rows(officials: list[OfficialDomain], paths_per_domain: int, seed: str) -> list[dict]:
    """Label 0 rows: each official domain, then plausible service URLs on the real domain."""
    rows = [
        {
            "url": o.domain,
            "label": 0,
            "source": "uae_official",
            "synthetic": False,
            "group": o.domain,
            "kind": "domain",
            "target_brand": o.brand,
        }
        for o in officials
    ]
    for o in officials:
        rng = random.Random(f"{seed}|official|{o.domain}")
        slug = split_domain(o.domain)[0]
        urls: dict[str, None] = {}
        for _ in range(paths_per_domain * 20):
            if len(urls) >= paths_per_domain:
                break
            urls.setdefault(official_url(o.domain, o.sector, slug, rng))
        rows += [
            {
                "url": url,
                "label": 0,
                "source": "uae_official_paths",
                "synthetic": True,
                "group": o.domain,
                "kind": "url",
                "target_brand": o.brand,
            }
            for url in urls
        ]
    return rows


def build_lookalike_rows(
    officials: list[OfficialDomain],
    domains_per_entity: int,
    urls_per_entity: int,
    seed: str,
    known_benign: frozenset[str] = frozenset(),
) -> list[dict]:
    """Label 1 rows: bare look-alike hosts and phishing-style URLs on them, balanced per official domain.

    Dropped: candidates whose registrable domain is official, reserved for the demo, or in
    known_benign (for example a popularity list, so real sites such as space.com are never labelled
    phishing). A registrable domain used for one official domain is never reused for another, so a
    split by group keeps every look-alike on one side.
    """
    blocked = {o.domain for o in officials} | RESERVED_DEMO_DOMAINS | known_benign
    taken: set[str] = set()
    rows: list[dict] = []
    for o in officials:
        slug = split_domain(o.domain)[0]
        candidates = []
        for host, fuzzer in generate(o.domain):
            reg = registrable(host)
            if reg and reg not in taken and reg not in blocked and host not in known_benign:
                candidates.append((host, fuzzer, reg))
        if not candidates:
            continue
        mine: set[str] = set()
        for host, _fuzzer, reg in candidates[:domains_per_entity]:
            mine.add(reg)
            rows.append(_lookalike_row(host, "domain", o))
        rng = random.Random(f"{seed}|lookalike|{o.domain}")
        urls: set[str] = set()
        attempts = 0
        while len(urls) < urls_per_entity and attempts < urls_per_entity * 20:
            host, fuzzer, reg = candidates[attempts % len(candidates)]
            attempts += 1
            url = phishing_url(host, fuzzer, o.sector, slug, rng)
            if url in urls:
                continue
            urls.add(url)
            mine.add(reg)
            rows.append(_lookalike_row(url, "url", o))
        taken |= mine
    return rows


def _lookalike_row(value: str, kind: str, official: OfficialDomain) -> dict:
    return {
        "url": value,
        "label": 1,
        "source": "synthetic_lookalike",
        "synthetic": True,
        "group": official.domain,
        "kind": kind,
        "target_brand": official.brand,
    }


def load_catalog(path: Path) -> list[OfficialDomain]:
    data = json.loads(path.read_text(encoding="utf-8"))
    entries = sorted((e for e in data["entries"] if e.get("dns_verified")), key=lambda e: e["domain"])
    return [OfficialDomain(e["domain"], e["target_brand"], e["sector"]) for e in entries]


def load_known_benign(paths: Iterable[Path]) -> frozenset[str]:
    """Hosts and registrable domains from benign lists: JSONL rows with label 0, or one domain per line."""
    out: set[str] = set()
    for path in paths:
        with path.open(encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                if line.startswith("{"):
                    try:
                        row = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    if row.get("label") != 0:
                        continue
                    line = str(row["url"])
                try:
                    host = (urlsplit(line).hostname or "") if "://" in line else line.split("/")[0]
                except ValueError:
                    continue
                host = host.lower().rstrip(".")
                if host:
                    out.add(host)
                    out.add(registrable(host))
    out.discard("")
    return frozenset(out)


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        for row in rows:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Build the UAE official and synthetic look-alike URL files.")
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--domains-per-entity", type=int, default=50)
    parser.add_argument("--urls-per-entity", type=int, default=100)
    parser.add_argument("--official-paths", type=int, default=12)
    parser.add_argument("--seed", default="burhan-lookalike-v1")
    parser.add_argument(
        "--known-benign",
        type=Path,
        action="append",
        default=[],
        help="benign domain list (JSONL with label 0, or one domain per line); look-alikes on it are dropped",
    )
    args = parser.parse_args(argv)

    officials = load_catalog(args.catalog)
    known_benign = load_known_benign(args.known_benign)
    official_rows = build_official_rows(officials, args.official_paths, args.seed)
    lookalike_rows = build_lookalike_rows(
        officials, args.domains_per_entity, args.urls_per_entity, args.seed, known_benign
    )
    write_jsonl(args.out_dir / "uae_official.jsonl", official_rows)
    write_jsonl(args.out_dir / "synthetic_lookalike.jsonl", lookalike_rows)
    print(f"known benign hosts loaded: {len(known_benign)}")
    print(f"official domains: {len(officials)}")
    print(f"uae_official.jsonl rows: {len(official_rows)}")
    print(f"synthetic_lookalike.jsonl rows: {len(lookalike_rows)}")


if __name__ == "__main__":
    main()
