"""Shared helpers for the baseline models: text normalisation, data loading, metrics, and paths.

normalize_text lives here because training and inference must apply exactly the same
function; models/baseline.py imports it from this module when the engine scores a message.
"""

from __future__ import annotations

import hashlib
import html
import json
import re
import unicodedata
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import numpy as np

# Stored in every message artifact. Bump it whenever normalize_text changes behaviour, so the
# loader refuses a model trained on differently normalised text instead of scoring it badly.
NORMALIZER_VERSION = "msg-norm-2"

ENGINE_PACKAGE_DIR = Path(__file__).resolve().parents[1]
ENGINE_DIR = ENGINE_PACKAGE_DIR.parent
# In the repository the engine sits at services/engine; in the container it is just /app, where the
# training paths below are unused, so fall back to the engine folder instead of crashing at import.
REPO_ROOT = ENGINE_DIR.parents[1] if len(ENGINE_DIR.parents) > 1 else ENGINE_DIR
DEFAULT_ARTIFACTS_DIR = ENGINE_PACKAGE_DIR / "models" / "artifacts"
DEFAULT_CARDS_DIR = ENGINE_PACKAGE_DIR / "models" / "cards"
DEFAULT_URL_DATA_DIR = REPO_ROOT / "data" / "processed" / "urls"
DEFAULT_MESSAGE_DATA_DIR = REPO_ROOT / "data" / "processed" / "messages"
DEFAULT_OFFICIAL_SOURCE = REPO_ROOT / "data" / "interim" / "urls" / "uae_official.jsonl"

# Committed artifacts must stay under 20 MB; 19 MB leaves a margin.
ARTIFACT_SIZE_LIMIT_BYTES = 19 * 1024 * 1024

# A fixed offset instead of a zoneinfo name, so slim Docker images without tzdata still work.
DUBAI_TZ = timezone(timedelta(hours=4), name="GST")

_DASHES = str.maketrans({"\u2014": "-", "\u2013": "-"})

# Invisible and direction-changing characters. Scammers use them to break
# up keywords, so they are removed before vectorising.
_INVISIBLE = re.compile("[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]")
# Arabic diacritics, Quranic annotation marks, and tatweel: none of them change the meaning of a
# scam message, and spelling with or without them should produce the same features.
_ARABIC_MARKS = re.compile("[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e8\u06ea-\u06ed\u0640]")
_ARABIC_LETTERS = str.maketrans(
    {
        "\u0623": "\u0627",  # alef with hamza above to bare alef
        "\u0625": "\u0627",  # alef with hamza below
        "\u0622": "\u0627",  # alef with madda
        "\u0671": "\u0627",  # alef wasla
        "\u0649": "\u064a",  # alef maqsura to yaa
        "\u06cc": "\u064a",  # Farsi yeh to yaa
        "\u0629": "\u0647",  # taa marbuta to haa
        "\u06a9": "\u0643",  # Farsi keheh to kaf
        **{chr(0x0660 + d): str(d) for d in range(10)},  # Arabic-Indic digits
        **{chr(0x06F0 + d): str(d) for d in range(10)},  # Extended Arabic-Indic digits
    }
)
_OBFUSCATIONS: tuple[tuple[str, str], ...] = (
    ("hxxps", "https"),
    ("hxxp", "http"),
    ("[.]", "."),
    ("(.)", "."),
    ("[dot]", "."),
    ("(dot)", "."),
)
_EMAIL_RE = re.compile(r"[a-z0-9._%+\-]+@((?:[a-z0-9\-]+\.)+[a-z]{2,24})\b")
_URL_RE = re.compile(
    r"(?:https?://|www\.)[^\s<>\"'()\[\]{}]+"
    r"|(?<![\w@.\-])(?:[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?![\w\-])(?:/[^\s<>\"']*)?"
)
_IBAN_RE = re.compile(r"\bae\s?\d{2}(?:\s?\d){19}\b")
# Eight or more digits, optionally grouped: phone numbers, account and reference numbers. Their
# exact values never generalise, only their presence does.
_LONG_NUMBER_RE = re.compile(r"\+?\d(?:[ \-]?\d){7,}")
_HOST_SPLIT = re.compile(r"[.\-_]+")
_WHITESPACE = re.compile(r"\s+")


def _url_placeholder(match: re.Match[str]) -> str:
    text = match.group(0)
    candidate = text if "://" in text else "http://" + text
    try:
        host = urlsplit(candidate).hostname or ""
    except ValueError:
        host = ""
    if host.startswith("www."):
        host = host[4:]
    # Keep the host words (fujairah, refund, com) because they carry the scam signal; drop the
    # path, which is mostly random identifiers.
    tokens = [tok for tok in _HOST_SPLIT.split(host) if tok]
    return " urlx " + " ".join(tokens) + " "


def _email_placeholder(match: re.Match[str]) -> str:
    tokens = [tok for tok in _HOST_SPLIT.split(match.group(1)) if tok]
    return " emailx " + " ".join(tokens) + " "


# Canonical Arabic model text ---------------------------------------------------------------------
#
# The public Arabic sources were written in different orthographies: some publishers folded alef
# forms, taa marbuta and alef maqsura, stripped digits and replaced links with the word "رابط",
# others did not. A model that sees both learns the publisher, not the scam. Every Arabic or mixed
# message is therefore mapped to one canonical spelling before training (datasets.py) and before
# scoring (models/baseline.py through normalize_text, models/transformer.py directly).
ARABIC_URL_TOKEN = "\u0631\u0627\u0628\u0637"  # the word for "link", as one Arabic publisher already used
_LANG_ARABIC = re.compile("[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]")
_LANG_LATIN = re.compile("[A-Za-z\u00c0-\u024f]")
_LANG_URLISH = re.compile(r"(?:https?://|www\.)\S+|\S+@\S+|\b(?:[A-Za-z0-9\-]+\.)+[A-Za-z]{2,24}(?:/\S*)?")
_CANON_MARKS = re.compile("[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e8\u06ea-\u06ed\u0640]")
_CANON_LETTERS = str.maketrans(
    {
        "\u0623": "\u0627",  # alef with hamza above
        "\u0625": "\u0627",  # alef with hamza below
        "\u0622": "\u0627",  # alef with madda
        "\u0671": "\u0627",  # alef wasla
        "\u0649": "\u064a",  # alef maqsura to yaa
        "\u06cc": "\u064a",  # Farsi yeh to yaa
        "\u0629": "\u0647",  # taa marbuta to haa
        "\u0624": "\u0621",  # waw with hamza to hamza
        "\u0626": "\u0621",  # yaa with hamza to hamza
        "\u06a9": "\u0643",  # Farsi keheh to kaf
        **{chr(0x0660 + d): str(d) for d in range(10)},  # Arabic-Indic digits
        **{chr(0x06F0 + d): str(d) for d in range(10)},  # Extended Arabic-Indic digits
    }
)
# Bare domains only count with a known top-level domain, so "Dr.Ahmed" is not taken for a link.
_CANON_TLDS = (
    "com|net|org|info|biz|gov|edu|int|ae|sa|qa|kw|om|bh|eg|jo|lb|ma|dz|tn|iq|sy|ye|ly|sd|ps|uk|us|in|pk|"
    "co|me|io|app|dev|xyz|top|site|online|link|shop|store|club|live|vip|cc|tk|ml|ga|cf|gq|ru|cn|de|fr|"
    "ca|au|tv|gl|ws|ly|to|gd|ink|icu|buzz|sbs|cfd|click|work|pw|fun|website|space|page|cloud|tech|pro"
)
_CANON_URL = re.compile(
    r"(?:https?://|hxxps?://|www\.)[^\s<>\"'()\[\]{}]+"
    r"|(?<![\w@.\-])(?:[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?\.)+(?:"
    + _CANON_TLDS
    + r")(?![\w\-])(?:/[^\s<>\"']*)?",
    re.IGNORECASE,
)
_CANON_SPACES = re.compile(r"[^\S\n]+")
_CANON_SCHEME_REMNANT = re.compile(r"\bh(?:tt|xx)ps?\s*:?\s*//", re.IGNORECASE)
_CANON_TOKEN_RUN = re.compile(ARABIC_URL_TOKEN + r"(?:[^\S\n]+" + ARABIC_URL_TOKEN + r")+")


def detect_lang(text: str) -> str:
    """en, ar, or mixed from the share of Arabic-script letters among letters, links removed."""
    body = _LANG_URLISH.sub(" ", text)
    arabic = len(_LANG_ARABIC.findall(body))
    latin = len(_LANG_LATIN.findall(body))
    if arabic + latin == 0:
        return "en"
    share = arabic / (arabic + latin)
    if share >= 0.7:
        return "ar"
    return "mixed" if share >= 0.15 else "en"


def canonical_arabic(text: str) -> str:
    """The canonical Arabic spelling: alef forms to bare alef, taa marbuta to haa, alef maqsura to
    yaa, hamza on waw or yaa to a bare hamza, no diacritics or tatweel, ASCII digits, and every link
    replaced by one token. Idempotent: applying it twice gives the same text."""
    out = _CANON_URL.sub(f" {ARABIC_URL_TOKEN} ", text)
    # Broken scheme fragments ("http //", "http//") left by lemmatised or translated sources.
    out = _CANON_SCHEME_REMNANT.sub(f" {ARABIC_URL_TOKEN} ", out)
    out = _CANON_TOKEN_RUN.sub(ARABIC_URL_TOKEN, out)
    out = _CANON_MARKS.sub("", out.translate(_CANON_LETTERS))
    out = _CANON_SPACES.sub(" ", out)
    return "\n".join(line.strip() for line in out.split("\n")).strip()


def canonical_model_text(text: str, lang: str | None = None) -> str:
    """The text a message model sees: canonical_arabic for Arabic or mixed text, unchanged otherwise.

    lang is the language tag of a dataset row when the caller has one; at inference it is detected.
    """
    if lang in ("ar", "mixed") or detect_lang(text) in ("ar", "mixed"):
        return canonical_arabic(text)
    return text


def normalize_text(text: str) -> str:
    """Normalise a message before vectorising; the engine calls the same function at inference."""
    out = unicodedata.normalize("NFKC", canonical_model_text(text))
    out = _INVISIBLE.sub("", out)
    out = out.translate(_ARABIC_LETTERS)
    out = _ARABIC_MARKS.sub("", out)
    out = out.lower()
    for pattern, replacement in _OBFUSCATIONS:
        out = out.replace(pattern, replacement)
    out = _EMAIL_RE.sub(_email_placeholder, out)
    out = _URL_RE.sub(_url_placeholder, out)
    out = _IBAN_RE.sub(" ibanx ", out)
    out = _LONG_NUMBER_RE.sub(" numx ", out)
    return _WHITESPACE.sub(" ", out).strip()


# Message cleaning --------------------------------------------------------------------------------
#
# The dataset build (datasets.clean_message_text) runs every row through clean_text before the
# canonical Arabic mapping. The engine must do the same to raw text before scoring
# (model_input_text), or the models see dashes, HTML entities and corpus placeholders that no
# training row contained. Both sides use these helpers, so there is one copy.

# Seed of the dataset build. NUS placeholder values derive from it, so changing it changes the data.
DATASET_SEED = "burhan-datasets-v1"
# Longest message text in the datasets: longer emails are cut to it, longer rows of other channels
# are dropped.
MAX_TEXT_CHARS = 2000


def stable_hash(*parts: str) -> int:
    """A 64-bit hash that is the same on every run and machine (unlike Python's hash())."""
    digest = hashlib.blake2b("\x1f".join(parts).encode("utf-8"), digest_size=8).digest()
    return int.from_bytes(digest, "big")


_HSPACE = re.compile(r"[^\S\n]+")
_SPACED_NEWLINE = re.compile(r" ?\n ?")
_MANY_NEWLINES = re.compile(r"\n{3,}")


def normalize_whitespace(text: str) -> str:
    """Collapse runs of spaces and tabs, keep single line breaks, allow at most one blank line."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = _HSPACE.sub(" ", text)
    text = _SPACED_NEWLINE.sub("\n", text)
    text = _MANY_NEWLINES.sub("\n\n", text)
    return text.strip()


# Source artefacts that identify a corpus rather than a scam. They are rewritten in every source
# before the dedupe key is built: masked digits become digits, NUS placeholders become values,
# mailing-list tags and a leading "Subject:" are removed, and HTML markup is reduced to its text.
_MASKED_DIGITS = re.compile(r"(?<![A-Za-z0-9])(?:X{4,}|x{4,})(?![A-Za-z0-9])")
_NUS_PLACEHOLDERS = (
    (re.compile(r"(?:<|&lt;)#(?:>|&gt;)"), "#"),
    (re.compile(r"(?:<|&lt;)DECIMAL(?:>|&gt;)", re.IGNORECASE), "#.#"),
    (re.compile(r"(?:<|&lt;)TIME(?:>|&gt;)", re.IGNORECASE), "#:##"),
    (re.compile(r"(?:<|&lt;)DATE(?:>|&gt;)", re.IGNORECASE), "#/#"),
)
_LIST_PREFIX = re.compile(r"^\s*(?:(?:re|fwd?|aw|sv)\s*:\s*)*\[[^\]\n]{1,24}\]\s*", re.IGNORECASE)
_RE_PREFIX = re.compile(r"^\s*((?:(?:re|fwd?|aw|sv)\s*:\s*)+)", re.IGNORECASE)
_SUBJECT_PREFIX = re.compile(r"^\s*subject\s*:\s*", re.IGNORECASE)
_HTML_BLOCKS = re.compile(r"<(script|style|head)\b[^>]*>.*?</\1\s*>|<!--.*?-->", re.IGNORECASE | re.DOTALL)
_HTML_TAG_NAMES = (
    "html|head|body|title|meta|link|base|style|script|noscript|div|span|p|br|hr|font|center|b|i|u|s|"
    "em|strong|small|big|sup|sub|strike|del|ins|nobr|wbr|pre|code|blockquote|q|cite|abbr|address|"
    "a|img|map|area|table|thead|tbody|tfoot|tr|td|th|col|colgroup|caption|ul|ol|li|dl|dt|dd|h[1-6]|"
    "form|input|select|option|textarea|button|label|fieldset|legend|iframe|frame|frameset|o:p"
)
_HTML_TAG = re.compile(r"</?(?:" + _HTML_TAG_NAMES + r")\b[^<>]{0,800}>", re.IGNORECASE)
_HTML_BREAK = re.compile(r"<(?:br|/p|/div|/tr|/li|/h[1-6]|hr)\b[^<>]{0,200}>", re.IGNORECASE)
# Tags are only removed from texts that are clearly HTML, so "a<b and c>d" in an SMS survives.
_HTML_HINT = re.compile(
    r"<(?:html|body|head|br|p|div|font|table|tr|td|span|center|strong|meta|title|b|i|u)\s*/?>"
    r"|<(?:a|img|font|div|table|td|p|span|meta|body)\s+[\w:-]+\s*=",
    re.IGNORECASE,
)
_SEPARATOR_LINE = re.compile(r"^[ \t]*(?:_{4,}|={4,}|-{4,}|\*{4,}|~{4,}|#{4,})[ \t]*$", re.MULTILINE)
_SEPARATOR_RUN = re.compile(r"_{3,}|={3,}|\*{4,}|~{4,}|#{4,}|-{5,}")
# Mailing-list tags seen in the email corpora; removed wherever they appear (subject lines repeat
# inside quoted replies), not only at the start.
_LIST_TAG = re.compile(
    r"\[(?:r|bulk|opensuse|python-dev|python-3000|perl[\w-]*|uai|sugar|dmdx|mhln|ilug|spambayes|sadev"
    r"|ot|lkml|fedora[\w-]*|debian[\w-]*|zzzzteana|razor-users|sa-talk|vos|gecko)\]",
    re.IGNORECASE,
)


def _digit_run(match: re.Match[str]) -> str:
    # A fixed digit pattern instead of a random one, so the rewrite is deterministic.
    return ("4827193650" * (len(match.group(0)) // 10 + 1))[: len(match.group(0))]


def _nus_value(template: str, seed_text: str) -> str:
    digit = str(1 + stable_hash(DATASET_SEED, "nus", seed_text) % 9)
    return template.replace("#", digit)


def strip_markup(text: str) -> str:
    """Visible text of HTML mail: blocks and comments removed, tags dropped, entities decoded."""
    if "<" not in text and "&" not in text:
        return text
    out = text
    if _HTML_HINT.search(out):
        out = _HTML_BLOCKS.sub(" ", out)
        out = _HTML_BREAK.sub("\n", out)
        out = _HTML_TAG.sub(" ", out)
    for _ in range(2):
        decoded = html.unescape(out)
        if decoded == out:
            break
        out = decoded
    return out.replace("\xa0", " ")


def strip_source_artefacts(text: str) -> str:
    """Rewrite the corpus-specific placeholders and markup listed above (all sources)."""
    out = strip_markup(text)
    for pattern, template in _NUS_PLACEHOLDERS:
        seed_text = out
        out = pattern.sub(lambda m, t=template, st=seed_text: _nus_value(t, st), out)
    out = _MASKED_DIGITS.sub(_digit_run, out)
    out = _SEPARATOR_LINE.sub("", out)
    out = _SEPARATOR_RUN.sub(" ", out)
    out = _LIST_TAG.sub(" ", out)
    out = _SUBJECT_PREFIX.sub("", out, count=1)
    # Mailing-list tags such as [R] or [opensuse] sit after any Re: or Fwd:, which are kept.
    for _ in range(4):
        prefix = _RE_PREFIX.match(out)
        head = prefix.group(1) if prefix else ""
        rest = out[len(prefix.group(0)) :] if prefix else out
        stripped = _LIST_PREFIX.sub("", rest, count=1)
        if stripped == rest:
            break
        out = head + stripped
    return out


def clean_text(text: str) -> str:
    """Dashes replaced, corpus artefacts and HTML markup removed, whitespace normalised. No length cut."""
    # Dashes are replaced again after the artefact pass, because decoding HTML entities (&mdash;) can
    # bring them back.
    return normalize_whitespace(strip_source_artefacts(text.translate(_DASHES)).translate(_DASHES))


def model_input_text(text: str) -> str:
    """Raw message text cleaned and cut exactly like every training row, before canonical_model_text.

    Training text is canonical_model_text(clean_text(raw)) with emails cut to MAX_TEXT_CHARS, so the
    engine calls canonical_model_text(model_input_text(raw)) for the transformer and
    normalize_text(model_input_text(raw)) for the baseline. Dataset rows are already clean, and
    the trainers call normalize_text on them directly.
    """
    return clean_text(text)[:MAX_TEXT_CHARS].rstrip()


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    rows = []
    with path.open(encoding="utf-8") as handle:
        for line_no, line in enumerate(handle, start=1):
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError as exc:
                raise ValueError(f"{display_path(path)} line {line_no} is not valid JSON") from exc
    return rows


def load_split(data_dir: Path, name: str, *, required: bool = True) -> list[dict[str, Any]] | None:
    path = data_dir / f"{name}.jsonl"
    if not path.exists():
        if required:
            raise FileNotFoundError(f"Missing dataset split {display_path(path)}. Run pnpm ml:data first.")
        return None
    return read_jsonl(path)


def file_sha256(path: Path) -> str | None:
    if not path.exists():
        return None
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_json(path: Path) -> dict[str, Any]:
    content = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(content, dict):
        raise ValueError(f"{display_path(path)} does not hold a JSON object")
    return content


def read_manifest(data_dir: Path) -> tuple[dict[str, Any] | None, str | None]:
    """The dataset manifest (if any) and the SHA-256 of its bytes, which ties a model to its data."""
    path = data_dir / "manifest.json"
    if not path.exists():
        return None, None
    try:
        content = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        content = None
    return (content if isinstance(content, dict) else None), file_sha256(path)


def now_dubai() -> datetime:
    return datetime.now(DUBAI_TZ).replace(microsecond=0)


def display_path(path: Path | str) -> str:
    """A repository-relative path, so committed metadata never carries a personal home folder."""
    resolved = Path(path).resolve()
    try:
        return resolved.relative_to(REPO_ROOT).as_posix()
    except ValueError:
        return resolved.name


def strip_dashes(value: Any) -> Any:
    """Replace em and en dashes anywhere in a nested value; committed files must not contain them."""
    if isinstance(value, str):
        return value.translate(_DASHES)
    if isinstance(value, Mapping):
        return {strip_dashes(k): strip_dashes(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [strip_dashes(v) for v in value]
    return value


def _json_default(value: Any) -> Any:
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, np.floating):
        return float(value)
    if isinstance(value, np.ndarray):
        return value.tolist()
    if isinstance(value, Path):
        return display_path(value)
    raise TypeError(f"Cannot serialise {type(value).__name__}")


def write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(strip_dashes(payload), indent=2, ensure_ascii=False, default=_json_default)
    path.write_text(text + "\n", encoding="utf-8")


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(strip_dashes(text), encoding="utf-8")


def _rounded(value: float | None, digits: int = 4) -> float | None:
    if value is None or not np.isfinite(value):
        return None
    return round(float(value), digits)


def binary_metrics(
    y_true: Sequence[int] | np.ndarray, prob: Sequence[float] | np.ndarray, threshold: float
) -> dict:
    """Threshold and ranking metrics; ranking metrics are None when only one class is present."""
    from sklearn.metrics import average_precision_score, roc_auc_score

    y = np.asarray(y_true, dtype=int)
    p = np.asarray(prob, dtype=float)
    pred = (p >= threshold).astype(int)
    tp = int(((pred == 1) & (y == 1)).sum())
    fp = int(((pred == 1) & (y == 0)).sum())
    fn = int(((pred == 0) & (y == 1)).sum())
    tn = int(((pred == 0) & (y == 0)).sum())
    n = len(y)
    positives = int(y.sum())
    both_classes = 0 < positives < n
    # Undefined values stay None ("n/a" in the cards) instead of a misleading 0: precision when
    # nothing was flagged, recall and F1 when the slice has no positives at all.
    precision = tp / (tp + fp) if tp + fp else None
    recall = tp / positives if positives else None
    f1 = None
    if positives:
        p_val, r_val = precision or 0.0, recall or 0.0
        f1 = 2 * p_val * r_val / (p_val + r_val) if p_val + r_val else 0.0
    return {
        "n": n,
        "positives": positives,
        "roc_auc": _rounded(roc_auc_score(y, p)) if both_classes else None,
        "pr_auc": _rounded(average_precision_score(y, p)) if both_classes else None,
        "precision": _rounded(precision),
        "recall": _rounded(recall),
        "f1": _rounded(f1),
        "accuracy": _rounded((tp + tn) / n) if n else None,
        "false_positive_rate": _rounded(fp / (fp + tn)) if fp + tn else None,
        "brier": _rounded(float(np.mean((p - y) ** 2))) if n else None,
        "confusion_matrix": {"tn": tn, "fp": fp, "fn": fn, "tp": tp},
    }


def best_f1_threshold(y_true: Sequence[int] | np.ndarray, prob: Sequence[float] | np.ndarray) -> float:
    """The probability cut-off with the best F1; 0.5 when F1 is undefined (one class only).

    The cut-off sits halfway between the lowest score it flags and the next score below it. That
    gives the same validation predictions but leaves a margin, instead of a threshold exactly at
    one validation score that any slightly lower test score would fall under.
    """
    from sklearn.metrics import precision_recall_curve

    y = np.asarray(y_true, dtype=int)
    p = np.asarray(prob, dtype=float)
    if len(y) == 0 or y.min() == y.max():
        return 0.5
    precision, recall, thresholds = precision_recall_curve(y, p)
    precision, recall = precision[:-1], recall[:-1]
    denom = precision + recall
    f1 = np.divide(2 * precision * recall, denom, out=np.zeros_like(denom), where=denom > 0)
    best = float(thresholds[int(np.argmax(f1))])
    below = p[p < best]
    return (best + float(below.max())) / 2 if below.size else best


def grouped_metrics(
    groups: Sequence[Any], y_true: np.ndarray, prob: np.ndarray, threshold: float
) -> dict[str, dict]:
    """binary_metrics for every distinct group value, sorted by group name."""
    keys = np.asarray(["unknown" if g is None or g == "" else str(g) for g in groups])
    result = {}
    for key in sorted(set(keys.tolist())):
        mask = keys == key
        result[key] = binary_metrics(np.asarray(y_true)[mask], np.asarray(prob)[mask], threshold)
    return result


def labels_of(rows: Sequence[Mapping[str, Any]]) -> np.ndarray:
    return np.asarray([int(row["label"]) for row in rows], dtype=int)


def summarize_rows(rows: Sequence[Mapping[str, Any]], by: Iterable[str] = ()) -> dict[str, Any]:
    """Counts used in metrics files and model cards: size, positives, synthetic share, breakdowns."""
    n = len(rows)
    positives = sum(int(row.get("label", 0)) for row in rows)
    synthetic = sum(bool(row.get("synthetic")) for row in rows)
    summary: dict[str, Any] = {
        "rows": n,
        "positives": positives,
        "negatives": n - positives,
        "synthetic_share": _rounded(synthetic / n) if n else None,
    }
    for key in by:
        counts: Counter[str] = Counter()
        pos: Counter[str] = Counter()
        syn: Counter[str] = Counter()
        for row in rows:
            value = row.get(key)
            name = "unknown" if value is None or value == "" else str(value)
            counts[name] += 1
            pos[name] += int(row.get("label", 0))
            syn[name] += bool(row.get("synthetic"))
        summary[f"by_{key}"] = {
            name: {
                "rows": count,
                "positives": pos[name],
                "synthetic_share": _rounded(syn[name] / count),
            }
            for name, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
        }
    return summary


def fmt(value: Any) -> str:
    """Format a metric for a markdown table."""
    if value is None:
        return "n/a"
    if isinstance(value, float):
        return f"{value:.4f}"
    return str(value)


def md_table(headers: Sequence[str], rows: Iterable[Sequence[Any]]) -> str:
    lines = ["| " + " | ".join(headers) + " |", "|" + "|".join("---" for _ in headers) + "|"]
    for row in rows:
        lines.append("| " + " | ".join(fmt(cell) for cell in row) + " |")
    return "\n".join(lines)


def metrics_row(name: str, metrics: Mapping[str, Any] | None) -> list[Any]:
    if not metrics:
        return [name, 0, None, None, None, None, None, None]
    return [
        name,
        metrics.get("n"),
        metrics.get("roc_auc"),
        metrics.get("pr_auc"),
        metrics.get("precision"),
        metrics.get("recall"),
        metrics.get("f1"),
        metrics.get("false_positive_rate"),
    ]


METRICS_HEADERS = ("Set", "Rows", "ROC-AUC", "PR-AUC", "Precision", "Recall", "F1", "False positive rate")


_HOME_PATH = re.compile(r"/(?:Users|home)/[^/\s]+")


def _scrub(text: str, limit: int = 300) -> str:
    """Hide home-folder paths and cap the length of manifest text copied into committed files."""
    cleaned = _HOME_PATH.sub("~", text.replace(str(REPO_ROOT) + "/", "")).strip()
    return cleaned if len(cleaned) <= limit else cleaned[: limit - 3].rstrip() + "..."


def manifest_lines(manifest: Mapping[str, Any] | None) -> list[str]:
    """Human-readable notes from whatever the dataset manifest provides; never fails on its shape."""
    if not manifest:
        return []
    lines = []
    for key in ("description", "split_method", "split", "notes", "built_at", "created_at"):
        value = manifest.get(key)
        label = key.replace("_", " ").capitalize()
        if isinstance(value, str) and value.strip():
            lines.append(f"{label}: {_scrub(value)}")
        elif isinstance(value, Mapping):
            for sub_key, sub_value in value.items():
                if isinstance(sub_value, str | int | float):
                    lines.append(f"{label} {sub_key}: {_scrub(str(sub_value))}")
    return lines


def manifest_sources(manifest: Mapping[str, Any] | None) -> list[list[str]]:
    """Rows of (source, licence, URL) from a manifest "sources" list or mapping, when present."""
    licence_keys = ("license", "licence", "licence_as_found", "license_as_found")
    if not manifest:
        return []
    sources = manifest.get("sources")
    items: list[tuple[str, Any]] = []
    if isinstance(sources, Mapping):
        items = list(sources.items())
    elif isinstance(sources, list):
        items = [(str(i), item) for i, item in enumerate(sources)]
    rows = []
    for key, item in items:
        if isinstance(item, Mapping):
            name = str(item.get("name") or item.get("id") or item.get("source") or key)
            licence = next((str(item[k]) for k in licence_keys if item.get(k)), "not recorded")
            url = str(item.get("url") or item.get("homepage") or "")
            # Pipes would break the markdown table the rows end up in.
            rows.append([_scrub(cell, 200).replace("|", "/") for cell in (name, licence, url)])
        elif isinstance(item, str):
            rows.append([_scrub(item, 200).replace("|", "/"), "not recorded", ""])
    return rows


def manifest_summary(manifest: Mapping[str, Any] | None) -> dict[str, list]:
    """The parts of a manifest a model card shows; the full manifest stays with the data."""
    return {"notes": manifest_lines(manifest), "sources": manifest_sources(manifest)}
