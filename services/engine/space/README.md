---
title: Burhan Engine
colorFrom: gray
colorTo: blue
sdk: docker
app_port: 7860
pinned: false
---

# Burhan Engine

The analysis service behind Burhan Verify and Burhan Command: the fine-tuned XLM-R large scam-message model, the LightGBM link model, the English and Arabic warning-sign detectors, risk scoring, and the look-alike domain checker.

Every endpoint except GET /health needs the X-Engine-Key header. This Space is private; it is deployed from the Burhan repository with scripts/hf-space.py.
