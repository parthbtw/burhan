"""Look-alike Watch endpoints: POST /v1/lookalikes/generate and POST /v1/lookalikes/check."""

from fastapi import APIRouter, Depends, HTTPException

from burhan_engine.config import get_settings
from burhan_engine.domains.checker import LookalikeChecker
from burhan_engine.domains.fuzzers import registration_candidates
from burhan_engine.schemas import (
    LookalikeCandidate,
    LookalikesCheckRequest,
    LookalikesCheckResponse,
    LookalikesGenerateRequest,
    LookalikesGenerateResponse,
)
from burhan_engine.security import require_engine_key
from burhan_engine.training.lookalike_synth import is_valid_hostname, registrable

router = APIRouter(prefix="/v1/lookalikes", dependencies=[Depends(require_engine_key)])

# One checker per process, so its 6 hour cache is shared by every request.
checker = LookalikeChecker()


def _registrable_or_422(value: str) -> str:
    name = value.strip().lower().rstrip(".")
    if not is_valid_hostname(name) or registrable(name) != name:
        raise HTTPException(
            status_code=422,
            detail="Each domain must be a registrable domain name, for example fujairah.ae.",
        )
    return name


@router.post("/generate", response_model=LookalikesGenerateResponse)
def generate(request: LookalikesGenerateRequest) -> LookalikesGenerateResponse:
    name = request.domain.strip().lower().rstrip(".")
    if not is_valid_hostname(name) or not registrable(name):
        raise HTTPException(
            status_code=422,
            detail="The domain must be a domain name, for example fujairah.ae.",
        )
    official = registrable(name)
    return LookalikesGenerateResponse(
        official_domain=official,
        candidates=[
            LookalikeCandidate(candidate=candidate, fuzzer=fuzzer, similarity=score)
            for candidate, fuzzer, score in registration_candidates(official, request.limit)
        ],
    )


@router.post("/check", response_model=LookalikesCheckResponse)
async def check(request: LookalikesCheckRequest) -> LookalikesCheckResponse:
    names = [_registrable_or_422(value) for value in request.candidates]
    results = await checker.check(names, live=get_settings().live_lookups)
    return LookalikesCheckResponse(results=results)
