"""Fusion table and the /v1/analyze and /v1/score endpoints."""

import pytest
from fastapi.testclient import TestClient

import burhan_engine.models as registry
from burhan_engine import security
from burhan_engine.config import Settings
from burhan_engine.main import app
from burhan_engine.routers import analyze as analyze_router
from burhan_engine.schemas import AnalyzeMessageResponse, AnalyzeUrlResponse, ScoreResponse
from burhan_engine.scoring.fusion import fuse

KEY = "test-engine-key-0123456789abcdef0123"
HERO = (
    "Fujairah Finance Dept: You have a pending fee refund of AED 350. Claim it within 24 hours "
    "or it will be cancelled: https://fujairah-refund.com/claim"
)
REGISTRY = {
    "official_domains": [{"domain": "fujairah.ae", "entity_slug": "fujairah-finance"}],
    "official_senders": [{"sender_id": "FUJFINANCE", "entity_slug": "fujairah-finance"}],
    "seal_adopted_entities": ["fujairah-finance"],
}


# Fusion


@pytest.mark.parametrize(
    ("s_url", "s_msg", "severities", "lookalike", "risk", "band", "verdict", "confidence"),
    [
        (0.0, 0.0, [], "none", 0.0, "not_verified", "not_verified", "high"),
        (0.0, 0.0, ["low"], "none", 0.05, "not_verified", "not_verified", "high"),
        (0.0, 0.0, ["medium", "medium"], "none", 0.3, "not_verified", "not_verified", "medium"),
        (0.0, 0.4, [], "none", 0.4, "suspicious", "suspicious", "low"),
        (0.0, 0.0, ["high", "high", "critical"], "none", 0.9, "suspicious_high", "suspicious", "high"),
        (0.0, 0.0, [], "close_match", 0.8, "suspicious_high", "suspicious", "medium"),
        (0.0, 0.0, [], "combosquat", 0.6, "suspicious", "suspicious", "low"),
        (0.5, 0.5, [], "none", 0.75, "suspicious_high", "suspicious", "medium"),
        (0.99, 0.99, ["critical", "critical"], "combosquat", 1.0, "suspicious_high", "suspicious", "high"),
    ],
)
def test_fusion_table(s_url, s_msg, severities, lookalike, risk, band, verdict, confidence):
    result = fuse(s_url, s_msg, severities, lookalike)
    assert result.risk == pytest.approx(risk, abs=1e-4)
    assert (result.band, result.verdict, result.confidence) == (band, verdict, confidence)


def test_flag_score_is_capped():
    assert fuse(0, 0, ["critical"] * 5, "none").s_flags == 0.9


def test_fusion_never_says_confirmed_fake():
    for severities in ([], ["critical"] * 4):
        assert fuse(1.0, 1.0, severities, "close_match").verdict != "confirmed_fake"


# Endpoints


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(security, "get_settings", lambda: Settings(engine_api_key=KEY, _env_file=None))
    # Fixed model scores so the endpoint tests do not depend on the trained artifacts.
    monkeypatch.setattr(analyze_router.engine_models, "message_score", lambda text: 0.97)
    monkeypatch.setattr(analyze_router.engine_models, "url_score", lambda url: 0.88)
    monkeypatch.setattr(
        analyze_router.engine_models,
        "versions",
        lambda: {"url": "url-test-1", "message": "msg-test-1"},
    )
    return TestClient(app)


def test_endpoints_need_the_engine_key(client):
    assert client.post("/v1/analyze/message", json={"text": "hi"}).status_code == 401
    assert (
        client.post("/v1/score", json={"red_flags": []}, headers={"x-engine-key": "wrong"}).status_code == 401
    )


def test_analyze_message_hero(client):
    response = client.post(
        "/v1/analyze/message", json={"text": HERO, "registry": REGISTRY}, headers={"x-engine-key": KEY}
    )
    assert response.status_code == 200
    body = AnalyzeMessageResponse.model_validate(response.json())
    assert body.language == "en"
    assert body.score == 0.97
    assert body.model_version == "msg-test-1"
    assert [flag.category for flag in body.red_flags] == [
        "reward_lure",
        "urgency",
        "threat_penalty",
        "lookalike_domain",
    ]
    assert [(item.type, item.value) for item in body.indicators] == [
        ("domain", "fujairah-refund.com"),
        ("url", "https://fujairah-refund.com/claim"),
    ]
    assert body.nearest_official is not None
    assert body.nearest_official.official_domain == "fujairah.ae"
    assert body.nearest_official.entity_slug == "fujairah-finance"
    assert body.nearest_official.technique == "combosquat"
    assert body.seal_code is None


def test_analyze_message_reports_seal_code_and_rules_only_version(client, monkeypatch):
    monkeypatch.setattr(analyze_router.engine_models, "message_score", lambda text: None)
    monkeypatch.setattr(analyze_router.engine_models, "versions", lambda: {"url": None, "message": None})
    response = client.post(
        "/v1/analyze/message",
        json={"text": "Your fee is due. Pay only through fujairah.ae. Burhan code: 7K4Q-2M9X"},
        headers={"x-engine-key": KEY},
    )
    body = response.json()
    assert body["seal_code"] == "7K4Q2M9X"
    assert body["score"] == 0.0
    assert body["model_version"] == analyze_router.RULES_ONLY_VERSION
    # Without a Registry slice the committed official list applies, so fujairah.ae is official.
    assert body["red_flags"] == []


def test_analyze_url(client):
    response = client.post(
        "/v1/analyze/url",
        json={"url": "https://fujairah-refund.com/claim", "registry": REGISTRY},
        headers={"x-engine-key": KEY},
    )
    assert response.status_code == 200
    body = AnalyzeUrlResponse.model_validate(response.json())
    assert body.registrable_domain == "fujairah-refund.com"
    assert body.score == 0.88
    assert body.model_version == "url-test-1"
    assert [flag.category for flag in body.red_flags] == ["lookalike_domain"]
    assert body.features
    assert body.nearest_official is not None and body.nearest_official.technique == "combosquat"


def test_score_endpoint(client):
    response = client.post(
        "/v1/score",
        json={
            "s_url": 0.9,
            "s_msg": 0.9,
            "red_flags": [{"category": "lookalike_domain", "severity": "critical"}],
            "lookalike": "combosquat",
        },
        headers={"x-engine-key": KEY},
    )
    assert response.status_code == 200
    body = ScoreResponse.model_validate(response.json())
    assert body.verdict == "suspicious"
    assert body.band == "suspicious_high"
    assert body.components.s_lookalike == 0.6


def test_analyze_message_with_real_models(monkeypatch):
    """The committed baselines load and score the hero SMS as a likely scam."""
    monkeypatch.setattr(security, "get_settings", lambda: Settings(engine_api_key=KEY, _env_file=None))
    monkeypatch.setattr(registry, "get_settings", lambda: Settings(disable_transformer=True, _env_file=None))
    registry._reset()
    try:
        response = TestClient(app).post(
            "/v1/analyze/message", json={"text": HERO, "registry": REGISTRY}, headers={"x-engine-key": KEY}
        )
    finally:
        registry._reset()
    body = response.json()
    assert body["model_version"].startswith("msg-")
    assert body["score"] > 0.5
