"""POST /v1/analyze/message, POST /v1/analyze/url, and POST /v1/score.

The models and rules decide scores here; nothing in this router calls an LLM. Logs never carry
the analysed text.
"""

from __future__ import annotations

import logging
from functools import lru_cache

from fastapi import APIRouter, Depends

from burhan_engine import models as engine_models
from burhan_engine.domains.matcher import Nearest, OfficialEntry
from burhan_engine.models.url_features import (
    DEFAULT_OFFICIAL_DOMAINS_PATH,
    OfficialIndex,
    featurize,
    read_domain_list,
)
from burhan_engine.schemas import (
    AnalyzeMessageRequest,
    AnalyzeMessageResponse,
    AnalyzeUrlRequest,
    AnalyzeUrlResponse,
    ExtractedIndicator,
    NearestOfficial,
    RedFlag,
    RegistryContext,
    ScoreComponents,
    ScoreRequest,
    ScoreResponse,
)
from burhan_engine.scoring.fusion import fuse
from burhan_engine.security import require_engine_key
from burhan_engine.text.detectors import Flag, LinkAssessment, detect
from burhan_engine.text.extract import Extraction, extract, format_uae_phone

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/v1", dependencies=[Depends(require_engine_key)])

# Reported when no model is loaded, so the web side can tell rules-only scores apart.
RULES_ONLY_VERSION = "rules-only"


@lru_cache(maxsize=1)
def _default_officials() -> tuple[OfficialEntry, ...]:
    # Without a Registry slice from the caller, the committed official list is the reference.
    # Its entries carry no entity, so the slug stays empty.
    return tuple(OfficialEntry(domain, "") for domain in read_domain_list(DEFAULT_OFFICIAL_DOMAINS_PATH))


def officials_from(registry: RegistryContext | None) -> list[OfficialEntry]:
    if registry is None:
        return list(_default_officials())
    return [OfficialEntry(row.domain.lower(), row.entity_slug) for row in registry.official_domains]


def _nearest_contract(nearest: Nearest | None) -> NearestOfficial | None:
    if nearest is None:
        return None
    return NearestOfficial(
        official_domain=nearest.official_domain,
        entity_slug=nearest.entity_slug,
        distance=nearest.distance,
        skeleton_distance=nearest.skeleton_distance,
        similarity=nearest.similarity,
        technique=nearest.technique,  # type: ignore[arg-type]
    )


def best_nearest(assessments: list[LinkAssessment]) -> Nearest | None:
    """A close match beats a combosquat; otherwise the first look-alike in the text."""
    found = [entry.nearest for entry in assessments if not entry.official and entry.nearest]
    found.sort(key=lambda nearest: nearest.kind != "close_match")
    return found[0] if found else None


def list_indicators(extraction: Extraction) -> list[ExtractedIndicator]:
    """Indicators in the order they appear, without duplicates."""
    out: list[ExtractedIndicator] = []

    def push(kind: str, value: str, display: str) -> None:
        if not any(item.type == kind and item.value == value for item in out):
            out.append(ExtractedIndicator(type=kind, value=value, display_value=display))  # type: ignore[arg-type]

    for link in extraction.links:
        push("ip" if link.is_ip else "domain", link.registrable, link.registrable)
        if link.url:
            push("url", link.url, link.url)
    for value, _span in extraction.emails:
        push("email", value, value)
    for phone in extraction.phones:
        push("phone", phone.e164, format_uae_phone(phone.e164))
    for iban in extraction.ibans:
        push("iban", iban.value, iban.display)
    return out


def _flags(flags: list[Flag]) -> list[RedFlag]:
    return [RedFlag.model_validate(flag.as_dict()) for flag in flags]


def _version(kind: str) -> str:
    return engine_models.versions()[kind] or RULES_ONLY_VERSION


@router.post("/analyze/message", response_model=AnalyzeMessageResponse)
def analyze_message(body: AnalyzeMessageRequest) -> AnalyzeMessageResponse:
    extraction = extract(body.text)
    flags, assessments = detect(extraction, officials_from(body.registry))
    score = engine_models.message_score(body.text)
    return AnalyzeMessageResponse(
        language=extraction.language,  # type: ignore[arg-type]
        score=score if score is not None else 0.0,
        model_version=_version("message"),
        red_flags=_flags(flags),
        indicators=list_indicators(extraction),
        nearest_official=_nearest_contract(best_nearest(assessments)),
        seal_code=extraction.seal.code if extraction.seal else None,
    )


@router.post("/analyze/url", response_model=AnalyzeUrlResponse)
def analyze_url(body: AnalyzeUrlRequest) -> AnalyzeUrlResponse:
    officials = officials_from(body.registry)
    extraction = extract(body.url.strip())
    flags, assessments = detect(extraction, officials)
    link_flags = [
        flag for flag in flags if flag.category in ("lookalike_domain", "suspicious_link", "shortened_link")
    ]
    first = extraction.links[0] if extraction.links else None
    index = OfficialIndex.from_domains([entry.domain for entry in officials] or ["fujairah.ae"])
    features = {name: round(float(value), 4) for name, value in featurize(body.url, index).items()}
    score = engine_models.url_score(body.url.strip())
    return AnalyzeUrlResponse(
        registrable_domain=first.registrable if first else body.url.strip().lower(),
        score=score if score is not None else 0.0,
        model_version=_version("url"),
        features=features,
        red_flags=_flags(link_flags),
        indicators=list_indicators(extraction),
        nearest_official=_nearest_contract(best_nearest(assessments)),
    )


@router.post("/score", response_model=ScoreResponse)
def score(body: ScoreRequest) -> ScoreResponse:
    result = fuse(body.s_url, body.s_msg, [flag.severity for flag in body.red_flags], body.lookalike)
    return ScoreResponse(
        risk=result.risk,
        band=result.band,
        verdict=result.verdict,
        confidence=result.confidence,
        components=ScoreComponents(
            s_url=result.s_url,
            s_msg=result.s_msg,
            s_flags=result.s_flags,
            s_lookalike=result.s_lookalike,
        ),
    )
