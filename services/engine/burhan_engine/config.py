"""Settings read from the environment."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# The committed baseline artifacts live inside the package, so the default works from any
# working directory and inside the Docker image.
DEFAULT_MODELS_DIR = Path(__file__).resolve().parent / "models" / "artifacts"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    engine_api_key: str = ""
    demo_mode: bool = True
    replay_mode: Literal["auto", "always", "never"] = "always"
    replay_speed: float = 1.0
    live_lookups: bool = False
    llm_cache: bool = True
    log_level: str = "info"
    openai_api_key: str = ""
    openai_model_agent: str = "gpt-6-astra"
    openai_model_fast: str = "gpt-6-luna"
    # Folder with the baseline artifacts and the optional transformer/ subfolder (MODELS_DIR).
    models_dir: Path = DEFAULT_MODELS_DIR
    # DISABLE_TRANSFORMER=true forces the TF-IDF baseline, for example to compare the two live.
    disable_transformer: bool = False

    @field_validator("models_dir", mode="before")
    @classmethod
    def _empty_models_dir_means_default(cls, value: object) -> object:
        # MODELS_DIR= in an env file must not turn into the current working directory.
        if value is None or (isinstance(value, str) and not value.strip()):
            return DEFAULT_MODELS_DIR
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
