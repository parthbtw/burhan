"""Text normalization with an offset map.

Matching runs on the normalized text. Highlights must point at the ORIGINAL text, so every
normalized character remembers where it came from. Ported from apps/web/lib/demo/text-normalize.ts
so the engine and the web stand-in agree. Offsets are Python code points; for text in the Basic
Multilingual Plane (Arabic and Latin) they equal the UTF-16 offsets the web app uses.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

HIDDEN_CHARACTERS = re.compile("[​-‏‪-‮⁦-⁩﻿]")
# Arabic marks dropped for matching: tatweel, harakat, superscript alef.
ARABIC_MARKS = re.compile("[ـً-ٰٟ]")

_ARABIC_LETTER = re.compile("[ء-ي]")
_LATIN_LETTER = re.compile("[a-z]")


def is_skipped_character(char: str) -> bool:
    return bool(HIDDEN_CHARACTERS.match(char) or ARABIC_MARKS.match(char))


def _fold_character(char: str) -> str:
    code = ord(char)
    # Arabic-Indic and Extended Arabic-Indic digits become ASCII digits.
    if 0x0660 <= code <= 0x0669:
        return str(code - 0x0660)
    if 0x06F0 <= code <= 0x06F9:
        return str(code - 0x06F0)
    # Alef forms are unified, alef maqsura becomes ya.
    if char in ("أ", "إ", "آ"):
        return "ا"
    if char == "ى":
        return "ي"
    return char


def fold_for_matching(text: str) -> str:
    """Applies the same folding to a plain string. Used for lexicon phrases and aliases."""
    out = []
    for char in unicodedata.normalize("NFKC", text):
        if is_skipped_character(char):
            continue
        out.append(_fold_character(char))
    return "".join(out).lower()


@dataclass
class NormalizedText:
    original: str
    normalized: str
    has_hidden_characters: bool
    # For the normalized character at index i: where its source starts and ends in the original.
    starts: list[int] = field(default_factory=list)
    ends: list[int] = field(default_factory=list)


@dataclass(frozen=True)
class Span:
    start: int
    end: int
    text: str


def normalize_with_offsets(original: str) -> NormalizedText:
    pieces: list[str] = []
    starts: list[int] = []
    ends: list[int] = []
    hidden = False
    for index, char in enumerate(original):
        if HIDDEN_CHARACTERS.match(char):
            hidden = True
            continue
        if ARABIC_MARKS.match(char):
            continue
        for piece in unicodedata.normalize("NFKC", char):
            if is_skipped_character(piece):
                continue
            folded = _fold_character(piece).lower()
            for unit in folded:
                pieces.append(unit)
                starts.append(index)
                ends.append(index + 1)
    return NormalizedText(original, "".join(pieces), hidden, starts, ends)


def to_original_span(text: NormalizedText, start: int, end: int) -> Span:
    """Maps a match in the normalized text back to a span of the original text.

    The end also takes in marks dropped right after the match (for example a tanween), so a
    highlight never splits a letter from its mark.
    """
    original_start = text.starts[start] if start < len(text.starts) else len(text.original)
    if end > 0:
        original_end = text.ends[end - 1] if end - 1 < len(text.ends) else original_start
    else:
        original_end = original_start
    while original_end < len(text.original) and ARABIC_MARKS.match(text.original[original_end]):
        original_end += 1
    return Span(original_start, original_end, text.original[original_start:original_end])


def detect_language(normalized_without_links: str) -> str:
    """Arabic when the message has at least as many Arabic letters as Latin ones, links excluded."""
    arabic = len(_ARABIC_LETTER.findall(normalized_without_links))
    latin = len(_LATIN_LETTER.findall(normalized_without_links))
    return "ar" if arabic > 0 and arabic >= latin else "en"
