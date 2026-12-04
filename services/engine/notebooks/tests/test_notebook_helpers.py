"""Unit tests for the logic functions defined inside burhan_message_transformer.ipynb.

They need torch, so they run in a notebook venv (see notebooks/README.md), not in the engine env.

The functions are pulled straight out of the notebook cells with ast, so the tests always cover
the code that runs in Colab rather than a copy of it.
"""

import ast
import hashlib
import json
import os
import zipfile
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

torch = pytest.importorskip("torch")

NOTEBOOK = Path(
    os.environ.get(
        "BURHAN_NOTEBOOK",
        str(Path(__file__).resolve().parents[1] / "burhan_message_transformer.ipynb"),
    )
)


def _cell_with(marker: str) -> str:
    cells = json.loads(NOTEBOOK.read_text(encoding="utf-8"))["cells"]
    for cell in cells:
        source = "".join(cell["source"])
        if cell["cell_type"] == "code" and marker in source:
            return source
    raise LookupError(marker)


def _is_literal_constant(node: ast.stmt) -> bool:
    # Upper-case names bound to plain literals (such as SPLIT_FILES) are safe to run in tests.
    if not isinstance(node, ast.Assign) or not all(
        isinstance(target, ast.Name) and target.id.isupper() for target in node.targets
    ):
        return False
    try:
        ast.literal_eval(node.value)
    except ValueError:
        return False
    return True


def _definitions(source: str) -> str:
    # Only imports, functions, classes and literal constants are kept, so no cell side effect runs.
    tree = ast.parse(source)
    keep = (ast.Import, ast.ImportFrom, ast.FunctionDef, ast.ClassDef)
    tree.body = [node for node in tree.body if isinstance(node, keep) or _is_literal_constant(node)]
    return ast.unparse(tree)


@pytest.fixture(scope="module")
def nb(tmp_path_factory) -> SimpleNamespace:
    ns: dict = {
        "SEED": 42,
        "MAX_LENGTH": 16,
        "INPUT_NAMES": ["input_ids", "attention_mask"],
        "SELECTION_LANGS": ["en", "ar"],
        "MODEL_SETTINGS": {"org/known": {"short_name": "known", "learning_rate": 1e-5}},
        "HAS_CUDA": False,
        "GPU_MEMORY_GB": 0.0,
        "IN_COLAB": False,
        "DATA_DIR": tmp_path_factory.mktemp("data"),
        "Path": Path,
        "json": json,
        "os": os,
        "zipfile": zipfile,
    }
    for marker in ["def binary_report", "def manifest_hashes", "def make_weighted_loss"]:
        exec(_definitions(_cell_with(marker)), ns)
    return SimpleNamespace(**ns), ns


def test_softmax_rows_sum_to_one_and_temperature_flattens(nb):
    f, _ = nb
    logits = np.array([[2.0, -1.0], [1000.0, 0.0]])
    probs = f.softmax(logits)
    assert np.allclose(probs.sum(axis=1), 1.0)
    assert probs[1, 0] == pytest.approx(1.0)
    assert f.softmax(logits[:1], 10.0)[0, 0] < probs[0, 0]


def test_binary_report_counts_and_empty_metrics(nb):
    f, _ = nb
    rep = f.binary_report(np.array([0, 0, 1, 1]), np.array([0.1, 0.9, 0.8, 0.2]), 0.5)
    assert rep["confusion"] == {"tn": 1, "fp": 1, "fn": 1, "tp": 1}
    assert rep["precision"] == pytest.approx(0.5)
    assert rep["false_positive_rate"] == pytest.approx(0.5)
    only_legit = f.binary_report(np.array([0, 0]), np.array([0.1, 0.7]), 0.5)
    assert only_legit["macro_f1"] is None and only_legit["recall"] is None and only_legit["roc_auc"] is None
    assert only_legit["false_positive_rate"] == pytest.approx(0.5)


def test_best_f1_threshold_separates_and_handles_single_class(nb):
    f, _ = nb
    y = np.array([0, 0, 0, 1, 1])
    p = np.array([0.1, 0.2, 0.3, 0.7, 0.9])
    threshold = f.best_f1_threshold(y, p)
    assert 0.3 < threshold <= 0.7
    assert f.best_f1_threshold(np.array([1, 1]), np.array([0.2, 0.4])) == 0.5


def test_precision_target_threshold(nb):
    f, _ = nb
    y = np.array([0, 1, 0, 1, 1, 1])
    p = np.array([0.6, 0.65, 0.2, 0.7, 0.8, 0.9])
    threshold = f.precision_target_threshold(y, p, 0.95)
    assert threshold == pytest.approx(0.65)
    assert f.binary_report(y, p, threshold)["precision"] == pytest.approx(1.0)
    # Inverted scores cannot reach the target at any threshold, and one class has no threshold at all.
    assert f.precision_target_threshold(np.array([0, 1]), np.array([0.9, 0.1]), 0.95) is None
    assert f.precision_target_threshold(np.array([1, 1]), np.array([0.9, 0.1])) is None


def test_expected_calibration_error(nb):
    f, _ = nb
    rng = np.random.default_rng(0)
    p = rng.uniform(size=20000)
    y = (rng.uniform(size=p.size) < p).astype(int)
    assert f.expected_calibration_error(y, p) < 0.02
    assert f.expected_calibration_error(np.zeros(100), np.full(100, 0.9)) == pytest.approx(0.9)
    points = f.reliability_points(y, p)
    assert points["count"].sum() == p.size


def test_fit_temperature_recovers_overconfidence(nb):
    f, _ = nb
    rng = np.random.default_rng(1)
    true_logit = rng.normal(0, 2, size=20000)
    y = (rng.uniform(size=true_logit.size) < 1 / (1 + np.exp(-true_logit))).astype(int)
    # Logits three times too large should give a temperature near three.
    logits = np.stack([np.zeros_like(true_logit), 3 * true_logit], axis=1)
    assert f.fit_temperature(logits, y) == pytest.approx(3.0, rel=0.1)
    assert f.nll(logits, y, 3.0) < f.nll(logits, y, 1.0)


def test_group_reports_uses_row_positions(nb):
    f, _ = nb
    frame = pd.DataFrame({"lang": ["en", "en", "ar", "ar"], "label": [0, 1, 0, 1]})
    p = np.array([0.1, 0.9, 0.8, 0.2])
    table = f.group_reports(frame, "lang", {"m": p}, {"m": 0.5}).set_index("lang")
    assert table.loc["en", "m_macro_f1"] == pytest.approx(1.0)
    assert table.loc["ar", "m_macro_f1"] == pytest.approx(0.0)


def test_to_jsonable_converts_numpy_and_nan(nb):
    f, _ = nb
    out = f.to_jsonable(
        {"a": np.int64(3), "b": np.float32(0.5), "c": float("nan"), "d": np.array([1, 2]), "e": Path("x")}
    )
    assert out == {"a": 3, "b": 0.5, "c": None, "d": [1, 2], "e": "x"}
    json.dumps(out)


@pytest.mark.parametrize(
    "manifest",
    [
        {"files": {"train.jsonl": {"rows": 2, "sha256": "a" * 64}}},
        {"files": [{"path": "messages/train.jsonl", "sha256": "A" * 64}]},
        {"sha256": {"train.jsonl": "a" * 64}},
    ],
)
def test_manifest_hashes_accepts_common_shapes(nb, manifest):
    f, _ = nb
    assert f.manifest_hashes(manifest) == {"train.jsonl": "a" * 64}


def test_manifest_hashes_keys_unnamed_entries_by_parent_and_skips_bad_hashes(nb):
    f, _ = nb
    assert f.manifest_hashes({"sources": [{"name": "uci", "sha256": "b" * 64}], "version": 1}) == {
        "sources": "b" * 64
    }
    assert f.manifest_hashes({"sha256": "not-a-hash"}) == {}


def test_expected_hashes_maps_split_names_of_the_real_manifest(nb):
    f, _ = nb
    # The bundle writer keys files by split name without .jsonl, next to source inputs with paths.
    manifest = {
        "files": {"train": {"rows": 2, "sha256": "A" * 64}, "demo_checks": {"rows": 1, "sha256": "c" * 64}},
        "inputs": [{"path": "data/synthetic/messages/legit_x.jsonl", "rows": 5, "sha256": "b" * 64}],
    }
    expected = f.expected_hashes(manifest)
    assert expected["train.jsonl"] == "a" * 64 and expected["demo_checks.jsonl"] == "c" * 64
    assert "train" not in expected and "demo_checks" not in expected
    assert expected["legit_x.jsonl"] == "b" * 64
    # A smoke bundle without split hashes yields no split entries, so nothing is reported missing.
    assert "train.jsonl" not in f.expected_hashes({"files": {"train": {"rows": 2}}})


def test_verify_bundle_checks_the_real_manifest_shape(nb):
    f, ns = nb
    target = ns["DATA_DIR"] / "nested" / "train.jsonl"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text('{"text": "hi", "label": 0}\n', encoding="utf-8")
    good = hashlib.sha256(target.read_bytes()).hexdigest()
    checked, problems, missing = f.verify_bundle({"files": {"train": {"rows": 1, "sha256": good}}})
    assert checked == ["train.jsonl"] and problems == [] and missing == []
    _, problems, _ = f.verify_bundle({"files": {"train": {"rows": 1, "sha256": "0" * 64}}})
    assert problems == ["train.jsonl"]
    # A split listed with a hash but absent from the bundle must be reported, not skipped.
    _, _, missing = f.verify_bundle({"files": {"val": {"rows": 1, "sha256": "0" * 64}}})
    assert missing == ["val.jsonl"]
    assert f.verify_bundle({"files": {"train": {"rows": 1}}}) == ([], [], [])


def test_sha256_and_locate(nb):
    f, ns = nb
    target = ns["DATA_DIR"] / "nested" / "train.jsonl"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text('{"text": "hi", "label": 0}\n', encoding="utf-8")
    assert f.sha256_of(target) == hashlib.sha256(target.read_bytes()).hexdigest()
    assert f.locate("train.jsonl") == target
    assert f.locate("missing.jsonl") is None
    assert len(f.load_jsonl(target)) == 1


def test_tidy_fills_defaults_and_rejects_bad_labels(nb):
    f, _ = nb
    frame = pd.DataFrame({"text": ["hello", " ", None], "label": [1, 0, 0]})
    tidy = f.tidy(frame, "train")
    assert list(tidy.text) == ["hello"]
    assert tidy.loc[0, "lang"] == "unknown" and not tidy.loc[0, "synthetic"]
    with pytest.raises(ValueError):
        f.tidy(pd.DataFrame({"text": ["x"], "label": [2]}), "train")
    demo = f.tidy(pd.DataFrame({"text": ["x"]}), "demo_checks", labelled=False)
    assert demo.label.isna().all()


def test_cap_rows_keeps_both_classes(nb):
    f, _ = nb
    frame = pd.DataFrame({"text": [str(i) for i in range(100)], "label": [1] * 10 + [0] * 90})
    capped = f.cap_rows(frame, 20)
    assert len(capped) == 20
    assert set(capped.label) == {0, 1}
    assert f.cap_rows(frame, None) is frame


def test_weighted_loss_normalises_by_item_count(nb):
    f, _ = nb
    loss_fn = f.make_weighted_loss(torch.tensor([1.0, 3.0]))
    outputs = {"logits": torch.tensor([[2.0, 0.0], [0.0, 2.0]])}
    labels = torch.tensor([0, 1])
    mean_loss = loss_fn(outputs, labels)
    summed = loss_fn(outputs, labels, num_items_in_batch=4)
    per_row = torch.nn.functional.cross_entropy(outputs["logits"], labels, reduction="none") * torch.tensor(
        [1.0, 3.0]
    )
    assert mean_loss.item() == pytest.approx(per_row.mean().item())
    assert summed.item() == pytest.approx(per_row.sum().item() / 4)


def test_compute_metrics_weights_languages_equally(nb):
    f, _ = nb
    langs = np.array(["en", "en", "ar", "ar", "mixed", "mixed"])
    labels = np.array([0, 1, 0, 1, 0, 1])
    logits = np.array([[2, 0], [0, 2], [0, 2], [2, 0], [2, 0], [0, 2]], dtype=float)
    metrics = f.make_compute_metrics(langs)(SimpleNamespace(predictions=logits, label_ids=labels))
    assert metrics["macro_f1_en"] == pytest.approx(1.0)
    assert metrics["macro_f1_ar"] == pytest.approx(0.0)
    assert metrics["selection_score"] == pytest.approx(0.5)


def test_compute_metrics_rejects_rows_out_of_file_order(nb):
    f, _ = nb
    langs = np.array(["en", "en", "ar", "ar"])
    labels = np.array([0, 1, 0, 1])
    logits = np.array([[2, 0], [0, 2], [2, 0], [0, 2]], dtype=float)
    metrics = f.make_compute_metrics(langs, labels)(SimpleNamespace(predictions=logits, label_ids=labels))
    assert metrics["selection_score"] == pytest.approx(1.0)
    with pytest.raises(RuntimeError):
        f.make_compute_metrics(langs, labels)(SimpleNamespace(predictions=logits, label_ids=labels[::-1]))


def test_ordered_eval_trainer_uses_file_order(nb):
    f, _ = nb
    import transformers

    assert issubclass(f.OrderedEvalTrainer, transformers.Trainer)
    ds = f.EncodedTexts({"input_ids": [[0] * n for n in (5, 1, 9, 3)], "attention_mask": [[1]] * 4})
    sampler = f.OrderedEvalTrainer._get_eval_sampler(None, ds)
    assert list(sampler) == [0, 1, 2, 3]
    assert f.OrderedEvalTrainer._get_eval_sampler(None, None) is None


def test_predict_logits_refuses_reordered_rows(nb):
    f, _ = nb
    labels = np.array([0, 1, 1, 0])
    ds = f.EncodedTexts({"input_ids": [[0]] * 4, "attention_mask": [[1]] * 4}, labels)
    logits = np.arange(8, dtype=np.float32).reshape(4, 2)

    def trainer_returning(label_ids):
        return SimpleNamespace(
            predict=lambda dataset: SimpleNamespace(predictions=logits, label_ids=label_ids)
        )

    assert np.array_equal(f.predict_logits(trainer_returning(labels), ds), logits)
    with pytest.raises(RuntimeError):
        f.predict_logits(trainer_returning(labels[[1, 0, 2, 3]]), ds)
    unlabelled = f.EncodedTexts({"input_ids": [[0]] * 4, "attention_mask": [[1]] * 4})
    assert f.predict_logits(trainer_returning(None), unlabelled).shape == (4, 2)


def test_settings_and_batch_plan(nb):
    f, ns = nb
    assert f.settings_for("org/known")["short_name"] == "known"
    assert f.settings_for("Org/Some_Model")["short_name"] == "some-model"
    cfg = {"batch_size": 32, "small_gpu_batch_size": 8}
    assert f.batch_plan(cfg) == (32, 1)
    ns["HAS_CUDA"], ns["GPU_MEMORY_GB"] = True, 16.0
    try:
        assert f.batch_plan(cfg) == (8, 4)
    finally:
        ns["HAS_CUDA"], ns["GPU_MEMORY_GB"] = False, 0.0


def test_encoded_texts_dataset(nb):
    f, _ = nb
    ds = f.EncodedTexts({"input_ids": [[0, 5, 2]], "attention_mask": [[1, 1, 1]]}, np.array([1]))
    assert len(ds) == 1
    assert ds[0] == {"input_ids": [0, 5, 2], "attention_mask": [1, 1, 1], "labels": 1}
    assert "labels" not in f.EncodedTexts({"input_ids": [[0]], "attention_mask": [[1]]})[0]
