"""FastAPI app for the Burhan Engine."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from burhan_engine import __version__
from burhan_engine import models as engine_models
from burhan_engine.config import get_settings
from burhan_engine.routers import analyze as analyze_router
from burhan_engine.routers import lookalikes
from burhan_engine.schemas import HealthModels, HealthResponse


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    # Uvicorn configures only its own loggers; without this the "models ready" line never shows.
    logging.basicConfig(
        level=get_settings().log_level.upper(),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    # Load once before serving, so the first check does not wait for a large ONNX file to load.
    engine_models.load_models()
    yield


app = FastAPI(title="Burhan Engine", version=__version__, lifespan=lifespan)
app.include_router(analyze_router.router)
app.include_router(lookalikes.router)


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    settings = get_settings()
    loaded = engine_models.versions()
    return HealthResponse(
        status="ok",
        version=__version__,
        models=HealthModels(url=loaded["url"], message=loaded["message"]),
        demo_mode=settings.demo_mode,
        replay_mode=settings.replay_mode,
        live_lookups=settings.live_lookups,
    )
