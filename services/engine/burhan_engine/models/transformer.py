"""CPU scorer for the Colab-trained transformer message model (Model C).

The notebook in services/engine/notebooks exports three files into one folder:

- model.onnx: the fine-tuned classifier with int8 weights, run here with onnxruntime.
- tokenizer.json: the matching Hugging Face fast tokenizer, read with the tokenizers library.
- burhan_model.json: version, max_length, temperature, threshold, labels, input_names and
  positive_index.

Probability of scam = softmax(logits / temperature)[positive_index]. Every message is first
cleaned exactly like the training rows (training.common.model_input_text: dashes, HTML markup and
entities, corpus placeholders such as masked digits or a leading Subject:, whitespace, and the
2,000-character cut). Arabic and mixed messages are then mapped to the canonical Arabic spelling
(training.common.canonical_model_text), because the dataset build applied the same mapping to
every Arabic training row; English text is not mapped further. The baseline normaliser
(lowercasing, number masking) is not applied, since the tokenizer carries its own normalisation.

This module only needs numpy, onnxruntime and tokenizers, so the engine never imports torch.
"""

from __future__ import annotations

import json
import math
import os
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from burhan_engine.training.common import canonical_model_text, model_input_text

CONFIG_FILE = "burhan_model.json"
MODEL_FILE = "model.onnx"
TOKENIZER_FILE = "tokenizer.json"
REQUIRED_FILES: tuple[str, ...] = (CONFIG_FILE, MODEL_FILE, TOKENIZER_FILE)

# The loader looks for the transformer in this subfolder of the models directory. It is gitignored
# because the file is hundreds of megabytes.
TRANSFORMER_DIRNAME = "transformer"

SUPPORTED_INPUTS: tuple[str, ...] = ("input_ids", "attention_mask", "token_type_ids")
POSITIVE_LABEL = "scam"

# Same interval as the baseline models (models/baseline.py). A temperature-scaled softmax can still
# round to exactly 1.0 in float32, and an exact 1.0 would saturate the risk fusion.
PROB_FLOOR = 0.001
PROB_CEIL = 0.999

# The web layer caps messages at 5,000 characters; this protects the engine if called directly.
MAX_MESSAGE_CHARS = 5000

# Short fixed text for the load-time probe. Never user text, so load errors are safe to log.
_PROBE_TEXT = "Your fee refund is pending. Claim it today."

_ONNX_INT_TYPES: dict[str, Any] = {"tensor(int64)": np.int64, "tensor(int32)": np.int32}


class TransformerLoadError(Exception):
    """The transformer folder is missing a file or holds something the engine cannot run."""


class TransformerScoreError(Exception):
    """The model ran but produced output that is not a usable probability."""


def _is_number(value: Any) -> bool:
    # bool is a subclass of int; a stray true in the JSON must not pass as a temperature.
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(value)


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


@dataclass(frozen=True)
class TransformerConfig:
    """The validated contents of burhan_model.json. Unknown extra keys are ignored on purpose."""

    version: str
    base_model: str
    max_length: int
    temperature: float
    threshold: float
    labels: tuple[str, ...]
    input_names: tuple[str, ...]
    positive_index: int
    metrics_summary: dict[str, Any] = field(default_factory=dict)
    output_name: str | None = None
    pad_token_id: int | None = None

    @classmethod
    def from_mapping(cls, raw: Any) -> TransformerConfig:
        if not isinstance(raw, Mapping):
            raise TransformerLoadError(f"{CONFIG_FILE} must hold a JSON object")
        required = (
            "version",
            "base_model",
            "max_length",
            "temperature",
            "threshold",
            "labels",
            "input_names",
            "positive_index",
        )
        missing = [key for key in required if key not in raw]
        if missing:
            raise TransformerLoadError(f"{CONFIG_FILE} is missing {', '.join(missing)}")

        version = raw["version"]
        if not isinstance(version, str) or not version.strip() or len(version) > 100:
            raise TransformerLoadError(f"{CONFIG_FILE}: version must be a short non-empty string")
        base_model = raw["base_model"]
        if not isinstance(base_model, str):
            raise TransformerLoadError(f"{CONFIG_FILE}: base_model must be a string")

        max_length = raw["max_length"]
        if not _is_int(max_length) or not 1 <= max_length <= 8192:
            raise TransformerLoadError(f"{CONFIG_FILE}: max_length must be an integer from 1 to 8192")
        temperature = raw["temperature"]
        if not _is_number(temperature) or temperature <= 0:
            raise TransformerLoadError(f"{CONFIG_FILE}: temperature must be a positive number")
        threshold = raw["threshold"]
        if not _is_number(threshold) or not 0.0 <= threshold <= 1.0:
            raise TransformerLoadError(f"{CONFIG_FILE}: threshold must be a number from 0 to 1")

        labels = raw["labels"]
        if (
            not isinstance(labels, list)
            or len(labels) < 2
            or not all(isinstance(label, str) for label in labels)
            or len(set(labels)) != len(labels)
        ):
            raise TransformerLoadError(f"{CONFIG_FILE}: labels must be two or more distinct strings")
        positive_index = raw["positive_index"]
        if not _is_int(positive_index) or not 0 <= positive_index < len(labels):
            raise TransformerLoadError(f"{CONFIG_FILE}: positive_index must point into labels")
        if labels[positive_index] != POSITIVE_LABEL:
            # A swapped index would invert every score while looking perfectly healthy.
            raise TransformerLoadError(
                f"{CONFIG_FILE}: labels[positive_index] is {labels[positive_index]!r}, expected 'scam'"
            )

        input_names = raw["input_names"]
        if (
            not isinstance(input_names, list)
            or not all(isinstance(name, str) for name in input_names)
            or len(set(input_names)) != len(input_names)
        ):
            raise TransformerLoadError(f"{CONFIG_FILE}: input_names must be a list of distinct strings")
        unknown = [name for name in input_names if name not in SUPPORTED_INPUTS]
        if unknown or "input_ids" not in input_names:
            allowed = ", ".join(SUPPORTED_INPUTS)
            raise TransformerLoadError(
                f"{CONFIG_FILE}: input_names must include input_ids and only use {allowed}"
            )

        metrics_summary = raw.get("metrics_summary", {})
        if metrics_summary is None:
            metrics_summary = {}
        if not isinstance(metrics_summary, Mapping):
            raise TransformerLoadError(f"{CONFIG_FILE}: metrics_summary must be an object")
        output_name = raw.get("output_name")
        if output_name is not None and not isinstance(output_name, str):
            raise TransformerLoadError(f"{CONFIG_FILE}: output_name must be a string")
        pad_token_id = raw.get("pad_token_id")
        if pad_token_id is not None and (not _is_int(pad_token_id) or pad_token_id < 0):
            raise TransformerLoadError(f"{CONFIG_FILE}: pad_token_id must be a non-negative integer")

        return cls(
            version=version.strip(),
            base_model=base_model,
            max_length=max_length,
            temperature=float(temperature),
            threshold=float(threshold),
            labels=tuple(labels),
            input_names=tuple(input_names),
            positive_index=positive_index,
            metrics_summary=dict(metrics_summary),
            output_name=output_name,
            pad_token_id=pad_token_id,
        )

    @classmethod
    def from_file(cls, path: Path) -> TransformerConfig:
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError as error:
            raise TransformerLoadError(f"{path} is missing") from error
        except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
            raise TransformerLoadError(f"{path} is not readable JSON: {error}") from error
        return cls.from_mapping(raw)


def missing_files(directory: Path) -> list[str]:
    """Names of the contract files that are absent from a transformer folder."""
    return [name for name in REQUIRED_FILES if not (directory / name).is_file()]


def softmax_positive(logits: np.ndarray, temperature: float, positive_index: int) -> np.ndarray:
    """softmax(logits / temperature)[:, positive_index], computed stably in float64."""
    scaled = np.asarray(logits, dtype=np.float64) / temperature
    if scaled.ndim != 2 or not 0 <= positive_index < scaled.shape[1]:
        raise TransformerScoreError(f"logits have shape {scaled.shape}, expected (batch, labels)")
    # Subtracting the row maximum keeps exp from overflowing on large logits.
    shifted = scaled - scaled.max(axis=1, keepdims=True)
    exp = np.exp(shifted)
    probs = exp[:, positive_index] / exp.sum(axis=1)
    if not np.all(np.isfinite(probs)):
        raise TransformerScoreError("the model returned non-finite logits")
    return np.clip(probs, PROB_FLOOR, PROB_CEIL)


def default_thread_count(cpu_count: int | None = None) -> int:
    """Two to four intra-op threads: enough for one message, without starving uvicorn workers."""
    cpus = cpu_count if cpu_count is not None else os.cpu_count()
    return max(2, min(4, (cpus or 2) // 2))


def resolve_feeds(session_inputs: Mapping[str, str], config_inputs: Sequence[str]) -> dict[str, Any]:
    """Map each model input to the numpy dtype it needs, after checking it against the config.

    token_type_ids is fed only when the model asks for it, even if burhan_model.json leaves it out,
    because some exporters keep it as an input that the classifier ignores.
    """
    unknown = [name for name in session_inputs if name not in SUPPORTED_INPUTS]
    if unknown:
        raise TransformerLoadError(
            f"{MODEL_FILE} needs inputs the engine cannot supply: {', '.join(unknown)}"
        )
    if "input_ids" not in session_inputs:
        raise TransformerLoadError(f"{MODEL_FILE} has no input_ids input")
    not_in_model = [name for name in config_inputs if name not in session_inputs]
    if not_in_model:
        raise TransformerLoadError(
            f"{CONFIG_FILE} lists inputs that {MODEL_FILE} does not have: {', '.join(not_in_model)}"
        )
    unexpected = [name for name in session_inputs if name not in config_inputs and name != "token_type_ids"]
    if unexpected:
        raise TransformerLoadError(
            f"{MODEL_FILE} has inputs that {CONFIG_FILE} does not list: {', '.join(unexpected)}"
        )
    feeds: dict[str, Any] = {}
    for name, onnx_type in session_inputs.items():
        dtype = _ONNX_INT_TYPES.get(onnx_type)
        if dtype is None:
            raise TransformerLoadError(f"{MODEL_FILE} input {name} has type {onnx_type}, expected int64")
        feeds[name] = dtype
    return feeds


def _pick_output(output_names: Sequence[str], preferred: str | None) -> str:
    for name in (preferred, "logits"):
        if name and name in output_names:
            return name
    if len(output_names) == 1:
        return output_names[0]
    raise TransformerLoadError(f"{MODEL_FILE} has outputs {list(output_names)} and none is named logits")


def _pad_token(tokenizer: Any, config: TransformerConfig) -> tuple[int, str]:
    if config.pad_token_id is not None:
        token = tokenizer.id_to_token(config.pad_token_id)
        return config.pad_token_id, token if token is not None else "<pad>"
    for token in ("<pad>", "[PAD]"):
        token_id = tokenizer.token_to_id(token)
        if token_id is not None:
            return token_id, token
    return 0, tokenizer.id_to_token(0) or "<pad>"


def _create_session(model_path: Path, threads: int) -> Any:
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    # One request scores one message; parallel graph branches would only add thread churn.
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    # Warnings about unused initialisers are noise in the engine log.
    options.log_severity_level = 3
    return ort.InferenceSession(str(model_path), sess_options=options, providers=["CPUExecutionProvider"])


class TransformerScorer:
    """Scores message text with the ONNX model. Safe to share between threads after load."""

    def __init__(
        self,
        config: TransformerConfig,
        tokenizer: Any,
        session: Any,
        feeds: Mapping[str, Any],
        output_name: str,
    ) -> None:
        self.config = config
        self._tokenizer = tokenizer
        self._session = session
        self._feeds = dict(feeds)
        self._output_name = output_name

    @property
    def version(self) -> str:
        return self.config.version

    @property
    def threshold(self) -> float:
        return self.config.threshold

    @classmethod
    def load(cls, directory: Path, *, threads: int | None = None) -> TransformerScorer:
        """Load and probe the model in a folder; raises TransformerLoadError with a plain reason."""
        directory = Path(directory)
        if not directory.is_dir():
            raise TransformerLoadError(f"{directory} is not a folder")
        missing = missing_files(directory)
        if missing:
            raise TransformerLoadError(f"{directory} is missing {', '.join(missing)}")
        config = TransformerConfig.from_file(directory / CONFIG_FILE)

        from tokenizers import Tokenizer

        try:
            tokenizer = Tokenizer.from_file(str(directory / TOKENIZER_FILE))
        except Exception as error:
            raise TransformerLoadError(f"{TOKENIZER_FILE} could not be loaded: {error}") from error
        # Set both explicitly instead of trusting the saved file: truncation to the length the
        # model was trained on, and padding only to the longest text in a batch (none for one text).
        tokenizer.enable_truncation(max_length=config.max_length)
        pad_id, pad_token = _pad_token(tokenizer, config)
        tokenizer.no_padding()
        tokenizer.enable_padding(pad_id=pad_id, pad_token=pad_token)

        try:
            session = _create_session(directory / MODEL_FILE, threads or default_thread_count())
        except Exception as error:
            raise TransformerLoadError(f"{MODEL_FILE} could not be loaded: {error}") from error
        session_inputs = {arg.name: arg.type for arg in session.get_inputs()}
        feeds = resolve_feeds(session_inputs, config.input_names)
        output_name = _pick_output([arg.name for arg in session.get_outputs()], config.output_name)

        scorer = cls(config, tokenizer, session, feeds, output_name)
        try:
            logits = scorer._logits([_PROBE_TEXT])
        except Exception as error:
            raise TransformerLoadError(f"{MODEL_FILE} failed its load-time probe: {error}") from error
        if logits.ndim != 2 or logits.shape[1] != len(config.labels):
            raise TransformerLoadError(
                f"{MODEL_FILE} returns logits of shape {logits.shape}, expected (1, {len(config.labels)})"
            )
        try:
            softmax_positive(logits, config.temperature, config.positive_index)
        except TransformerScoreError as error:
            raise TransformerLoadError(f"{MODEL_FILE} failed its load-time probe: {error}") from error
        return scorer

    def _logits(self, texts: Sequence[str]) -> np.ndarray:
        # The same cleaning and canonical spelling the dataset build gave every training row.
        prepared = [canonical_model_text(model_input_text(text[:MAX_MESSAGE_CHARS])) for text in texts]
        if len(prepared) == 1:
            encodings = [self._tokenizer.encode(prepared[0])]
        else:
            encodings = self._tokenizer.encode_batch(prepared)
        columns = {
            "input_ids": [encoding.ids for encoding in encodings],
            "attention_mask": [encoding.attention_mask for encoding in encodings],
            "token_type_ids": [encoding.type_ids for encoding in encodings],
        }
        inputs = {name: np.asarray(columns[name], dtype=dtype) for name, dtype in self._feeds.items()}
        (logits,) = self._session.run([self._output_name], inputs)
        return np.asarray(logits)

    def predict_batch(self, texts: Sequence[str]) -> list[float]:
        """Scam probabilities for several texts. Int8 activation scales depend on the batch, so a
        text can score slightly differently here than alone; the engine scores one at a time."""
        if not texts:
            return []
        probs = softmax_positive(self._logits(texts), self.config.temperature, self.config.positive_index)
        if probs.shape[0] != len(texts):
            raise TransformerScoreError(f"the model returned {probs.shape[0]} rows for {len(texts)} texts")
        return [float(p) for p in probs]

    def predict(self, text: str) -> float:
        """Calibrated probability that one message is a scam."""
        return self.predict_batch([text])[0]

    __call__ = predict
