"""Nearest official domain and look-alike technique.

Ported from findNearestOfficial in apps/web/lib/demo/analyzer.ts so the engine and the web
stand-in name the same official domain and technique for the same address.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from burhan_engine.text.extract import DomainParts, split_domain

LookalikeKind = Literal["close_match", "combosquat", "none"]

# Short names such as "tax" are skipped: they would flag ordinary words in unrelated addresses.
MIN_BRAND_LENGTH = 5

# Characters that look like a Latin letter, mapped to that letter.
_CONFUSABLES = {
    "0": "o",
    "1": "l",
    "3": "e",
    "5": "s",
    "а": "a",  # Cyrillic a
    "е": "e",
    "о": "o",
    "р": "p",
    "с": "c",
    "х": "x",
    "у": "y",
    "і": "i",
    "ј": "j",
    "һ": "h",
    "ԁ": "d",
    "ο": "o",  # Greek omicron
    "α": "a",
    "ı": "i",  # dotless i
}


@dataclass(frozen=True)
class OfficialEntry:
    domain: str
    entity_slug: str


@dataclass(frozen=True)
class Nearest:
    official_domain: str
    entity_slug: str
    distance: int
    skeleton_distance: int
    similarity: float
    technique: str
    kind: LookalikeKind


def edit_distance(a: str, b: str) -> int:
    """Damerau-Levenshtein distance (optimal string alignment)."""
    if a == b:
        return 0
    rows, cols = len(a) + 1, len(b) + 1
    d = [[0] * cols for _ in range(rows)]
    for i in range(rows):
        d[i][0] = i
    for j in range(cols):
        d[0][j] = j
    for i in range(1, rows):
        for j in range(1, cols):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                d[i][j] = min(d[i][j], d[i - 2][j - 2] + 1)
    return d[len(a)][len(b)]


def similarity(a: str, b: str) -> float:
    longest = max(len(a), len(b))
    if longest == 0:
        return 1.0
    return round(1 - edit_distance(a, b) / longest, 2)


def skeleton(label: str) -> str:
    """Make look-alike spellings equal: fuja1rah, fujalrah, and fuj-airah share one skeleton."""
    out = "".join(_CONFUSABLES.get(ch, ch) for ch in label.lower())
    out = out.replace("-", "").replace("rn", "m").replace("vv", "w")
    return out.replace("i", "l")


def unicode_label(label: str) -> str:
    if not label.startswith("xn--"):
        return label
    try:
        return label.encode("ascii").decode("idna")
    except (UnicodeError, ValueError):
        return label


def _close_to(candidate: str, official: str) -> bool:
    limit = 2 if len(official) >= 6 else 1
    return candidate != official and edit_distance(candidate, official) <= limit


def find_nearest_official(parts: DomainParts, officials: list[OfficialEntry]) -> Nearest | None:
    """The official domain this address most likely imitates, or None."""
    label = unicode_label(parts.label)
    label_skeleton = skeleton(label)
    pieces = [piece for piece in label.split("-") if piece]
    best: tuple[int, Nearest] | None = None
    for entry in officials:
        official = split_domain(entry.domain)
        if official is None or len(official.label) < MIN_BRAND_LENGTH:
            continue
        brand = official.label
        technique: str | None = None
        kind: LookalikeKind = "none"
        rank = 0
        if label_skeleton == skeleton(brand):
            if label == brand:
                technique = "tld_swap"
            elif label.replace("-", "") == brand:
                technique = "hyphenation"
            else:
                technique = "homoglyph"
            kind, rank = "close_match", 4
        elif _close_to(label, brand):
            technique, kind, rank = "typo", "close_match", 3
        elif f"{entry.domain}." in parts.host or brand in parts.subdomain:
            technique, kind, rank = "subdomain_abuse", "combosquat", 2
        elif brand in label or any(_close_to(piece, brand) for piece in pieces):
            technique, kind, rank = "combosquat", "combosquat", 1
        if technique is None or (best is not None and best[0] >= rank):
            continue
        best = (
            rank,
            Nearest(
                official_domain=entry.domain,
                entity_slug=entry.entity_slug,
                distance=edit_distance(parts.registrable, official.registrable),
                skeleton_distance=edit_distance(
                    f"{label_skeleton}.{parts.suffix}", f"{skeleton(brand)}.{official.suffix}"
                ),
                similarity=similarity(parts.registrable, official.registrable),
                technique=technique,
                kind=kind,
            ),
        )
    return best[1] if best else None
