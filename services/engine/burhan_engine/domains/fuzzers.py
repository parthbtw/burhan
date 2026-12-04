"""Look-alike candidates of an official domain, for registration checks.

The fuzzers themselves live in burhan_engine.training.lookalike_synth, so training and serving
generate the same look-alikes. This module keeps only the candidates a third party could register:
subdomain_abuse (fujairah.ae.secure-pay.xyz) is a URL pattern, not a registrable name, so it is
detected in links and never generated here. Nothing here resolves or visits a candidate.
"""

from __future__ import annotations

import idna
from rapidfuzz.distance import Levenshtein

from burhan_engine.training.lookalike_synth import _CYRILLIC, generate, registrable

# Fuzzers whose output is not a registrable name. subdomain_abuse is excluded on purpose.
EXCLUDED_FUZZERS = frozenset({"subdomain_abuse"})

# Cyrillic letters back to the Latin letters they imitate, so an IDN homoglyph scores as close.
_LATIN_OF = {cyrillic: latin for latin, cyrillic in _CYRILLIC.items()}


def skeleton(domain: str) -> str:
    """The domain as a reader sees it: punycode decoded, look-alike Cyrillic letters mapped to Latin."""
    labels = []
    for label in domain.lower().split("."):
        if label.startswith("xn--"):
            try:
                label = idna.decode(label)
            except idna.IDNAError:
                pass
        labels.append("".join(_LATIN_OF.get(char, char) for char in label))
    return ".".join(labels)


def similarity(candidate: str, official: str) -> float:
    """Normalised edit similarity (0 to 1) between the skeletons of the two domains.

    A different name never scores 1.0, even when it renders the same (an IDN homoglyph).
    """
    if candidate.lower() == official.lower():
        return 1.0
    return min(0.99, round(Levenshtein.normalized_similarity(skeleton(candidate), skeleton(official)), 3))


def registration_candidates(domain: str, limit: int) -> list[tuple[str, str, float]]:
    """Up to limit (candidate, fuzzer, similarity) triples for an official domain.

    The order comes from lookalike_synth.generate: deterministic and balanced across fuzzers, so a
    short limit still covers every technique. Every candidate is its own registrable domain.
    """
    official = registrable(domain.strip().lower().rstrip("."))
    out: list[tuple[str, str, float]] = []
    for candidate, fuzzer in generate(official):
        if fuzzer in EXCLUDED_FUZZERS or registrable(candidate) != candidate:
            continue
        out.append((candidate, fuzzer, similarity(candidate, official)))
        if len(out) >= limit:
            break
    return out
