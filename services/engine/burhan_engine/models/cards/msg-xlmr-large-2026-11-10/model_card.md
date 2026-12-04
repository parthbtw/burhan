# Model card: msg-xlmr-large-2026-11-10

## Purpose

Scores an SMS or email in English or Arabic and returns the probability that it is a scam, phishing or spam message (label 1 in the bundle's label policy; government and financial impersonation is one part of that class). It is one signal inside the Burhan Engine risk fusion. It never declares a message Confirmed Fake on its own; that verdict needs a human-confirmed case or indicator.

## Model

- Base model: FacebookAI/xlm-roberta-large, fine-tuned for two labels (legit, scam)
- Selected from: FacebookAI/xlm-roberta-large
- Selection rule: validation macro-F1, English and Arabic weighted equally
- Maximum length: 256 tokens; longer messages are truncated
- Calibration: temperature scaling fit on validation, temperature 1.866
- Decision threshold: 0.7931 (best validation F1)
- Threshold for precision of at least 0.95 on validation: 0.056
- Served as: int8 dynamically quantized ONNX, 563 MB
- CPU latency: p50 51 ms per message on the Colab CPU

## Data

- Bundle: burhan_messages_v1.zip, SHA-256 63714d53e98b0cdaf3b4e4ad80563c6fc907055992cbd79def17d7969b2e2b6f
- Rows: train 314336, validation 37382, test 39956, demo checks 12
- Synthetic share: train 13%, test 20%
- Synthetic rows are flagged in the bundle; the dataset cards explain how they were made.
- Public rows come from the sources in the bundle manifest; data/cards holds their licences.
- Test rows from template families never seen in training: 2240
- Exact duplicate texts between train and test: 0
- Split files checked against the manifest SHA-256: train.jsonl, val.jsonl, test.jsonl, demo_checks.jsonl

## Results on the test split

| Metric | Transformer | TF-IDF reference (notebook) | Transformer as served (int8 ONNX) |
|---|---|---|---|
| Macro-F1 | 0.986 | 0.967 | 0.986 |
| Scam F1 | 0.982 | 0.957 | 0.981 |
| Precision | 0.985 | 0.960 | 0.981 |
| Recall | 0.979 | 0.954 | 0.982 |
| False positive rate | 0.008 | 0.021 | 0.010 |
| ROC-AUC | 0.998 | 0.994 | 0.998 |
| PR-AUC | 0.997 | 0.989 | 0.994 |

By language:

| Language | Rows | Transformer macro-F1 | TF-IDF reference macro-F1 | Transformer recall | Transformer FPR |
|---|---|---|---|---|---|
| ar | 11360 | 0.983 | 0.964 | 0.968 | 0.007 |
| en | 28525 | 0.987 | 0.968 | 0.982 | 0.008 |
| mixed | 71 | 0.945 | 0.845 | 0.850 | 0.000 |

Synthetic versus public rows:

| Group | Rows | Transformer macro-F1 | TF-IDF reference macro-F1 |
|---|---|---|---|
| public | 32045 | 0.985 | 0.971 |
| synthetic | 7911 | 0.988 | 0.948 |

Seen versus held-out template families:

| Group | Rows | Transformer recall | Transformer FPR | Reference recall | Reference FPR |
|---|---|---|---|---|---|
| held_out | 2240 | 0.991 | 0.018 | 0.903 | 0.086 |

Test-only benchmark sources (no rows in train or validation, the best guide to new traffic):

| Benchmark source | Rows | Transformer recall | Transformer FPR | Reference recall | Reference FPR |
|---|---|---|---|---|---|
| beawake_eval | 24 | 0.917 | 0.000 | 0.833 | 0.083 |
| qatar_scam_shield_eval | 15 | 1.000 | 0.000 | 0.857 | 0.000 |
| scam_game_gcc_cards | 172 | 0.892 | 0.029 | 0.735 | 0.043 |
| scamguardbench | 361 | 1.000 | 0.121 | 1.000 | 0.422 |
| all benchmarks, pooled | 572 | 0.958 | 0.090 | 0.894 | 0.304 |

For comparison, the fallback the engine ships (msg-tfidf-lr-2026-11-10) scored macro-F1 0.970 (English 0.970, Arabic 0.970), ROC-AUC 0.995 and false positive rate 0.025 on the full test split of bundle 63714d53e98b, from services/engine/burhan_engine/models/artifacts/message_tfidf_lr.metrics.json. This run used the same bundle and test split. The TF-IDF reference column above shares its features but skips its text normaliser, C search and calibration, so it scores a little lower than the shipped fallback.

Calibration: expected calibration error on test went from 0.011 to 0.005 after temperature scaling.

Export check on 500 test messages: int8 decisions agree with PyTorch on 99.6%, largest probability difference 0.6480, identical token ids on 100.0%. The int8 model matches the PyTorch model closely.

## Limits

- Part of the training data is synthetic or machine-translated. Real messages will score lower than this test split until a pilot retrains on real, consented reports.
- The model reads text only. The engine rules check links, sender IDs and the Registry.
- Scam wording drifts quickly. The held-out family rows are the best guide to unseen patterns.
- Mixed-language and very short messages are the hardest; metrics.json lists the worst errors.
- Latency was measured on a Colab CPU and will differ on the engine host.
- Arabic SMS is mostly not natural Arabic: only 1.4% of 28797 Arabic SMS rows were written by people in Arabic; the rest is machine-translated, LLM-written or written for this project. Machine-translated rows are not counted in the synthetic share above. Arabic scores on real traffic can be lower than the Arabic test numbers suggest.
- The UAE-specific scam and legitimate families are hand-written and template-built for this project, not collected from real victims.
- These families always stay in train because the demo and the Seal depend on them, so demo-check scores are not an unseen-data result: burhan_sealed_official_message, fake_seal_code_copy, fee_refund_finance_dept, otp_code_with_do_not_share_warning, retail_promo_optout.
- The overall test split shares sources and formats with the training data. Its false positive rate is 0.008; on the test-only benchmarks, which have no training rows, it is 0.090, which understates what new traffic can look like. The table above shows each source.

## Intended use and human oversight

A scoring signal for Burhan Verify and Burhan Command, always shown with reasons. Model output alone is at most Suspicious (high risk). Analysts confirm cases, approve takedowns and publish warnings; the model only suggests. It judges channels and messages, never people.
