"""Lexical, offline features for the URL and domain risk model.

Everything here is pure string work: no DNS, no HTTP, no disk writes. That keeps the
model instant and safe to run on any user input, and lets the training script and the
engine share exactly the same feature code, so a feature can never drift between the
two.
"""

from __future__ import annotations

import ipaddress
import math
import re
import unicodedata
from collections import Counter
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import parse_qsl, unquote, urlsplit

import numpy as np
import tldextract
from rapidfuzz import process
from rapidfuzz.distance import DamerauLevenshtein, JaroWinkler

DEFAULT_OFFICIAL_DOMAINS_PATH = Path(__file__).with_name("official_domains.txt")

# Created once. With no suffix list URLs it reads only the Public Suffix List snapshot that ships
# inside tldextract, and cache_dir=None stops it writing cache files, so featurizing never touches
# the network or the disk.
_EXTRACT = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None)

# Inputs longer than this are cut before parsing: the web layer already caps URLs at 2,048
# characters, and the cap keeps a pathological string from slowing the engine down.
MAX_INPUT_CHARS = 4096

# Used when there is no official domain to compare against, so "far from everything official"
# still has a stable numeric value.
NO_MATCH_DISTANCE = 50.0

# Fallback only, used when data/interim/urls/uae_official.jsonl is missing at training time. These
# are well known UAE government domains; the dataset build replaces them with its sourced list.
SEED_OFFICIAL_DOMAINS: tuple[str, ...] = (
    "u.ae",
    "fujairah.ae",
    "fscfuj.gov.ae",
    "mof.gov.ae",
    "tax.gov.ae",
    "icp.gov.ae",
    "tdra.gov.ae",
    "moi.gov.ae",
    "mohre.gov.ae",
    "mohap.gov.ae",
    "moe.gov.ae",
    "mofa.gov.ae",
    "moj.gov.ae",
    "centralbank.ae",
    "uaepass.ae",
    "dubaipolice.gov.ae",
    "adpolice.gov.ae",
    "shjpolice.gov.ae",
    "dubai.ae",
    "abudhabi.ae",
    "tamm.abudhabi",
    "sharjah.ae",
    "ajman.ae",
    "rak.ae",
    "uaq.ae",
    "rta.ae",
    "dewa.gov.ae",
    "dha.gov.ae",
    "dubaicustoms.gov.ae",
    "dof.gov.ae",
    "fcsc.gov.ae",
    "bayanat.ae",
    "aeda.ae",
    "emiratespost.ae",
    "dubaicourts.gov.ae",
    "adjd.gov.ae",
)

BASE_BRAND_TOKENS: tuple[str, ...] = (
    "fujairah",
    "dubai",
    "abudhabi",
    "sharjah",
    "ajman",
    "rak",
    "uaq",
    "gov",
    "uae",
    "ae",
    "finance",
    "police",
    "tax",
    "customs",
    "rta",
    "icp",
    "emirates",
)

SUSPICIOUS_KEYWORDS: tuple[str, ...] = (
    "refund",
    "pay",
    "payment",
    "fees",
    "fine",
    "secure",
    "verify",
    "login",
    "update",
    "portal",
    "eservices",
    "claim",
    "wallet",
)

SHORTENER_DOMAINS: frozenset[str] = frozenset(
    {
        "bit.ly",
        "bitly.com",
        "tinyurl.com",
        "t.co",
        "goo.gl",
        "ow.ly",
        "is.gd",
        "v.gd",
        "buff.ly",
        "rebrand.ly",
        "cutt.ly",
        "shorturl.at",
        "rb.gy",
        "t.ly",
        "tiny.cc",
        "bit.do",
        "s.id",
        "lnkd.in",
        "qrco.de",
        "shorte.st",
        "adf.ly",
        "bl.ink",
        "short.io",
        "tr.im",
        "x.co",
        "u.to",
        "clck.ru",
        "shorturl.asia",
        "lnk.to",
        "surl.li",
    }
)

# Tokens shorter than this only count as whole tokens: "ae" or "tax" as a substring would match
# far too many unrelated names.
_LONG_TOKEN_MIN = 4
# Official labels shorter than this ("u" in u.ae) are too short to compare on their own.
_LABEL_MATCH_MIN = 3

# Suffixes that only governments, militaries, or accredited institutions can register.
_TLD_RESTRICTED: frozenset[str] = frozenset({"gov.ae", "mil.ae", "gov", "mil", "edu", "int"})
# Cheap or loosely policed TLDs that show up again and again in phishing feeds.
_TLD_HIGH_RISK: frozenset[str] = frozenset(
    {
        "xyz", "top", "club", "icu", "buzz", "cyou", "rest", "sbs", "cfd", "click", "link", "work",
        "live", "shop", "store", "tk", "ml", "ga", "cf", "gq", "monster", "vip", "bond", "quest",
        "lol", "fun", "website", "space", "pw", "gdn", "win", "bid", "loan", "men", "date", "racing",
        "review", "stream", "download", "cam", "best", "today", "life", "world", "xin", "ink", "mom",
        "autos", "boats", "homes", "yachts", "beauty", "hair", "skin", "makeup", "zip", "mov",
        "country", "kim", "party", "science", "trade", "accountant", "faith", "cricket", "su",
    }
)  # fmt: skip
_TLD_MEDIUM_RISK: frozenset[str] = frozenset(
    {
        "info", "biz", "online", "site", "io", "co", "me", "app", "dev", "cc", "ws", "ru", "cn",
        "tech", "pro", "page", "digital", "network", "services", "support", "email", "help", "cloud",
    }
)  # fmt: skip
_TLD_COMMON: frozenset[str] = frozenset({"com", "net", "org", "abudhabi", "dubai", "arab"})

# Single characters that render like a Latin letter. Lowercase only, because input is lowercased
# first. Cyrillic and Greek look-alikes are the classic IDN homograph trick.
_CONFUSABLE_CHARS = str.maketrans(
    {
        "0": "o",
        "1": "l",
        "|": "l",
        "\u0430": "a",  # Cyrillic a
        "\u0435": "e",  # Cyrillic ie
        "\u043e": "o",  # Cyrillic o
        "\u0440": "p",  # Cyrillic er
        "\u0441": "c",  # Cyrillic es
        "\u0443": "y",  # Cyrillic u
        "\u0445": "x",  # Cyrillic ha
        "\u0456": "i",  # Cyrillic Byelorussian-Ukrainian i
        "\u0458": "j",  # Cyrillic je
        "\u0455": "s",  # Cyrillic dze
        "\u0501": "d",  # Cyrillic komi de
        "\u04bb": "h",  # Cyrillic shha
        "\u051b": "q",  # Cyrillic qa
        "\u051d": "w",  # Cyrillic we
        "\u04cf": "l",  # Cyrillic palochka
        "\u043a": "k",  # Cyrillic ka
        "\u043c": "m",  # Cyrillic em
        "\u0442": "t",  # Cyrillic te
        "\u043f": "n",  # Cyrillic pe
        "\u0475": "v",  # Cyrillic izhitsa
        "\u0261": "g",  # Latin script g
        "\u0131": "i",  # Latin dotless i
        "\u03b1": "a",  # Greek alpha
        "\u03bf": "o",  # Greek omicron
        "\u03c1": "p",  # Greek rho
        "\u03bd": "v",  # Greek nu
        "\u03b9": "i",  # Greek iota
        "\u03ba": "k",  # Greek kappa
        "\u03c4": "t",  # Greek tau
        "\u03c5": "u",  # Greek upsilon
        "\u03c7": "x",  # Greek chi
        "\u03b5": "e",  # Greek epsilon
        "\u03c9": "w",  # Greek omega
    }
)
# Letter pairs that read as one letter at small font sizes.
_CONFUSABLE_PAIRS: tuple[tuple[str, str], ...] = (("rn", "m"), ("vv", "w"), ("cl", "d"))

_OBFUSCATIONS: tuple[tuple[str, str], ...] = (
    ("hxxps", "https"),
    ("hxxp", "http"),
    ("[.]", "."),
    ("(.)", "."),
    ("[dot]", "."),
    ("(dot)", "."),
    ("[:]", ":"),
)
_DOT_VARIANTS = str.maketrans({"\u3002": ".", "\uff0e": ".", "\uff61": "."})
_TOKEN_SPLIT = re.compile(r"[^0-9a-z\u00c0-\uffff]+")
_DOMAIN_IN_TEXT = re.compile(r"[0-9a-z\u00c0-\uffff\-]+(?:\.[0-9a-z\u00c0-\uffff\-]+)+")
_RISKY_PATH_EXT = re.compile(r"\.(?:php|asp|aspx|jsp|cgi|exe|apk|scr|zip|rar|msi|dmg)(?:$|[/?#])")
_HEX_IP = re.compile(r"^0x[0-9a-f]+$")
_SPECIAL_CHARS = frozenset("%=&~_;!$*")
_VOWELS = frozenset("aeiou")

# The feature order is part of the model artifact: the training script stores this list and the
# loader refuses a model whose list differs, so add new features at the end and retrain.
FEATURE_NAMES: tuple[str, ...] = (
    "url_length",
    "host_length",
    "registrable_length",
    "label_length",
    "subdomain_length",
    "host_label_count",
    "subdomain_label_count",
    "max_label_length",
    "host_digit_count",
    "host_digit_ratio",
    "host_hyphen_count",
    "label_entropy",
    "label_vowel_ratio",
    "label_max_consonant_run",
    "tld_risk_group",
    "suffix_is_ae",
    "suffix_is_gov_ae",
    "suffix_missing",
    "is_idn",
    "is_mixed_script",
    "non_ascii_count",
    "brand_host_count",
    "brand_in_label",
    "brand_in_subdomain",
    "brand_path_count",
    "keyword_host_count",
    "keyword_path_count",
    "is_official_exact",
    "nearest_official_dl",
    "nearest_official_dl_norm",
    "nearest_official_jw",
    "skeleton_official_dl",
    "skeleton_changed",
    "label_nearest_dl",
    "label_nearest_jw",
    "official_label_contained",
    "label_equals_official_label",
    "official_as_subdomain",
    "official_in_path",
    "gov_ae_misplaced",
    "is_ip_host",
    "at_in_url",
    "nonstandard_port",
    "is_shortener",
    "path_length",
    "path_depth",
    "query_param_count",
    "has_path",
    "has_query",
    "special_char_count",
    "path_risky_extension",
)


@dataclass(frozen=True)
class ParsedUrl:
    """The parts of a URL or bare domain that the features need.

    lowered is the canonical form the length and character-count features read: no scheme, no
    leading www., and no trailing slash on an empty path. Those surface details carry no risk
    signal (a user may paste a link with or without them), and the training sources wrote them
    differently by label, so a model that saw them would learn the source instead of the site.
    host likewise drops a leading www. when a domain remains, and a lone "/" path counts as empty.
    """

    lowered: str
    host: str
    host_had_punycode: bool
    port: int | None
    port_invalid: bool
    path: str
    query: str


def skeleton(text: str) -> str:
    """Map look-alike characters to the Latin letter they imitate, so fuj\u0430irah equals fujairah."""
    lowered = unicodedata.normalize("NFKD", text.lower())
    # Dropping combining marks turns accented look-alikes such as "f\u00fajairah" into plain letters.
    stripped = "".join(ch for ch in lowered if not unicodedata.combining(ch))
    mapped = stripped.translate(_CONFUSABLE_CHARS)
    for pair, single in _CONFUSABLE_PAIRS:
        mapped = mapped.replace(pair, single)
    return mapped


def shannon_entropy(text: str) -> float:
    """Shannon entropy in bits per character; random-looking labels score high."""
    if not text:
        return 0.0
    counts = Counter(text)
    total = len(text)
    return -sum((n / total) * math.log2(n / total) for n in counts.values())


def vowel_ratio(text: str) -> float:
    letters = [ch for ch in text if ch.isascii() and ch.isalpha()]
    if not letters:
        return 0.0
    return sum(ch in _VOWELS for ch in letters) / len(letters)


def max_consonant_run(text: str) -> int:
    best = run = 0
    for ch in text:
        if ch.isascii() and ch.isalpha() and ch not in _VOWELS:
            run += 1
            best = max(best, run)
        else:
            run = 0
    return best


def tld_risk_group(suffix: str) -> int:
    """0 restricted government suffix, 1 common, 2 moderate or unknown, 3 often abused."""
    if not suffix:
        return 2
    last = suffix.rsplit(".", 1)[-1]
    if suffix in _TLD_RESTRICTED or suffix.startswith(("gov.", "mil.")) or last in {"gov", "mil"}:
        return 0
    if last in _TLD_HIGH_RISK:
        return 3
    if last in _TLD_MEDIUM_RISK:
        return 2
    if last in _TLD_COMMON or len(last) == 2:
        return 1
    return 2


def _decode_punycode_labels(host: str) -> tuple[str, bool]:
    """Turn xn-- labels back into Unicode so homoglyphs can be compared; never raises."""
    had_punycode = False
    labels = []
    for label in host.split("."):
        if label.startswith("xn--"):
            had_punycode = True
            try:
                label = label[4:].encode("ascii").decode("punycode")
            except (UnicodeError, ValueError):
                pass
        labels.append(label)
    return ".".join(labels), had_punycode


def parse_url(url_or_domain: str) -> ParsedUrl:
    """Parse a URL or a bare domain without raising, whatever the input looks like."""
    lowered = url_or_domain.strip()[:MAX_INPUT_CHARS].lower()
    for pattern, replacement in _OBFUSCATIONS:
        lowered = lowered.replace(pattern, replacement)
    lowered = lowered.translate(_DOT_VARIANTS)
    candidate = lowered
    if candidate.startswith("//"):
        candidate = "http:" + candidate
    elif "://" not in candidate:
        candidate = "http://" + candidate
    try:
        parts = urlsplit(candidate)
        host = parts.hostname or ""
    except ValueError:
        return ParsedUrl(
            lowered=lowered,
            host="",
            host_had_punycode=False,
            port=None,
            port_invalid=False,
            path="",
            query="",
        )
    try:
        port = parts.port
        port_invalid = False
    except ValueError:
        port, port_invalid = None, True
    # NFKC folds full-width letters to ASCII, the same mapping browsers apply to hostnames.
    host = unicodedata.normalize("NFKC", host).translate(_DOT_VARIANTS).strip(".")
    host, had_punycode = _decode_punycode_labels(host)
    if host.startswith("www.") and "." in host[4:]:
        host = host[4:]
    path = "" if parts.path == "/" else parts.path
    return ParsedUrl(
        lowered=_canonical_surface(lowered),
        host=host,
        host_had_punycode=had_punycode,
        port=port,
        port_invalid=port_invalid,
        path=path,
        query=parts.query,
    )


_SCHEME_PREFIX = re.compile(r"^[a-z][a-z0-9+.\-]*://")


def _canonical_surface(lowered: str) -> str:
    """The lowered input without a scheme, a leading www. (when a domain remains), or a trailing
    slash on an empty path."""
    out = _SCHEME_PREFIX.sub("", lowered, count=1)
    if out.startswith("//"):
        out = out[2:]
    authority_end = min(
        (i for i in (out.find("/"), out.find("?"), out.find("#")) if i >= 0), default=len(out)
    )
    authority, tail = out[:authority_end], out[authority_end:]
    userinfo, sep, hostport = authority.rpartition("@")
    if hostport.startswith("www.") and "." in hostport[4:].split(":", 1)[0]:
        hostport = hostport[4:]
    if tail == "/":
        tail = ""
    return f"{userinfo}{sep}{hostport}{tail}"


def _is_ip_host(host: str) -> bool:
    if not host:
        return False
    if host.isdigit() or _HEX_IP.match(host):
        # Decimal and hex forms such as http://3232235777 still reach an IP address.
        return True
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return False
    return True


def _split_host(host: str) -> tuple[str, str, str]:
    """Return (subdomain, registrable label, public suffix) for a host."""
    if not host or _is_ip_host(host) or ":" in host:
        return "", host, ""
    ext = _EXTRACT(host)
    return ext.subdomain, ext.domain, ext.suffix


def _join_registrable(label: str, suffix: str) -> str:
    return ".".join(part for part in (label, suffix) if part)


def _mixed_script(text: str) -> bool:
    scripts = set()
    for ch in text:
        if ch.isalpha():
            name = unicodedata.name(ch, "")
            scripts.add(name.split(" ", 1)[0] if name else "UNKNOWN")
    return len(scripts) > 1


@dataclass(frozen=True)
class OfficialIndex:
    """Precomputed lookups over the official domain list, built once and reused for every URL."""

    entries: tuple[tuple[str, str, str], ...]  # (host, registrable domain, registrable label)
    hosts: frozenset[str]
    registrable_set: frozenset[str]
    registrables: tuple[str, ...]
    skeletons: tuple[str, ...]
    labels: tuple[str, ...]
    long_labels: tuple[str, ...]
    long_label_set: frozenset[str]
    long_label_skeletons: frozenset[str]
    short_brand_tokens: frozenset[str]
    long_brand_tokens: tuple[str, ...]

    @classmethod
    def from_domains(cls, domains: Iterable[str]) -> OfficialIndex:
        entries: dict[str, tuple[str, str, str]] = {}
        for raw in domains:
            host = parse_url(raw).host
            if host.startswith("www."):
                host = host[4:]
            if not host or host in entries:
                continue
            _, label, suffix = _split_host(host)
            registrable = _join_registrable(label, suffix) if label and suffix else host
            entries[host] = (host, registrable, label if label and suffix else host)
        return cls._from_entries(tuple(sorted(entries.values())))

    @classmethod
    def from_file(cls, path: Path | None = None) -> OfficialIndex:
        """Build from a one-domain-per-line file; falls back to the seed list when it is missing or empty."""
        domains = read_domain_list(path or DEFAULT_OFFICIAL_DOMAINS_PATH)
        return cls.from_domains(domains or SEED_OFFICIAL_DOMAINS)

    @classmethod
    def _from_entries(cls, entries: tuple[tuple[str, str, str], ...]) -> OfficialIndex:
        registrables = tuple(sorted({reg for _, reg, _ in entries}))
        labels = tuple(sorted({lab for _, _, lab in entries if len(lab) >= _LABEL_MATCH_MIN}))
        long_labels = tuple(lab for lab in labels if len(lab) >= _LONG_TOKEN_MIN)
        tokens = set(BASE_BRAND_TOKENS) | set(labels)
        return cls(
            entries=entries,
            hosts=frozenset(host for host, _, _ in entries),
            registrable_set=frozenset(registrables),
            registrables=registrables,
            skeletons=tuple(skeleton(reg) for reg in registrables),
            labels=labels,
            long_labels=long_labels,
            long_label_set=frozenset(long_labels),
            long_label_skeletons=frozenset(skeleton(lab) for lab in long_labels),
            short_brand_tokens=frozenset(tok for tok in tokens if len(tok) < _LONG_TOKEN_MIN),
            long_brand_tokens=tuple(sorted(tok for tok in tokens if len(tok) >= _LONG_TOKEN_MIN)),
        )

    def excluding(self, registrable: str) -> OfficialIndex:
        """The same index without one registrable domain, for leave-one-out false positive checks."""
        return self._from_entries(tuple(e for e in self.entries if e[1] != registrable))

    def is_official(self, host: str, registrable: str) -> bool:
        return host in self.hosts or (bool(registrable) and registrable in self.registrable_set)

    def contains_official_domain(self, labels: Sequence[str]) -> bool:
        """True when any run of two or more consecutive labels is an official domain."""
        tail = list(labels)[-10:]
        for start in range(len(tail)):
            for end in range(start + 2, len(tail) + 1):
                window = ".".join(tail[start:end])
                if window in self.registrable_set or window in self.hosts:
                    return True
        return False


def read_domain_list(path: Path) -> list[str]:
    """Read a one-domain-per-line file, skipping blank lines and # comments."""
    if not path.exists():
        return []
    domains = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            domains.append(line)
    return domains


def write_domain_list(domains: Iterable[str], path: Path, header: Sequence[str] = ()) -> list[str]:
    """Write a normalised, de-duplicated, sorted domain list; returns what was written."""
    cleaned = sorted({host for host, _, _ in OfficialIndex.from_domains(domains).entries})
    lines = [f"# {line}" for line in header] + cleaned
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return cleaned


def _brand_hits(text: str, official: OfficialIndex) -> set[str]:
    tokens = set(_TOKEN_SPLIT.split(text))
    hits = {tok for tok in official.short_brand_tokens if tok in tokens}
    hits.update(tok for tok in official.long_brand_tokens if tok in text)
    return hits


def _keyword_hits(text: str) -> int:
    return sum(1 for kw in SUSPICIOUS_KEYWORDS if kw in text)


def _with_skeleton(text: str) -> str:
    # Matching on both spellings catches brand names written with look-alike characters.
    skel = skeleton(text)
    return text if skel == text else f"{text} {skel}"


def _official_in_text(text: str, official: OfficialIndex) -> bool:
    for match in _DOMAIN_IN_TEXT.finditer(text):
        if official.contains_official_domain(match.group(0).strip(".-").split(".")):
            return True
    return False


def featurize(url_or_domain: str, official: OfficialIndex) -> dict[str, float]:
    """All lexical features for one URL or domain, keyed and ordered as FEATURE_NAMES."""
    parsed = parse_url(url_or_domain)
    host = parsed.host
    subdomain, label, suffix = _split_host(host)
    registrable = _join_registrable(label, suffix)
    host_labels = [part for part in host.split(".") if part]
    sub_labels = [part for part in subdomain.split(".") if part]

    is_official = official.is_official(host, registrable)
    is_ip = _is_ip_host(host)
    if is_official:
        dl, dl_norm, jw, skel_dl, label_dl, label_jw = 0.0, 0.0, 1.0, 0.0, 0.0, 1.0
    else:
        dl, dl_norm, jw = NO_MATCH_DISTANCE, 1.0, 0.0
        skel_dl, label_dl, label_jw = NO_MATCH_DISTANCE, NO_MATCH_DISTANCE, 0.0
        # String distance from an IP address to a domain name means nothing, so IP hosts keep the
        # "no match" values.
        if registrable and official.registrables and not is_ip:
            best = process.extractOne(registrable, official.registrables, scorer=DamerauLevenshtein.distance)
            if best is not None:
                dl = float(best[1])
                dl_norm = dl / max(len(registrable), len(best[0]), 1)
            best_jw = process.extractOne(registrable, official.registrables, scorer=JaroWinkler.similarity)
            if best_jw is not None:
                jw = float(best_jw[1])
            best_skel = process.extractOne(
                skeleton(registrable), official.skeletons, scorer=DamerauLevenshtein.distance
            )
            if best_skel is not None:
                skel_dl = float(best_skel[1])
        if label and official.labels and not is_ip:
            best_label = process.extractOne(label, official.labels, scorer=DamerauLevenshtein.distance)
            if best_label is not None:
                label_dl = float(best_label[1])
            best_label_jw = process.extractOne(label, official.labels, scorer=JaroWinkler.similarity)
            if best_label_jw is not None:
                label_jw = float(best_label_jw[1])

    label_skel = skeleton(label)
    # Same label as an official domain under another suffix or with look-alike letters, such as
    # fujairah.com or fuj\u0430irah.ae.
    equals_official_label = (not is_official) and (
        label in official.long_label_set or label_skel in official.long_label_skeletons
    )
    # An official label plus extra words, such as fujairah-refund or fujairahpay (combosquatting).
    contained = (
        (not is_official)
        and (not equals_official_label)
        and any(lab in label or lab in label_skel for lab in official.long_labels)
    )

    host_text = _with_skeleton(host)
    host_brands = _brand_hits(host_text, official)
    label_text = _with_skeleton(label)
    sub_text = _with_skeleton(subdomain)
    label_tokens = set(_TOKEN_SPLIT.split(label_text))
    sub_tokens = set(_TOKEN_SPLIT.split(sub_text))

    def _brand_in(text: str, tokens: set[str]) -> bool:
        for tok in host_brands:
            if (len(tok) >= _LONG_TOKEN_MIN and tok in text) or tok in tokens:
                return True
        return False

    path_text = unquote(parsed.path + ("?" + parsed.query if parsed.query else ""))
    path_segments = [seg for seg in parsed.path.split("/") if seg]
    has_path = parsed.path not in ("", "/")
    digits = sum(ch.isdigit() for ch in host)

    features: dict[str, float] = {
        "url_length": float(len(parsed.lowered)),
        "host_length": float(len(host)),
        "registrable_length": float(len(registrable)),
        "label_length": float(len(label)),
        "subdomain_length": float(len(subdomain)),
        "host_label_count": float(len(host_labels)),
        "subdomain_label_count": float(len(sub_labels)),
        "max_label_length": float(max((len(part) for part in host_labels), default=0)),
        "host_digit_count": float(digits),
        "host_digit_ratio": digits / len(host) if host else 0.0,
        "host_hyphen_count": float(host.count("-")),
        "label_entropy": shannon_entropy(label),
        "label_vowel_ratio": vowel_ratio(label),
        "label_max_consonant_run": float(max_consonant_run(label)),
        "tld_risk_group": float(tld_risk_group(suffix)),
        "suffix_is_ae": float(suffix == "ae" or suffix.endswith(".ae")),
        "suffix_is_gov_ae": float(suffix == "gov.ae"),
        "suffix_missing": float(bool(host) and not suffix),
        "is_idn": float(parsed.host_had_punycode or not host.isascii()),
        "is_mixed_script": float(_mixed_script(host)),
        "non_ascii_count": float(sum(not ch.isascii() for ch in host)),
        "brand_host_count": float(len(host_brands)),
        "brand_in_label": float(_brand_in(label_text, label_tokens)),
        "brand_in_subdomain": float(bool(subdomain) and _brand_in(sub_text, sub_tokens)),
        "brand_path_count": float(len(_brand_hits(path_text, official))) if path_text else 0.0,
        "keyword_host_count": float(_keyword_hits(host_text)),
        "keyword_path_count": float(_keyword_hits(path_text)) if path_text else 0.0,
        "is_official_exact": float(is_official),
        "nearest_official_dl": dl,
        "nearest_official_dl_norm": dl_norm,
        "nearest_official_jw": jw,
        "skeleton_official_dl": skel_dl,
        "skeleton_changed": float(skeleton(registrable) != registrable),
        "label_nearest_dl": label_dl,
        "label_nearest_jw": label_jw,
        "official_label_contained": float(contained),
        "label_equals_official_label": float(equals_official_label),
        "official_as_subdomain": float(
            (not is_official) and bool(sub_labels) and official.contains_official_domain(sub_labels)
        ),
        "official_in_path": float(bool(path_text) and _official_in_text(path_text, official)),
        "gov_ae_misplaced": float(("gov.ae" in host and suffix != "gov.ae") or "gov.ae" in path_text),
        "is_ip_host": float(is_ip),
        "at_in_url": float("@" in parsed.lowered),
        "nonstandard_port": float(parsed.port_invalid or parsed.port not in (None, 80, 443)),
        "is_shortener": float(registrable in SHORTENER_DOMAINS or host in SHORTENER_DOMAINS),
        "path_length": float(len(parsed.path)),
        "path_depth": float(len(path_segments)),
        "query_param_count": float(len(parse_qsl(parsed.query, keep_blank_values=True))),
        "has_path": float(has_path),
        "has_query": float(bool(parsed.query)),
        "special_char_count": float(sum(ch in _SPECIAL_CHARS for ch in parsed.lowered)),
        "path_risky_extension": float(bool(_RISKY_PATH_EXT.search(parsed.path))),
    }
    return features


def feature_vector(url_or_domain: str, official: OfficialIndex) -> np.ndarray:
    features = featurize(url_or_domain, official)
    return np.fromiter((features[name] for name in FEATURE_NAMES), dtype=np.float32, count=len(FEATURE_NAMES))


def featurize_many(urls: Sequence[str], official: OfficialIndex) -> np.ndarray:
    """Feature matrix of shape (len(urls), len(FEATURE_NAMES)) in float32."""
    matrix = np.zeros((len(urls), len(FEATURE_NAMES)), dtype=np.float32)
    for row, url in enumerate(urls):
        matrix[row] = feature_vector(url, official)
    return matrix
