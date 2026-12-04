"""Red-flag detectors.

Deterministic English and Arabic phrase rules from lexicons/en.yaml and lexicons/ar.yaml, plus
the link, hidden-character, and sender checks. Ported from the web stand-in
(apps/web/lib/demo/analyzer.ts) so both sides find the same warning signs at the same offsets.
Seal checks stay on the web side, where the Seal records live.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import yaml

from burhan_engine.domains.matcher import Nearest, OfficialEntry, find_nearest_official
from burhan_engine.text.extract import (
    SHORTENER_DOMAINS,
    Extraction,
    LinkFinding,
    overlaps,
    split_domain,
)
from burhan_engine.text.normalize import HIDDEN_CHARACTERS, Span, fold_for_matching, to_original_span

LEXICON_DIR = Path(__file__).resolve().parent / "lexicons"
CATEGORY_ORDER = ("urgency", "threat_penalty", "reward_lure", "payment_request", "credential_request")

# Python's \w covers letters and digits in every script; [^\W_] drops the underscore.
_EDGE_BEFORE = r"(?<![^\W_])"
_EDGE_AFTER = r"(?![^\W_])"
_AMOUNT = r"\d[\d,]*(?:\.\d+)?"
_ARABIC_WORD = "[ء-ي]*"


@dataclass(frozen=True)
class LexiconRule:
    category: str
    severity: str
    reason_code: str
    language: str
    pattern: re.Pattern[str]


@dataclass(frozen=True)
class Flag:
    category: str
    matched_text: str
    start: int
    end: int
    severity: str
    reason_code: str

    def as_dict(self) -> dict[str, object]:
        return {
            "category": self.category,
            "matched_text": self.matched_text,
            "start": self.start,
            "end": self.end,
            "severity": self.severity,
            "reason_code": self.reason_code,
        }


def compile_rule_pattern(source: str, language: str) -> re.Pattern[str]:
    # Arabic phrases are folded like the message text before the placeholders go in.
    folded = fold_for_matching(source) if language == "ar" else source
    # Folding lowercases the placeholders too, so both spellings are replaced.
    for placeholder, value in (("{AMOUNT}", _AMOUNT), ("{ARABIC_WORD}", _ARABIC_WORD)):
        folded = folded.replace(placeholder, value).replace(placeholder.lower(), value)
    body = folded
    return re.compile(f"{_EDGE_BEFORE}(?:{body}){_EDGE_AFTER}")


@lru_cache(maxsize=1)
def load_lexicons() -> tuple[LexiconRule, ...]:
    """All rules in the web order: by category, English before Arabic, file order inside."""
    rules: list[tuple[int, int, int, LexiconRule]] = []
    for language_rank, language in enumerate(("en", "ar")):
        data = yaml.safe_load((LEXICON_DIR / f"{language}.yaml").read_text(encoding="utf-8"))
        for position, raw in enumerate(data["rules"]):
            rule = LexiconRule(
                category=raw["category"],
                severity=raw["severity"],
                reason_code=raw["reason_code"],
                language=language,
                pattern=compile_rule_pattern(raw["pattern"], language),
            )
            rules.append((CATEGORY_ORDER.index(rule.category), language_rank, position, rule))
    rules.sort(key=lambda item: item[:3])
    return tuple(item[3] for item in rules)


def lexicon_flags(extraction: Extraction) -> list[Flag]:
    """One flag per rule kind at most: the first match that does not touch a link or code."""
    blocked: list[Span | tuple[int, int]] = [link.full_span for link in extraction.links]
    blocked += [span for _, span in extraction.emails]
    if extraction.seal:
        blocked.append((extraction.seal.start, extraction.seal.end))
    flags: list[Flag] = []
    seen: set[str] = set()
    for rule in load_lexicons():
        key = f"{rule.category}:{rule.reason_code}"
        if key in seen:
            continue
        for match in rule.pattern.finditer(extraction.text.normalized):
            span = to_original_span(extraction.text, match.start(), match.end())
            if any(overlaps(other, span) for other in blocked):
                continue
            if any(overlaps((flag.start, flag.end), span) for flag in flags):
                continue
            flags.append(
                Flag(rule.category, span.text, span.start, span.end, rule.severity, rule.reason_code)
            )
            seen.add(key)
            break
    return flags


def is_official_host(host: str, officials: list[OfficialEntry]) -> bool:
    return any(host == entry.domain or host.endswith(f".{entry.domain}") for entry in officials)


@dataclass(frozen=True)
class LinkAssessment:
    link: LinkFinding
    official: bool
    nearest: Nearest | None
    shortener: bool


def assess_links(extraction: Extraction, officials: list[OfficialEntry]) -> list[LinkAssessment]:
    out: list[LinkAssessment] = []
    for link in extraction.links:
        if is_official_host(link.host, officials):
            out.append(LinkAssessment(link, True, None, False))
            continue
        parts = None if link.is_ip else split_domain(link.host)
        nearest = find_nearest_official(parts, officials) if parts else None
        out.append(LinkAssessment(link, False, nearest, link.registrable in SHORTENER_DOMAINS))
    return out


def link_flags(assessments: list[LinkAssessment]) -> list[Flag]:
    flags: list[Flag] = []
    flagged: set[str] = set()
    for entry in assessments:
        if entry.official or entry.link.host in flagged:
            continue
        flagged.add(entry.link.host)
        span = entry.link.host_span
        if entry.nearest:
            category, severity, reason = (
                "lookalike_domain",
                "critical",
                f"lookalike_{entry.nearest.technique}",
            )
        elif entry.shortener:
            category, severity, reason = "shortened_link", "medium", "shortened_link"
        else:
            category, severity, reason = "suspicious_link", "high", "link_not_in_registry"
        flags.append(Flag(category, span.text, span.start, span.end, severity, reason))
    return flags


def hidden_character_flag(extraction: Extraction) -> Flag | None:
    if not extraction.text.has_hidden_characters:
        return None
    found = HIDDEN_CHARACTERS.search(extraction.text.original)
    at = found.start() if found else 0
    return Flag("hidden_characters", "", at, at, "medium", "hidden_characters")


def detect(extraction: Extraction, officials: list[OfficialEntry]) -> tuple[list[Flag], list[LinkAssessment]]:
    """Every engine-side red flag, ordered by position in the original text."""
    assessments = assess_links(extraction, officials)
    flags = lexicon_flags(extraction) + link_flags(assessments)
    hidden = hidden_character_flag(extraction)
    if hidden:
        flags.append(hidden)
    flags.sort(key=lambda flag: (flag.start, flag.end))
    return flags, assessments
