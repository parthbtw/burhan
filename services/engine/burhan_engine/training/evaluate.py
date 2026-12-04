"""Re-evaluate the saved baseline artifacts and rewrite their metrics files and model cards.

Run from services/engine:

    uv run python -m burhan_engine.training.evaluate

Useful when the test splits change, or after editing the metrics or card templates, because it
regenerates every number without retraining. A model whose artifact or data is missing is
skipped with a message instead of failing the whole run.
"""

from __future__ import annotations

import argparse
import logging
from collections.abc import Sequence
from pathlib import Path

from burhan_engine.models.baseline import MESSAGE_MODEL_NAME, URL_MODEL_NAME, model_paths
from burhan_engine.models.url_features import DEFAULT_OFFICIAL_DOMAINS_PATH
from burhan_engine.training import common
from burhan_engine.training.train_message_model import evaluate_saved_message_model
from burhan_engine.training.train_url_model import evaluate_saved_url_model

logger = logging.getLogger(__name__)

MODELS = ("url", "message")


def _artifact_ready(artifacts_dir: Path, name: str) -> bool:
    return all(path.exists() for path in model_paths(artifacts_dir, name))


def evaluate_all(
    artifacts_dir: Path = common.DEFAULT_ARTIFACTS_DIR,
    cards_dir: Path = common.DEFAULT_CARDS_DIR,
    url_data_dir: Path = common.DEFAULT_URL_DATA_DIR,
    message_data_dir: Path = common.DEFAULT_MESSAGE_DATA_DIR,
    official_domains_path: Path = DEFAULT_OFFICIAL_DOMAINS_PATH,
    *,
    models: Sequence[str] = MODELS,
    n_jobs: int = -1,
    write_cards: bool = True,
) -> dict[str, Path | None]:
    """Metrics file written per model, or None when that model was skipped."""
    written: dict[str, Path | None] = {}
    if "url" in models:
        written["url"] = None
        if not _artifact_ready(artifacts_dir, URL_MODEL_NAME):
            logger.warning("skipping the URL model: no %s artifact in %s", URL_MODEL_NAME, artifacts_dir)
        else:
            try:
                evaluate_saved_url_model(
                    artifacts_dir,
                    cards_dir,
                    url_data_dir,
                    official_domains_path,
                    n_jobs=n_jobs,
                    write_card=write_cards,
                )
                written["url"] = artifacts_dir / f"{URL_MODEL_NAME}.metrics.json"
            except FileNotFoundError as exc:
                logger.warning("skipping the URL model: %s", exc)
    if "message" in models:
        written["message"] = None
        if not _artifact_ready(artifacts_dir, MESSAGE_MODEL_NAME):
            logger.warning(
                "skipping the message model: no %s artifact in %s", MESSAGE_MODEL_NAME, artifacts_dir
            )
        else:
            try:
                evaluate_saved_message_model(
                    artifacts_dir, cards_dir, message_data_dir, write_card=write_cards
                )
                written["message"] = artifacts_dir / f"{MESSAGE_MODEL_NAME}.metrics.json"
            except FileNotFoundError as exc:
                logger.warning("skipping the message model: %s", exc)
    return written


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Re-evaluate the saved baseline models without retraining.")
    parser.add_argument("--artifacts-dir", type=Path, default=common.DEFAULT_ARTIFACTS_DIR)
    parser.add_argument("--cards-dir", type=Path, default=common.DEFAULT_CARDS_DIR)
    parser.add_argument("--url-data-dir", type=Path, default=common.DEFAULT_URL_DATA_DIR)
    parser.add_argument("--message-data-dir", type=Path, default=common.DEFAULT_MESSAGE_DATA_DIR)
    parser.add_argument("--official-domains", type=Path, default=DEFAULT_OFFICIAL_DOMAINS_PATH)
    parser.add_argument("--models", nargs="+", choices=MODELS, default=list(MODELS))
    parser.add_argument("--n-jobs", type=int, default=-1)
    parser.add_argument("--no-cards", action="store_true", help="rewrite the metrics files only")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    written = evaluate_all(
        args.artifacts_dir,
        args.cards_dir,
        args.url_data_dir,
        args.message_data_dir,
        args.official_domains,
        models=args.models,
        n_jobs=args.n_jobs,
        write_cards=not args.no_cards,
    )
    for model, path in written.items():
        print(f"{model}: {common.display_path(path) if path else 'skipped'}")
    return 0 if any(written.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
