"""Deploys the Burhan Engine to a private Hugging Face Space, never printing a secret.

    pnpm engine:space

Reads HF_TOKEN from services/engine/.env (saved with pnpm secrets:set HF_TOKEN engine) and
ENGINE_API_KEY from apps/web/.env.local, so the web app and the Space share one engine key.
Uploads the engine code, the committed baseline models and the installed transformer
(services/engine/burhan_engine/models/artifacts/transformer), sets the Space secret and
variables, and writes the Space address to scratch output for the Vercel step.
"""

from __future__ import annotations

import json
import shutil
import sys
import tempfile
from pathlib import Path

from huggingface_hub import HfApi

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / "services" / "engine"
SPACE_NAME = "burhan-engine"
VARIABLES = {
    "DEMO_MODE": "true",
    "LIVE_LOOKUPS": "true",
    "REPLAY_MODE": "always",
    "LLM_CACHE": "true",
    "LOG_LEVEL": "info",
}
IGNORE = shutil.ignore_patterns("__pycache__", "*.pyc", ".pytest_cache", ".ruff_cache", ".transformer-*")


def read_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.removeprefix("export ").strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = json.loads(value) if value[0] == '"' else value[1:-1]
        values[key] = value
    return values


def main() -> int:
    engine_env = read_env(ENGINE / ".env")
    web_env = read_env(ROOT / "apps" / "web" / ".env.local")
    token = engine_env.get("HF_TOKEN", "")
    engine_key = web_env.get("ENGINE_API_KEY", "")
    if not token:
        print("HF_TOKEN is missing. Save it with: pbpaste | pnpm secrets:set HF_TOKEN engine")
        return 1
    if not engine_key:
        print("ENGINE_API_KEY is missing from apps/web/.env.local. Run pnpm secrets:gen first.")
        return 1
    transformer = ENGINE / "burhan_engine" / "models" / "artifacts" / "transformer"
    if not (transformer / "model.onnx").exists():
        print("The transformer is not installed. Run pnpm ml:fetch-transformer first.")
        return 1

    api = HfApi(token=token)
    owner = api.whoami()["name"]
    repo_id = f"{owner}/{SPACE_NAME}"
    api.create_repo(repo_id, repo_type="space", space_sdk="docker", private=True, exist_ok=True)
    print(f"Space ready: {repo_id} (private)")

    api.add_space_secret(repo_id, "ENGINE_API_KEY", engine_key)
    for key, value in VARIABLES.items():
        api.add_space_variable(repo_id, key, value)
    print("Set the engine key secret and variables:", ", ".join(VARIABLES))

    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        shutil.copy2(ENGINE / "Dockerfile", stage / "Dockerfile")
        shutil.copy2(ENGINE / "space" / "README.md", stage / "README.md")
        shutil.copy2(ENGINE / "pyproject.toml", stage / "pyproject.toml")
        shutil.copy2(ENGINE / "uv.lock", stage / "uv.lock")
        shutil.copytree(ENGINE / "burhan_engine", stage / "burhan_engine", ignore=IGNORE)
        print("Uploading the engine and models (the transformer is about 560 MB; this can take a while)...")
        api.upload_folder(
            repo_id=repo_id,
            repo_type="space",
            folder_path=str(stage),
            commit_message="Deploy the Burhan Engine",
        )

    host = f"https://{owner.lower().replace('_', '-').replace('.', '-')}-{SPACE_NAME}.hf.space"
    try:
        info = api.space_info(repo_id)
        found = getattr(info, "host", None)
        if found:
            host = found if found.startswith("http") else f"https://{found}"
    except Exception:  # noqa: BLE001 - the computed address is a safe fallback
        pass
    print(f"Uploaded. The Space builds now; its address is {host}")
    (ENGINE / ".space-url").write_text(host + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
