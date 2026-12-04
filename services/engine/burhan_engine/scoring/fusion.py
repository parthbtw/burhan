"""Risk fusion.

The rule-based verdicts (Registry, Seal, human-confirmed indicators) are applied by the web
server. This module only fuses model and rule scores, so its verdict is at most "suspicious":
the model never produces confirmed_fake on its own (rule 3.5.8).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

SEVERITY_WEIGHTS = {"low": 0.05, "medium": 0.15, "high": 0.30, "critical": 0.50}
LOOKALIKE_SCORES = {"close_match": 0.8, "combosquat": 0.6, "none": 0.0}
FLAGS_CAP = 0.9
HIGH_BAND = 0.70
SUSPICIOUS_BAND = 0.40

Band = Literal["suspicious_high", "suspicious", "not_verified"]


@dataclass(frozen=True)
class Fusion:
    risk: float
    band: Band
    verdict: Literal["suspicious", "not_verified"]
    confidence: Literal["low", "medium", "high"]
    s_url: float
    s_msg: float
    s_flags: float
    s_lookalike: float


def _clamp(value: float) -> float:
    return min(1.0, max(0.0, value))


def fuse(s_url: float, s_msg: float, severities: list[str], lookalike: str) -> Fusion:
    s_url = _clamp(s_url)
    s_msg = _clamp(s_msg)
    s_flags = min(FLAGS_CAP, sum(SEVERITY_WEIGHTS[severity] for severity in severities))
    s_lookalike = LOOKALIKE_SCORES[lookalike]
    risk = 1 - (1 - s_url) * (1 - s_msg) * (1 - s_flags) * (1 - s_lookalike)
    risk = _clamp(round(risk, 4))
    band: Band
    if risk >= HIGH_BAND:
        band = "suspicious_high"
    elif risk >= SUSPICIOUS_BAND:
        band = "suspicious"
    else:
        band = "not_verified"
    # Model-based confidence grows with the distance of the risk from 0.5 (same thresholds as
    # confidenceForRisk in apps/web/lib/verdict.ts), rounded so 0.7 and 0.3 sit on the boundary.
    distance = round(abs(risk - 0.5), 4)
    confidence: Literal["low", "medium", "high"] = (
        "high" if distance >= 0.4 else "medium" if distance >= 0.2 else "low"
    )
    return Fusion(
        risk=risk,
        band=band,
        verdict="not_verified" if band == "not_verified" else "suspicious",
        confidence=confidence,
        s_url=s_url,
        s_msg=s_msg,
        s_flags=round(s_flags, 4),
        s_lookalike=s_lookalike,
    )
