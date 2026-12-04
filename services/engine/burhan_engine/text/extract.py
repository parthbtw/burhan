"""Indicator extraction.

Ported from the web stand-in (apps/web/lib/demo/analyzer.ts) so both sides read a message the
same way: links (also obfuscated forms such as hxxp and [.]), registrable domains, emails, UAE
phone numbers in E.164, IBANs with the mod 97 check, amounts, and Burhan Seal codes. Every span
points at the ORIGINAL text.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

import tldextract

from burhan_engine.text.normalize import (
    NormalizedText,
    Span,
    detect_language,
    fold_for_matching,
    normalize_with_offsets,
    to_original_span,
)

# Offline: the Public Suffix List snapshot bundled with tldextract, no cache files written.
_EXTRACT = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None)

_GENERIC_TLDS = (
    "com net org info biz xyz top online site shop app dev io co me live club vip link "
    "click store tech pro cc tv gov edu int mil name mobi asia cloud page icu cfd sbs buzz "
    "work support help services finance pay bank money loan email world today life ltd "
    "group center website space fun press digital agency zone one "
    # Reserved names that can never be registered. Demo data uses them for fictional sites.
    "example test invalid"
)
_COUNTRY_TLDS = (
    "ae sa qa om kw bh eg jo lb iq ye sy ps ma dz tn ly sd uk us ca au nz in pk bd lk np "
    "cn jp kr hk tw sg my th vn ph id de fr it es pt nl be ch at se no dk fi ie pl cz sk "
    "hu ro bg gr tr ru ua by kz ir il za ng ke gh et tz ug br ar mx cl pe ve eu ws to gl "
    "gg im is li lu lv lt ee si hr rs ba mk al md ge am az uz tk ml ga cf gq pw su la ai "
    "ac sh st fm nu cx bz vc ag sc mu so"
)
KNOWN_TLDS = frozenset(f"{_GENERIC_TLDS} {_COUNTRY_TLDS}".split())
RISKY_TLDS = frozenset("xyz top click icu cfd sbs buzz online site live shop vip tk ml ga cf gq pw".split())
SHORTENER_DOMAINS = frozenset(
    "bit.ly tinyurl.com t.co goo.gl is.gd cutt.ly rb.gy ow.ly rebrand.ly shorturl.at tiny.cc s.id".split()
)

_DOT = r"(?:\.|\[\.\]|\(dot\)|\[dot\])"
_LABEL_CHAR = "a-z0-9à-ԯ"
_LABEL = f"[{_LABEL_CHAR}](?:[{_LABEL_CHAR}-]{{0,61}}[{_LABEL_CHAR}])?"
_PATH = "(?P<path>[/?#][^\\s<>\"'؀-ۿ]*)?"
LINK_RE = re.compile(
    f"(?<![{_LABEL_CHAR}@._-])"
    r"(?P<scheme>(?:https?|hxxps?)://)?"
    r"(?P<userinfo>[a-z0-9._%+-]+@)?"
    f"(?P<host>(?:{_LABEL}{_DOT})+[a-z][a-z0-9-]{{1,62}})"
    r"(?P<port>:\d{2,5})?" + _PATH
)
IP_LINK_RE = re.compile(
    r"(?P<scheme>(?:https?|hxxps?)://)(?P<host>\d{1,3}(?:\.\d{1,3}){3})(?P<port>:\d{2,5})?" + _PATH
)
_TRAILING_PUNCTUATION = re.compile("[.,;:!?)\\]}'\"»،؛]+$")
_OBFUSCATED_DOT = re.compile(r"\[\.\]|\(dot\)|\[dot\]")

PHONE_RE = re.compile(r"(?<![\d+])(?:\+971|00971|0)[\s-]?(?:5\d|[234679])(?:[\s-]?\d){7}(?!\d)")
IBAN_RE = re.compile(r"(?<![a-z0-9])ae\d{2}(?:\s?\d){19}(?![a-z0-9])")
AMOUNT_RE = re.compile(
    "(?:(?:aed|dhs?)\\s*(?P<a>\\d[\\d,]*(?:\\.\\d+)?))|(?:(?P<b>\\d[\\d,]*(?:\\.\\d+)?)\\s*"
    "(?:aed|dhs?|dirhams?|درهما|درهم))"
)

SEAL_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
SEAL_LINE_RE = re.compile(
    "(burhan\\s+code|رمز\\s+برهان)\\s*[:：]?\\s*([0-9a-z]{4})[\\s-]?([0-9a-z]{4})(?![0-9a-z])",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class DomainParts:
    host: str
    # The part someone registers: label plus public suffix, for example fujairah.ae.
    registrable: str
    label: str
    suffix: str
    # Labels to the left of the registrable part.
    subdomain: tuple[str, ...]


@dataclass
class LinkFinding:
    host: str
    registrable: str
    # The link as written, with obfuscation undone. None for a bare domain.
    url: str | None
    host_span: Span
    full_span: Span
    is_ip: bool
    has_userinfo: bool
    has_port: bool
    path: str


@dataclass(frozen=True)
class PhoneFinding:
    e164: str
    span: Span


@dataclass(frozen=True)
class IbanFinding:
    value: str
    display: str
    valid: bool
    span: Span


@dataclass(frozen=True)
class AmountFinding:
    value: float
    span: Span


@dataclass(frozen=True)
class SealCode:
    # Stored form when the code is well formed, otherwise the raw characters in upper case.
    code: str
    well_formed: bool
    start: int
    end: int


@dataclass
class Extraction:
    text: NormalizedText
    language: str
    links: list[LinkFinding] = field(default_factory=list)
    emails: list[tuple[str, Span]] = field(default_factory=list)
    phones: list[PhoneFinding] = field(default_factory=list)
    ibans: list[IbanFinding] = field(default_factory=list)
    amounts: list[AmountFinding] = field(default_factory=list)
    seal: SealCode | None = None
    # True when the text is nothing but one link or number.
    bare: bool = False


def split_domain(host_input: str) -> DomainParts | None:
    """Split a host into subdomain, label, and public suffix with the offline suffix list."""
    host = host_input.lower().rstrip(".")
    labels = host.split(".")
    if len(labels) < 2 or any(not label for label in labels):
        return None
    ext = _EXTRACT(host)
    if ext.suffix and ext.domain:
        suffix, label = ext.suffix, ext.domain
        sub = tuple(part for part in ext.subdomain.split(".") if part)
    else:
        # Not on the suffix list (for example the reserved .example): the last label is the suffix.
        suffix, label, sub = labels[-1], labels[-2], tuple(labels[:-2])
    return DomainParts(host, f"{label}.{suffix}", label, suffix, sub)


def is_valid_iban(iban: str) -> bool:
    """Mod 97 check: move the first four characters to the end, letters to numbers, remainder 1."""
    compact = re.sub(r"\s", "", iban).upper()
    if not re.fullmatch(r"[A-Z]{2}\d{2}[A-Z0-9]{10,30}", compact):
        return False
    rearranged = compact[4:] + compact[:4]
    digits = "".join(ch if ch.isdigit() else str(ord(ch) - 55) for ch in rearranged)
    return int(digits) % 97 == 1


def format_iban(value: str) -> str:
    return " ".join(value[i : i + 4] for i in range(0, len(value), 4))


def normalize_uae_phone(value: str) -> str | None:
    digits = re.sub(r"[\s\-().]", "", fold_for_matching(value))
    match = re.fullmatch(r"(?:\+971|00971|971|0)((?:5\d|[234679])\d{7})", digits)
    return f"+971{match.group(1)}" if match else None


def format_uae_phone(e164: str) -> str:
    mobile = re.fullmatch(r"\+971(5\d)(\d{3})(\d{4})", e164)
    if mobile:
        return f"+971 {mobile.group(1)} {mobile.group(2)} {mobile.group(3)}"
    landline = re.fullmatch(r"\+971(\d)(\d{3})(\d{4})", e164)
    if landline:
        return f"+971 {landline.group(1)} {landline.group(2)} {landline.group(3)}"
    return e164


def normalize_sender_id(value: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", value).strip()).upper()


def normalize_seal_code(value: str) -> str | None:
    """Crockford reading rules: O is read as 0, I and L as 1. None when it cannot be a code."""
    clean = re.sub(r"[\s\-_.]", "", unicodedata.normalize("NFKC", value)).upper()
    clean = clean.replace("O", "0").replace("I", "1").replace("L", "1")
    if len(clean) != 8 or any(ch not in SEAL_ALPHABET for ch in clean):
        return None
    return clean


def detect_seal_code(text: str) -> SealCode | None:
    match = SEAL_LINE_RE.search(text)
    if not match:
        return None
    raw = match.group(2) + match.group(3)
    normalized = normalize_seal_code(raw)
    return SealCode(normalized or raw.upper(), normalized is not None, match.start(), match.end())


def _overlaps(a: Span | tuple[int, int], b: Span | tuple[int, int]) -> bool:
    a_start, a_end = (a.start, a.end) if isinstance(a, Span) else a
    b_start, b_end = (b.start, b.end) if isinstance(b, Span) else b
    return a_start < b_end and b_start < a_end


def overlaps(a: Span | tuple[int, int], b: Span | tuple[int, int]) -> bool:
    return _overlaps(a, b)


def _clean_host(raw: str) -> str:
    return _OBFUSCATED_DOT.sub(".", raw)


def _trim_to_known_tld(host: str) -> str | None:
    """Cut unknown endings off a host so "fujairah.ae.Next" (a missing space) reads as fujairah.ae."""
    labels = host.split(".")
    while len(labels) >= 2:
        tld = labels[-1]
        if tld in KNOWN_TLDS or tld.startswith("xn--"):
            return ".".join(labels)
        labels.pop()
    return None


def _find_links(text: NormalizedText) -> tuple[list[LinkFinding], list[Span]]:
    links: list[LinkFinding] = []
    emails: list[Span] = []
    taken: list[tuple[int, int]] = []

    def add(match: re.Match[str], is_ip: bool) -> None:
        raw_host = match.group("host")
        if not raw_host:
            return
        host = _clean_host(raw_host)
        host_start, host_end = match.span("host")
        path = match.group("path") or ""
        full_end = match.end()
        if not is_ip:
            trimmed = _trim_to_known_tld(host)
            if not trimmed:
                return
            if trimmed != host:
                # The host was cut short, so nothing after it belongs to the link.
                host_end -= len(host) - len(trimmed)
                host = trimmed
                path = ""
                full_end = host_end
        stripped = _TRAILING_PUNCTUATION.sub("", path)
        full_end -= len(path) - len(stripped)
        path = stripped
        full_range = (match.start(), full_end)
        if any(_overlaps(other, full_range) for other in taken):
            return
        # "name@host" without a scheme is an email address, not a link.
        groups = match.groupdict()
        if groups.get("userinfo") and not groups.get("scheme"):
            taken.append(full_range)
            emails.append(to_original_span(text, match.start(), host_end))
            return
        parts = None if is_ip else split_domain(host)
        if not is_ip and parts is None:
            return
        taken.append(full_range)
        host_span = to_original_span(text, host_start, host_end)
        full_span = to_original_span(text, full_range[0], full_range[1])
        has_locator = bool(match.group("scheme")) or len(path) > 0
        scheme = (match.group("scheme") or "https://").replace("hxxp", "http", 1)
        port = match.group("port") or ""
        rest = re.sub(r"^:\d+", "", text.original[host_span.end : full_span.end])
        links.append(
            LinkFinding(
                host=host,
                registrable=parts.registrable if parts else host,
                url=f"{scheme}{host}{port}{rest}" if has_locator else None,
                host_span=host_span,
                full_span=full_span,
                is_ip=is_ip,
                has_userinfo=bool(groups.get("userinfo")),
                has_port=bool(port),
                path=path,
            )
        )

    for match in IP_LINK_RE.finditer(text.normalized):
        add(match, True)
    for match in LINK_RE.finditer(text.normalized):
        add(match, False)
    links.sort(key=lambda link: link.full_span.start)
    return links, emails


def _parse_amount(raw: str) -> float | None:
    try:
        return float(raw.replace(",", ""))
    except ValueError:
        return None


def extract(original: str) -> Extraction:
    text = normalize_with_offsets(original)
    links, email_spans = _find_links(text)
    link_spans = [link.full_span for link in links]

    ibans: list[IbanFinding] = []
    for match in IBAN_RE.finditer(text.normalized):
        span = to_original_span(text, match.start(), match.end())
        value = re.sub(r"\s", "", match.group(0)).upper()
        ibans.append(IbanFinding(value, format_iban(value), is_valid_iban(value), span))

    phones: list[PhoneFinding] = []
    for match in PHONE_RE.finditer(text.normalized):
        span = to_original_span(text, match.start(), match.end())
        blocked = any(_overlaps(other, span) for other in link_spans) or any(
            _overlaps(iban.span, span) for iban in ibans
        )
        e164 = normalize_uae_phone(match.group(0))
        if blocked or not e164 or any(phone.e164 == e164 for phone in phones):
            continue
        phones.append(PhoneFinding(e164, span))

    amounts: list[AmountFinding] = []
    for match in AMOUNT_RE.finditer(text.normalized):
        value = _parse_amount(match.group("a") or match.group("b") or "")
        span = to_original_span(text, match.start(), match.end())
        if value is not None and not any(_overlaps(other, span) for other in link_spans):
            amounts.append(AmountFinding(value, span))

    # Language is judged on the words, not on the letters inside links.
    words: list[str] = []
    cursor = 0
    for span in link_spans:
        words.append(original[cursor : span.start] + " ")
        cursor = span.end
    words.append(original[cursor:])
    words_only = fold_for_matching("".join(words))

    trimmed = original.strip()
    bare = (len(links) == 1 and len(links[0].full_span.text) >= len(trimmed) - 1) or (
        len(phones) == 1 and len(phones[0].span.text) >= len(trimmed) - 1
    )
    return Extraction(
        text=text,
        language=detect_language(words_only),
        links=links,
        emails=[(fold_for_matching(span.text), span) for span in email_spans],
        phones=phones,
        ibans=ibans,
        amounts=amounts,
        seal=detect_seal_code(original),
        bare=bare,
    )
