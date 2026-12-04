"""Validates the shared engine fixtures against the pydantic models.

The same files are validated against the zod schemas in apps/web/tests/contracts.test.ts.
If either side fails, the contract has drifted.
"""

import json
from pathlib import Path

import pytest
from pydantic import TypeAdapter, ValidationError

from burhan_engine import schemas

MOCKS = Path(__file__).resolve().parents[3] / "apps" / "web" / "lib" / "contracts" / "mocks" / "engine"

FIXTURES = {
    "health.json": schemas.HealthResponse,
    "analyze-message.hero.json": schemas.AnalyzeMessageResponse,
    "analyze-url.hero.json": schemas.AnalyzeUrlResponse,
    "score.hero.json": schemas.ScoreResponse,
    "explain.hero.json": schemas.ExplainResponse,
    "cluster.hero.json": schemas.ClusterResponse,
    "lookalikes-generate.fujairah.json": schemas.LookalikesGenerateResponse,
    "lookalikes-check.demo.json": schemas.LookalikesCheckResponse,
    "investigate-events.hero.json": list[schemas.InvestigationEvent],
}


def test_every_fixture_has_a_model():
    assert sorted(p.name for p in MOCKS.glob("*.json")) == sorted(FIXTURES)


@pytest.mark.parametrize("name", sorted(FIXTURES))
def test_fixture_matches_model(name: str):
    data = json.loads((MOCKS / name).read_text(encoding="utf-8"))
    TypeAdapter(FIXTURES[name]).validate_python(data)


def test_score_model_cannot_say_confirmed_fake():
    data = json.loads((MOCKS / "score.hero.json").read_text(encoding="utf-8"))
    data["verdict"] = "confirmed_fake"
    with pytest.raises(ValidationError):
        schemas.ScoreResponse.model_validate(data)


def test_unknown_fields_are_rejected():
    data = json.loads((MOCKS / "health.json").read_text(encoding="utf-8"))
    data["surprise"] = True
    with pytest.raises(ValidationError):
        schemas.HealthResponse.model_validate(data)
