from fastapi import HTTPException
from fastapi.testclient import TestClient

import burhan_engine.models as registry
from burhan_engine import security
from burhan_engine.config import Settings
from burhan_engine.main import app


def test_health_returns_ok_without_a_key(monkeypatch, tmp_path):
    # Point the model registry at an empty folder so this test does not depend on committed artifacts.
    empty = Settings(models_dir=tmp_path, _env_file=None)
    monkeypatch.setattr(registry, "get_settings", lambda: empty)
    registry._reset()
    try:
        response = TestClient(app).get("/health")
    finally:
        registry._reset()
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["models"] == {"url": None, "message": None}


def _check(monkeypatch, configured: str, supplied: str) -> bool:
    monkeypatch.setattr(security, "get_settings", lambda: Settings(engine_api_key=configured, _env_file=None))
    try:
        security.require_engine_key(supplied)
    except HTTPException as error:
        assert error.status_code == 401
        return False
    return True


def test_engine_key_check(monkeypatch):
    assert _check(monkeypatch, "secret-key", "secret-key") is True
    assert _check(monkeypatch, "secret-key", "wrong") is False
    assert _check(monkeypatch, "secret-key", "") is False


def test_unset_engine_key_never_grants_access(monkeypatch):
    assert _check(monkeypatch, "", "") is False


def test_empty_models_dir_falls_back_to_the_package_default(monkeypatch):
    from burhan_engine.config import DEFAULT_MODELS_DIR

    monkeypatch.setenv("MODELS_DIR", "")
    assert Settings(_env_file=None).models_dir == DEFAULT_MODELS_DIR
    monkeypatch.setenv("MODELS_DIR", "/tmp/somewhere")
    assert str(Settings(_env_file=None).models_dir) == "/tmp/somewhere"
