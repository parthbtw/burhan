"""Tests for the model registry (burhan_engine.models) and the transformer scorer.

Most transformer tests use a real tokenizers file and a fake onnxruntime session, so they run
without any exported model. One group uses a copy of a real exported ONNX model (the notebook's
smoke export) and skips with a reason when none is available.
"""

from __future__ import annotations

import json
import logging
import math
import os
import shutil
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient
from tiny_model import materialized_fixture

import burhan_engine.models as registry
from burhan_engine.config import DEFAULT_MODELS_DIR, Settings
from burhan_engine.models import baseline, transformer
from burhan_engine.models.transformer import (
    PROB_CEIL,
    PROB_FLOOR,
    REQUIRED_FILES,
    TransformerConfig,
    TransformerLoadError,
    TransformerScoreError,
    TransformerScorer,
    default_thread_count,
    resolve_feeds,
    softmax_positive,
)

# A real exported model, used only by the tests marked with needs_real_model. Point the variable
# at any Colab output folder; by default the committed tiny smoke export is used.
REAL_MODEL_ENV = "BURHAN_TEST_TRANSFORMER_DIR"


def real_model_dir() -> Path | None:
    override = os.environ.get(REAL_MODEL_ENV)
    # Default: the committed tiny smoke export of the Colab notebook (about 3 MB), unpacked once.
    fixture = materialized_fixture()
    candidates = [Path(override)] if override else ([fixture] if fixture else [])
    for candidate in candidates:
        if all((candidate / name).is_file() for name in REQUIRED_FILES):
            return candidate
    return None


needs_real_model = pytest.mark.skipif(
    real_model_dir() is None,
    reason=f"no exported transformer found; set {REAL_MODEL_ENV} to a folder holding model.onnx, "
    "tokenizer.json and burhan_model.json (for example the notebook smoke export)",
)

CONTRACT: dict[str, Any] = {
    "version": "msg-fake-2026-11-10",
    "base_model": "test/fake",
    "max_length": 8,
    "temperature": 1.0,
    "threshold": 0.5,
    "labels": ["legit", "scam"],
    "input_names": ["input_ids", "attention_mask"],
    "positive_index": 1,
    "metrics_summary": {"test_macro_f1": 0.9, "threshold_precision_0_95": None},
}

VOCAB = {"<pad>": 0, "<unk>": 1, "pay": 2, "now": 3, "refund": 4, "hello": 5, "friend": 6}


# Fixtures and helpers


@pytest.fixture(autouse=True)
def fresh_registry() -> Iterator[None]:
    registry._reset()
    yield
    registry._reset()


def use_settings(
    monkeypatch: pytest.MonkeyPatch, models_dir: Path, *, disable_transformer: bool = False
) -> None:
    settings = Settings(models_dir=models_dir, disable_transformer=disable_transformer, _env_file=None)
    monkeypatch.setattr(registry, "get_settings", lambda: settings)


def stub_baselines(
    monkeypatch: pytest.MonkeyPatch,
    *,
    url: tuple[Callable[[str], float], str] | None = None,
    message: tuple[Callable[[str], float], str] | None = None,
    calls: list[str] | None = None,
) -> None:
    def load_url(artifacts_dir: Path, *args: Any, **kwargs: Any) -> tuple[Callable[[str], float], str] | None:
        if calls is not None:
            calls.append("url")
        return url

    def load_message(artifacts_dir: Path) -> tuple[Callable[[str], float], str] | None:
        if calls is not None:
            calls.append("message")
        return message

    monkeypatch.setattr(baseline, "load_url_model", load_url)
    monkeypatch.setattr(baseline, "load_message_model", load_message)


class FakeScorer:
    def __init__(self, version: str, score: Callable[[str], float]) -> None:
        self.version = version
        self._score = score

    def predict(self, text: str) -> float:
        return self._score(text)


def stub_transformer(monkeypatch: pytest.MonkeyPatch, scorer: FakeScorer | Exception) -> list[Path]:
    """Replace TransformerScorer.load; returns the folders it was asked to load."""
    seen: list[Path] = []

    def load(directory: Path, **kwargs: Any) -> FakeScorer:
        seen.append(Path(directory))
        if isinstance(scorer, Exception):
            raise scorer
        return scorer

    monkeypatch.setattr(TransformerScorer, "load", staticmethod(load))
    return seen


def write_tokenizer(path: Path) -> None:
    from tokenizers import Tokenizer, models, pre_tokenizers

    tokenizer = Tokenizer(models.WordLevel(vocab=VOCAB, unk_token="<unk>"))
    tokenizer.pre_tokenizer = pre_tokenizers.Whitespace()
    tokenizer.save(str(path))


def write_transformer_dir(directory: Path, **overrides: Any) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    write_tokenizer(directory / "tokenizer.json")
    (directory / "model.onnx").write_bytes(b"not used: the session is faked")
    (directory / "burhan_model.json").write_text(json.dumps({**CONTRACT, **overrides}), encoding="utf-8")
    return directory


class FakeArg:
    def __init__(self, name: str, onnx_type: str = "tensor(int64)") -> None:
        self.name = name
        self.type = onnx_type


class FakeSession:
    """Stands in for onnxruntime.InferenceSession and records what it was fed."""

    def __init__(
        self,
        inputs: tuple[str, ...] = ("input_ids", "attention_mask"),
        *,
        outputs: tuple[str, ...] = ("logits",),
        input_type: str = "tensor(int64)",
        logits: Callable[[dict[str, np.ndarray]], np.ndarray] | None = None,
    ) -> None:
        self._inputs = [FakeArg(name, input_type) for name in inputs]
        self._outputs = [FakeArg(name, "tensor(float)") for name in outputs]
        self._logits = logits or (lambda feeds: np.tile([0.0, math.log(3.0)], (len(feeds["input_ids"]), 1)))
        self.feeds: list[dict[str, np.ndarray]] = []

    def get_inputs(self) -> list[FakeArg]:
        return self._inputs

    def get_outputs(self) -> list[FakeArg]:
        return self._outputs

    def run(self, output_names: list[str], feeds: dict[str, np.ndarray]) -> list[np.ndarray]:
        self.feeds.append(feeds)
        return [np.asarray(self._logits(feeds), dtype=np.float32)]


def fake_session(monkeypatch: pytest.MonkeyPatch, session: FakeSession) -> list[tuple[Path, int]]:
    created: list[tuple[Path, int]] = []

    def create(model_path: Path, threads: int) -> FakeSession:
        created.append((model_path, threads))
        return session

    monkeypatch.setattr(transformer, "_create_session", create)
    return created


def copy_real_model(dest: Path) -> Path:
    source = real_model_dir()
    assert source is not None
    dest.mkdir(parents=True)
    for name in REQUIRED_FILES:
        shutil.copyfile(source / name, dest / name)
    return dest


def write_real_message_baseline(models_dir: Path) -> None:
    """A tiny but genuine TF-IDF plus logistic regression bundle in the layout baseline.py reads."""
    import joblib
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline

    from burhan_engine.training.common import NORMALIZER_VERSION, normalize_text

    texts = [
        "pay now to claim your refund",
        "your refund is pending pay the fee now",
        "urgent pay now or your account is suspended",
        "hello friend see you at lunch",
        "your appointment is confirmed for sunday",
        "thanks for visiting the centre today",
    ]
    labels = [1, 1, 1, 0, 0, 0]
    pipeline = make_pipeline(TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 4)), LogisticRegression())
    pipeline.fit([normalize_text(text) for text in texts], labels)
    models_dir.mkdir(parents=True, exist_ok=True)
    bundle = {
        "format": baseline.BUNDLE_FORMAT,
        "name": baseline.MESSAGE_MODEL_NAME,
        "version": "msg-tfidf-lr-test",
        "model": pipeline,
        "threshold": 0.5,
        "normalizer": NORMALIZER_VERSION,
    }
    joblib.dump(bundle, models_dir / f"{baseline.MESSAGE_MODEL_NAME}.joblib")
    meta = {"version": "msg-tfidf-lr-test", "threshold": 0.5}
    (models_dir / f"{baseline.MESSAGE_MODEL_NAME}.json").write_text(json.dumps(meta), encoding="utf-8")


# Transformer maths and config


def test_softmax_positive_applies_temperature_and_index() -> None:
    logits = np.array([[0.0, math.log(3.0)]])
    assert softmax_positive(logits, 1.0, 1)[0] == pytest.approx(0.75)
    assert softmax_positive(logits, 2.0, 1)[0] == pytest.approx(math.sqrt(3) / (1 + math.sqrt(3)))
    assert softmax_positive(logits, 1.0, 0)[0] == pytest.approx(0.25)


def test_softmax_positive_is_stable_and_clipped() -> None:
    logits = np.array([[1000.0, -1000.0], [-1000.0, 1000.0]])
    probs = softmax_positive(logits, 1.0, 1)
    assert probs.tolist() == [PROB_FLOOR, PROB_CEIL]


@pytest.mark.parametrize(
    "logits",
    [np.array([0.0, 1.0]), np.array([[0.0, float("nan")]]), np.array([[0.0]])],
    ids=["one-dimensional", "nan", "index-out-of-range"],
)
def test_softmax_positive_rejects_unusable_logits(logits: np.ndarray) -> None:
    with pytest.raises(TransformerScoreError):
        softmax_positive(logits, 1.0, 1)


@pytest.mark.parametrize(("cpus", "expected"), [(None, 2), (1, 2), (4, 2), (6, 3), (8, 4), (64, 4)])
def test_default_thread_count_stays_between_two_and_four(
    monkeypatch: pytest.MonkeyPatch, cpus: int | None, expected: int
) -> None:
    monkeypatch.setattr(os, "cpu_count", lambda: None)
    assert default_thread_count(cpus) == expected


def test_baseline_and_transformer_share_probability_bounds() -> None:
    assert (PROB_FLOOR, PROB_CEIL) == (baseline.PROB_FLOOR, baseline.PROB_CEIL)
    assert registry.TRANSFORMER_DIRNAME == transformer.TRANSFORMER_DIRNAME


def test_config_reads_the_notebook_layout_and_ignores_extra_keys() -> None:
    raw = {**CONTRACT, "output_name": "logits", "pad_token_id": 1, "onnx_opset": 17, "created_at": "x"}
    config = TransformerConfig.from_mapping(raw)
    assert config.version == "msg-fake-2026-11-10"
    assert config.labels == ("legit", "scam")
    assert config.input_names == ("input_ids", "attention_mask")
    assert config.output_name == "logits"
    assert config.pad_token_id == 1
    assert config.metrics_summary["threshold_precision_0_95"] is None


def test_config_treats_null_metrics_summary_as_empty() -> None:
    assert TransformerConfig.from_mapping({**CONTRACT, "metrics_summary": None}).metrics_summary == {}
    without = {key: value for key, value in CONTRACT.items() if key != "metrics_summary"}
    assert TransformerConfig.from_mapping(without).metrics_summary == {}


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("version", ""),
        ("version", 7),
        ("base_model", None),
        ("max_length", 0),
        ("max_length", True),
        ("max_length", 12.5),
        ("temperature", 0),
        ("temperature", -1.0),
        ("temperature", "1.0"),
        ("temperature", True),
        ("temperature", float("nan")),
        ("threshold", 1.5),
        ("threshold", float("inf")),
        ("labels", ["legit"]),
        ("labels", ["scam", "scam"]),
        ("labels", ["scam", "legit"]),
        ("positive_index", 2),
        ("positive_index", -1),
        ("input_names", ["attention_mask"]),
        ("input_names", ["input_ids", "pixel_values"]),
        ("input_names", ["input_ids", "input_ids"]),
        ("input_names", "input_ids"),
        ("metrics_summary", ["not", "an", "object"]),
        ("output_name", 3),
        ("pad_token_id", -1),
    ],
)
def test_config_rejects_bad_values(key: str, value: Any) -> None:
    with pytest.raises(TransformerLoadError):
        TransformerConfig.from_mapping({**CONTRACT, key: value})


def test_config_rejects_missing_keys_and_non_objects() -> None:
    without_temperature = {key: value for key, value in CONTRACT.items() if key != "temperature"}
    with pytest.raises(TransformerLoadError, match="temperature"):
        TransformerConfig.from_mapping(without_temperature)
    with pytest.raises(TransformerLoadError, match="JSON object"):
        TransformerConfig.from_mapping(["not", "a", "mapping"])


def test_config_from_file_reports_missing_and_broken_files(tmp_path: Path) -> None:
    with pytest.raises(TransformerLoadError, match="missing"):
        TransformerConfig.from_file(tmp_path / "burhan_model.json")
    broken = tmp_path / "broken.json"
    broken.write_text("{not json", encoding="utf-8")
    with pytest.raises(TransformerLoadError, match="not readable JSON"):
        TransformerConfig.from_file(broken)


# Input feeds


def test_resolve_feeds_adds_token_type_ids_only_when_the_model_has_it() -> None:
    two = {"input_ids": "tensor(int64)", "attention_mask": "tensor(int64)"}
    assert set(resolve_feeds(two, ["input_ids", "attention_mask"])) == {"input_ids", "attention_mask"}
    three = {**two, "token_type_ids": "tensor(int64)"}
    feeds = resolve_feeds(three, ["input_ids", "attention_mask"])
    assert set(feeds) == {"input_ids", "attention_mask", "token_type_ids"}


def test_resolve_feeds_uses_the_model_integer_type() -> None:
    feeds = resolve_feeds({"input_ids": "tensor(int32)"}, ["input_ids"])
    assert feeds == {"input_ids": np.int32}


@pytest.mark.parametrize(
    ("session_inputs", "config_inputs", "message"),
    [
        ({"input_ids": "tensor(int64)", "pixel_values": "tensor(float)"}, ["input_ids"], "cannot supply"),
        ({"attention_mask": "tensor(int64)"}, ["input_ids"], "no input_ids"),
        ({"input_ids": "tensor(int64)"}, ["input_ids", "attention_mask"], "does not have"),
        ({"input_ids": "tensor(int64)", "attention_mask": "tensor(int64)"}, ["input_ids"], "does not list"),
        ({"input_ids": "tensor(float)"}, ["input_ids"], "expected int64"),
    ],
)
def test_resolve_feeds_rejects_mismatches(
    session_inputs: dict[str, str], config_inputs: list[str], message: str
) -> None:
    with pytest.raises(TransformerLoadError, match=message):
        resolve_feeds(session_inputs, config_inputs)


# TransformerScorer.load with a fake session


def test_scorer_loads_feeds_and_truncates(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    folder = write_transformer_dir(tmp_path / "transformer", max_length=4)
    session = FakeSession()
    created = fake_session(monkeypatch, session)
    scorer = TransformerScorer.load(folder)
    assert scorer.version == "msg-fake-2026-11-10"
    assert scorer.threshold == 0.5
    assert created[0][0] == folder / "model.onnx"
    assert 2 <= created[0][1] <= 4

    probability = scorer.predict("pay now refund pay now refund hello friend")
    assert probability == pytest.approx(0.75)
    feeds = session.feeds[-1]
    assert set(feeds) == {"input_ids", "attention_mask"}
    assert feeds["input_ids"].shape == (1, 4)
    assert feeds["input_ids"].dtype == np.int64
    assert feeds["input_ids"].tolist() == [[2, 3, 4, 2]]
    assert scorer("pay now") == pytest.approx(0.75)


def test_scorer_cleans_raw_text_like_the_training_rows() -> None:
    from types import SimpleNamespace

    from burhan_engine.training import datasets as ds

    seen: list[str] = []

    class RecordingTokenizer:
        def encode(self, text: str) -> SimpleNamespace:
            seen.append(text)
            return SimpleNamespace(ids=[2, 3], attention_mask=[1, 1], type_ids=[0, 0])

        def encode_batch(self, texts: list[str]) -> list[SimpleNamespace]:
            return [self.encode(text) for text in texts]

    scorer = TransformerScorer(
        TransformerConfig.from_mapping(CONTRACT),
        RecordingTokenizer(),
        FakeSession(),
        {"input_ids": np.int64, "attention_mask": np.int64},
        "logits",
    )
    raw = "Subject: Your refund &amp; fee \u2014 pay at https://x.top today. Card XXXX is blocked."
    scorer.predict(raw)
    record, _ = ds.normalize_message_record(
        {"id": "probe:1", "text": raw, "label": 1, "source": "probe", "channel": "email"}
    )
    assert seen == [record["text"]]
    assert "&amp;" not in seen[0] and "\u2014" not in seen[0] and not seen[0].startswith("Subject")


def test_scorer_pads_only_inside_a_batch(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    folder = write_transformer_dir(tmp_path / "transformer")
    session = FakeSession()
    fake_session(monkeypatch, session)
    scorer = TransformerScorer.load(folder)

    scorer.predict("pay")
    assert session.feeds[-1]["input_ids"].tolist() == [[2]]
    probs = scorer.predict_batch(["pay", "pay now refund"])
    assert len(probs) == 2
    feeds = session.feeds[-1]
    assert feeds["input_ids"].tolist() == [[2, 0, 0], [2, 3, 4]]
    assert feeds["attention_mask"].tolist() == [[1, 0, 0], [1, 1, 1]]
    assert scorer.predict_batch([]) == []


def test_scorer_feeds_token_type_ids_when_the_model_asks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    folder = write_transformer_dir(tmp_path / "transformer")
    session = FakeSession(("input_ids", "attention_mask", "token_type_ids"))
    fake_session(monkeypatch, session)
    TransformerScorer.load(folder).predict("pay now")
    assert session.feeds[-1]["token_type_ids"].tolist() == [[0, 0]]


def test_scorer_uses_temperature_and_logit_output(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    folder = write_transformer_dir(tmp_path / "transformer", temperature=2.0)
    session = FakeSession(outputs=("hidden", "logits"))
    fake_session(monkeypatch, session)
    probability = TransformerScorer.load(folder).predict("hello")
    assert probability == pytest.approx(math.sqrt(3) / (1 + math.sqrt(3)))


@pytest.mark.parametrize(
    ("break_folder", "message"),
    [
        (lambda folder: (folder / "tokenizer.json").unlink(), "missing tokenizer.json"),
        (lambda folder: (folder / "model.onnx").unlink(), "missing model.onnx"),
        (lambda folder: (folder / "burhan_model.json").write_text("{", encoding="utf-8"), "not readable"),
        (lambda folder: (folder / "tokenizer.json").write_text("{}", encoding="utf-8"), "tokenizer.json"),
    ],
    ids=["no-tokenizer", "no-model", "bad-config", "bad-tokenizer"],
)
def test_scorer_load_names_the_broken_file(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    break_folder: Callable[[Path], Any],
    message: str,
) -> None:
    folder = write_transformer_dir(tmp_path / "transformer")
    fake_session(monkeypatch, FakeSession())
    break_folder(folder)
    with pytest.raises(TransformerLoadError, match=message):
        TransformerScorer.load(folder)


def test_scorer_load_rejects_a_missing_folder(tmp_path: Path) -> None:
    with pytest.raises(TransformerLoadError, match="not a folder"):
        TransformerScorer.load(tmp_path / "nowhere")


def test_scorer_load_rejects_a_model_onnxruntime_cannot_open(tmp_path: Path) -> None:
    # The real onnxruntime path: the placeholder bytes are not an ONNX graph.
    folder = write_transformer_dir(tmp_path / "transformer")
    with pytest.raises(TransformerLoadError, match="model.onnx could not be loaded"):
        TransformerScorer.load(folder)


@pytest.mark.parametrize(
    "session",
    [
        FakeSession(logits=lambda feeds: np.zeros((1, 3))),
        FakeSession(logits=lambda feeds: np.array([[0.0, float("nan")]])),
        FakeSession(outputs=("first", "second")),
        FakeSession(("input_ids",)),
    ],
    ids=["three-labels", "nan-logits", "no-logits-output", "config-input-not-in-model"],
)
def test_scorer_load_rejects_models_that_do_not_fit_the_config(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, session: FakeSession
) -> None:
    folder = write_transformer_dir(tmp_path / "transformer")
    fake_session(monkeypatch, session)
    with pytest.raises(TransformerLoadError):
        TransformerScorer.load(folder)


def test_create_session_sets_cpu_threads_and_optimizations(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import onnxruntime as ort

    captured: dict[str, Any] = {}

    def fake_inference_session(path: str, sess_options: Any, providers: list[str]) -> str:
        captured.update(path=path, options=sess_options, providers=providers)
        return "session"

    monkeypatch.setattr(ort, "InferenceSession", fake_inference_session)
    assert transformer._create_session(tmp_path / "model.onnx", 3) == "session"
    assert captured["providers"] == ["CPUExecutionProvider"]
    assert captured["options"].intra_op_num_threads == 3
    assert captured["options"].graph_optimization_level == ort.GraphOptimizationLevel.ORT_ENABLE_ALL


# TransformerScorer with a real exported model


@needs_real_model
def test_real_model_scores_messages(tmp_path: Path) -> None:
    folder = copy_real_model(tmp_path / "transformer")
    scorer = TransformerScorer.load(folder)
    assert scorer.version.startswith("msg-")
    texts = [
        "Fujairah Finance Dept: You have a pending fee refund of AED 350. Claim it within 24 hours.",
        "لديك استرداد رسوم",
        "",
        "refund " * 2000,
    ]
    for text in texts:
        probability = scorer.predict(text)
        assert PROB_FLOOR <= probability <= PROB_CEIL
    assert scorer.predict(texts[0]) == scorer.predict(texts[0])
    batch = scorer.predict_batch(texts[:2])
    singles = [scorer.predict(text) for text in texts[:2]]
    # Int8 activation scales depend on the batch, so batched scores are only close to single ones.
    assert batch == pytest.approx(singles, abs=0.05)


# Registry: fallback order


def test_no_artifacts_means_no_scores(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    use_settings(monkeypatch, tmp_path / "artifacts")
    assert registry.versions() == {"url": None, "message": None}
    assert registry.message_backend() is None
    assert registry.message_score("Pay now") is None
    assert registry.url_score("fujairah-refund.com") is None


def test_baseline_is_used_without_a_transformer_folder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    use_settings(monkeypatch, tmp_path)
    stub_baselines(
        monkeypatch,
        url=(lambda value: 0.7, "url-lgbm-2026-11-10"),
        message=(lambda text: 0.8, "msg-tfidf-lr-2026-11-10"),
    )
    seen = stub_transformer(monkeypatch, FakeScorer("msg-never", lambda text: 0.1))
    assert registry.message_backend() == "baseline"
    assert registry.versions() == {"url": "url-lgbm-2026-11-10", "message": "msg-tfidf-lr-2026-11-10"}
    assert registry.message_score("Pay now") == 0.8
    assert registry.url_score("fujairah-refund.com") == 0.7
    assert seen == []  # no folder, so the transformer module was never asked


def test_transformer_is_preferred_when_it_loads(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    use_settings(monkeypatch, tmp_path)
    (tmp_path / "transformer").mkdir()
    stub_baselines(monkeypatch, message=(lambda text: 0.2, "msg-tfidf-lr-2026-11-10"))
    seen = stub_transformer(monkeypatch, FakeScorer("msg-xlmr-large-2026-11-10", lambda text: 0.9))
    assert registry.message_backend() == "transformer"
    assert registry.versions()["message"] == "msg-xlmr-large-2026-11-10"
    assert registry.message_score("Pay now") == 0.9
    assert seen == [tmp_path / "transformer"]


def test_disable_transformer_forces_the_baseline(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    use_settings(monkeypatch, tmp_path, disable_transformer=True)
    (tmp_path / "transformer").mkdir()
    stub_baselines(monkeypatch, message=(lambda text: 0.2, "msg-tfidf-lr-2026-11-10"))
    seen = stub_transformer(monkeypatch, FakeScorer("msg-xlmr-large-2026-11-10", lambda text: 0.9))
    assert registry.message_backend() == "baseline"
    assert registry.message_score("Pay now") == 0.2
    assert seen == []


@pytest.mark.parametrize(
    "error",
    [TransformerLoadError("model.onnx is missing"), RuntimeError("onnxruntime exploded")],
    ids=["load-error", "unexpected-error"],
)
def test_transformer_load_failure_falls_back(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, error: Exception
) -> None:
    use_settings(monkeypatch, tmp_path)
    (tmp_path / "transformer").mkdir()
    stub_baselines(monkeypatch, message=(lambda text: 0.2, "msg-tfidf-lr-2026-11-10"))
    stub_transformer(monkeypatch, error)
    with caplog.at_level(logging.WARNING, logger="burhan_engine.models"):
        assert registry.message_backend() == "baseline"
    assert "transformer" in caplog.text


def test_empty_transformer_folder_falls_back_to_the_real_baseline(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    use_settings(monkeypatch, tmp_path)
    (tmp_path / "transformer").mkdir()
    write_real_message_baseline(tmp_path)
    assert registry.message_backend() == "baseline"
    assert registry.versions()["message"] == "msg-tfidf-lr-test"
    scam = registry.message_score("pay now to get your refund")
    genuine = registry.message_score("hello friend, lunch on sunday")
    assert scam is not None and genuine is not None
    assert scam > genuine


def test_corrupt_transformer_files_fall_back_to_the_real_baseline(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    use_settings(monkeypatch, tmp_path)
    write_transformer_dir(tmp_path / "transformer")  # model.onnx holds placeholder bytes
    write_real_message_baseline(tmp_path)
    assert registry.message_backend() == "baseline"
    assert registry.versions()["message"] == "msg-tfidf-lr-test"


def test_baseline_loader_crash_is_contained(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    use_settings(monkeypatch, tmp_path)

    def explode(*args: Any, **kwargs: Any) -> None:
        raise ImportError("libomp missing")

    monkeypatch.setattr(baseline, "load_url_model", explode)
    monkeypatch.setattr(baseline, "load_message_model", explode)
    assert registry.versions() == {"url": None, "message": None}
    assert registry.url_score("example.com") is None


# Registry: runtime fallback


def test_scoring_error_falls_back_for_that_call_only(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def flaky(text: str) -> float:
        if "SECRET" in text:
            raise RuntimeError(f"cannot score {text}")
        return 0.9

    use_settings(monkeypatch, tmp_path)
    (tmp_path / "transformer").mkdir()
    stub_baselines(monkeypatch, message=(lambda text: 0.2, "msg-tfidf-lr-2026-11-10"))
    stub_transformer(monkeypatch, FakeScorer("msg-xlmr-large-2026-11-10", flaky))
    registry.load_models()
    with caplog.at_level(logging.WARNING, logger="burhan_engine.models"):
        assert registry.message_score("SECRET 0501234567 pay now") == 0.2
    assert registry.message_score("pay now") == 0.9
    assert registry.message_backend() == "transformer"
    assert "RuntimeError" in caplog.text
    assert "SECRET" not in caplog.text
    assert "0501234567" not in caplog.text


@pytest.mark.parametrize("bad", [float("nan"), 1.5, -0.1])
def test_unusable_scores_fall_back(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, bad: float) -> None:
    use_settings(monkeypatch, tmp_path)
    (tmp_path / "transformer").mkdir()
    stub_baselines(monkeypatch, message=(lambda text: 0.2, "msg-tfidf-lr-2026-11-10"))
    stub_transformer(monkeypatch, FakeScorer("msg-x-2026-11-10", lambda text: bad))
    assert registry.message_score("pay now") == 0.2


def test_every_backend_failing_gives_none(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def broken(text: str) -> float:
        raise ValueError("broken")

    use_settings(monkeypatch, tmp_path)
    (tmp_path / "transformer").mkdir()
    stub_baselines(
        monkeypatch, url=(broken, "url-lgbm-2026-11-10"), message=(broken, "msg-tfidf-lr-2026-11-10")
    )
    stub_transformer(monkeypatch, FakeScorer("msg-x-2026-11-10", broken))
    assert registry.message_score("pay now") is None
    assert registry.url_score("example.com") is None
    # A failing call does not demote the model: the versions still describe what is loaded.
    assert registry.versions() == {"url": "url-lgbm-2026-11-10", "message": "msg-x-2026-11-10"}


# Registry: loading once


def test_load_models_runs_once(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []
    use_settings(monkeypatch, tmp_path)
    stub_baselines(monkeypatch, message=(lambda text: 0.2, "msg-b"), calls=calls)
    registry.load_models()
    registry.load_models()
    registry.message_score("a")
    registry.versions()
    assert sorted(calls) == ["message", "url"]


def test_concurrent_first_calls_load_once(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []
    use_settings(monkeypatch, tmp_path)

    def slow_message(artifacts_dir: Path) -> tuple[Callable[[str], float], str]:
        calls.append("message")
        time.sleep(0.05)  # widen the window in which a second thread could start a second load
        return (lambda text: 0.4, "msg-b")

    stub_baselines(monkeypatch)
    monkeypatch.setattr(baseline, "load_message_model", slow_message)
    barrier = threading.Barrier(8)
    results: list[float | None] = []

    def worker() -> None:
        barrier.wait()
        results.append(registry.message_score("pay now"))

    threads = [threading.Thread(target=worker) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert calls == ["message"]
    assert results == [0.4] * 8


def test_default_settings_point_at_the_package_artifacts() -> None:
    settings = Settings(_env_file=None)
    assert settings.models_dir == DEFAULT_MODELS_DIR
    assert DEFAULT_MODELS_DIR.parts[-3:] == ("burhan_engine", "models", "artifacts")
    assert settings.disable_transformer is False


def test_settings_read_the_environment(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("MODELS_DIR", str(tmp_path))
    monkeypatch.setenv("DISABLE_TRANSFORMER", "true")
    settings = Settings(_env_file=None)
    assert settings.models_dir == tmp_path
    assert settings.disable_transformer is True


# /health


def test_health_reports_loaded_versions_after_startup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from burhan_engine.main import app

    calls: list[str] = []
    use_settings(monkeypatch, tmp_path)
    stub_baselines(
        monkeypatch,
        url=(lambda value: 0.7, "url-lgbm-2026-11-10"),
        message=(lambda text: 0.8, "msg-tfidf-lr-2026-11-10"),
        calls=calls,
    )
    with TestClient(app) as client:
        # The lifespan hook loaded the models before the first request.
        assert sorted(calls) == ["message", "url"]
        response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["models"] == {"url": "url-lgbm-2026-11-10", "message": "msg-tfidf-lr-2026-11-10"}
    assert sorted(calls) == ["message", "url"]


def test_health_reports_the_transformer_version(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from burhan_engine.main import app

    use_settings(monkeypatch, tmp_path)
    (tmp_path / "transformer").mkdir()
    stub_baselines(monkeypatch, message=(lambda text: 0.2, "msg-tfidf-lr-2026-11-10"))
    stub_transformer(monkeypatch, FakeScorer("msg-xlmr-large-2026-11-10", lambda text: 0.9))
    with TestClient(app) as client:
        body = client.get("/health").json()
    assert body["models"] == {"url": None, "message": "msg-xlmr-large-2026-11-10"}


@needs_real_model
def test_registry_loads_a_real_exported_transformer(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    use_settings(monkeypatch, tmp_path)
    copy_real_model(tmp_path / "transformer")
    stub_baselines(monkeypatch, message=(lambda text: 0.2, "msg-tfidf-lr-2026-11-10"))
    expected = json.loads((tmp_path / "transformer" / "burhan_model.json").read_text(encoding="utf-8"))
    assert registry.message_backend() == "transformer"
    assert registry.versions()["message"] == expected["version"]
    probability = registry.message_score("Pay the fee now at https://fujairah-refund.com/claim")
    assert probability is not None and PROB_FLOOR <= probability <= PROB_CEIL
