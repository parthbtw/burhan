<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/burhan-logo-dark.png">
    <img src=".github/assets/burhan-logo.png" alt="Burhan" width="300">
  </picture>
</p>

<h3 align="center">Proof for every government message.</h3>

<p align="center">
  An AI platform that proves genuine government messages, catches impersonation scams in Arabic and English,<br>
  and coordinates the takedown of the fakes before citizens pay.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/UAE%20Hackathon%202026-2nd%20place-C0C0C0?style=for-the-badge" alt="2nd place, UAE Hackathon 2026">
  <a href="https://burhan-drab.vercel.app"><img src="https://img.shields.io/badge/Live%20demo-burhan--drab.vercel.app-5B6AD0?style=for-the-badge" alt="Live demo"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js%2016-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16">
  <img src="https://img.shields.io/badge/React%2019-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Python%203.12-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.12">
  <img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/XLM--RoBERTa-FFD21E?style=flat-square&logo=huggingface&logoColor=black" alt="XLM-RoBERTa">
  <img src="https://img.shields.io/badge/LightGBM-02569B?style=flat-square" alt="LightGBM">
  <img src="https://img.shields.io/badge/Supabase-3FCF8E?style=flat-square&logo=supabase&logoColor=white" alt="Supabase">
  <img src="https://img.shields.io/badge/OpenAI-412991?style=flat-square&logo=openai&logoColor=white" alt="OpenAI">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  <a href="https://burhan-drab.vercel.app"><b>Live demo</b></a> &nbsp;·&nbsp;
  <a href="#watch-the-pitch-video"><b>Pitch video</b></a> &nbsp;·&nbsp;
  <a href="docs/pitch/Burhan-pitch-deck.pdf"><b>Pitch deck</b></a> &nbsp;·&nbsp;
  <a href="#how-it-works"><b>How it works</b></a> &nbsp;·&nbsp;
  <a href="#the-ai"><b>The AI</b></a>
</p>

<br>

<p align="center">
  <a href="#watch-the-pitch-video">
    <img src=".github/assets/burhan-promo.gif" alt="Burhan in 45 seconds: a scam SMS is checked in Burhan Verify, grouped into a campaign in Burhan Command, investigated, taken down by a partner, and a genuine sealed message is verified" width="100%">
  </a>
</p>

<p align="center"><sub>Silent preview. The full 45-second video with voiceover is just below.</sub></p>

---

## Watch the pitch video

https://github.com/user-attachments/assets/12c6175a-09d5-42bc-a633-a1d40aa6c150

<sub>The demo video from the final pitch at UAE Hackathon 2026, where Burhan placed 2nd.</sub>

---

## The problem

A text arrives: *"Fujairah Finance Dept: You have a pending fee refund of AED 350. Claim it within 24 hours..."* It looks official. It is not.

Scammers copy government names, sender IDs and websites, and the person on the other end has no reliable way to tell the real message from the fake. On the government side, reports, threat signals and takedown requests live in separate places, so every fake channel stays live for hours or days until someone, somewhere, gets it removed.

Burhan was built for **Challenge 31: Detecting Government Identity Impersonation**, set by the Government of Fujairah Finance Department, with two targets: **identify fake channels 70% faster** and **cut how long confirmed fakes stay live by 50%**.

## What Burhan does

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>1. Prove what is genuine</h3>
      Real government messages carry a <b>Burhan Seal</b>: a short code bound to the exact text and sender, which anyone can check in seconds. A copied code on a scam text fails. Official websites, sender IDs and hotlines live in an <b>Official Presence Registry</b>, each with a source and a verification date.
    </td>
    <td width="33%" valign="top">
      <h3>2. Detect what is fake</h3>
      Citizens paste any SMS, email, link, number or sender into <b>Burhan Verify</b>. Trained models, rule-based detectors and the Registry return a verdict with every warning sign highlighted in the message and explained in plain Arabic or English, plus a link to the real service.
    </td>
    <td width="33%" valign="top">
      <h3>3. Shut the fakes down</h3>
      Reports flow into <b>Burhan Command</b>, grouped into campaigns. An analyst maps the scam network, generates a tamper-evident <b>Evidence Pack</b>, and sends takedown requests to hosts, registrars, telecom operators and banks, who act on them in their own partner view.
    </td>
  </tr>
</table>

## Screenshots

### Burhan Verify, for citizens

Mobile-first web app, fully bilingual with right-to-left Arabic.

<p align="center">
  <img src=".github/assets/verify-home.png" alt="Burhan Verify home screen" width="32%">
  <img src=".github/assets/verify-result.png" alt="A scam SMS marked Confirmed fake with its warning signs highlighted" width="32%">
  <img src=".github/assets/verify-sealed.png" alt="A genuine government SMS verified through its Burhan Seal" width="32%">
</p>

### Burhan Command, for government teams and partners

<p align="center">
  <img src=".github/assets/command-overview.png" alt="Command overview with KPIs against the 70% and 50% targets" width="100%">
</p>

<p align="center">
  <img src=".github/assets/command-inbox.png" alt="Signal Inbox with 40 citizen reports grouped into one campaign" width="49%">
  <img src=".github/assets/command-case.png" alt="The fee refund campaign case with its live exposure timer" width="49%">
</p>

<p align="center">
  <img src=".github/assets/command-map.png" alt="Scam Network Map of the fee refund campaign" width="49%">
  <img src=".github/assets/command-lookalikes.png" alt="Look-alike Domain Watch" width="49%">
</p>

## How it works

```mermaid
flowchart LR
    subgraph Citizens
        V["Burhan Verify<br/>phone web app"]
    end
    subgraph Government
        C["Burhan Command<br/>analyst, legal, comms"]
    end
    subgraph Partners
        P["Partner view<br/>hosts, registrars, telcos, banks"]
    end

    V -- "check and report" --> W
    C --> W
    P --> W

    W["Web API<br/>Next.js route handlers<br/>verdict rules, Seal, cases"]
    W --> E["Burhan Engine<br/>FastAPI<br/>transformer, TF-IDF, LightGBM,<br/>detectors, look-alike checks"]
    W --> DB[("Supabase<br/>Postgres + Realtime")]
    W --> L["OpenAI<br/>explanations, Ask Burhan,<br/>warning drafts"]
```

1. **Check.** A citizen pastes a message. The web server extracts every link, number, sender and IBAN, looks them up in the Registry, the Seals and human-confirmed fakes, and asks the engine for model scores and red flags.
2. **Decide.** Fixed rules come first: a valid Seal or a full Registry match is *Verified official*; a match with a human-confirmed fake is *Confirmed fake*. Otherwise the model scores and red flags are fused into one risk score. The AI on its own can never say *Confirmed fake*; that always takes a human.
3. **Report.** One tap, anonymous by default. Reports that share a domain, sender, number or IBAN are clustered into a single campaign case, and Command updates live.
4. **Investigate.** The investigator walks through registration records, DNS, hosting, certificates, a safe page fetch and entity extraction, and the Scam Network Map grows with every finding. In the demo this is a recorded run, labelled as such.
5. **Take down.** One click drafts a request per partner in that partner's terms, linked to an Evidence Pack with a SHA-256 hash and a chain of custody. When the partner marks it done, the exposure timer stops and the KPIs update.
6. **Warn.** Comms publishes a bilingual public warning that appears on every phone running Verify.

## The AI

Burhan uses AI in two deliberate ways. **Trained models decide scores**, because they are fast, cheap, reproducible and measurable. **A language model explains and assists** (plain-language reasons, the Ask Burhan chat, warning drafts) but never decides a verdict.

Three models were trained during the hackathon:

| | Main message model | Fallback message model | Link model |
|---|---|---|---|
| **Question** | Is this SMS or email a scam? | Is this SMS or email a scam? | Does this web address look like phishing? |
| **Model** | XLM-RoBERTa large, fine-tuned (about 560M parameters) | TF-IDF character and word n-grams, calibrated logistic regression | LightGBM on 51 lexical features, calibrated |
| **Trained on** | Google Colab, NVIDIA L4 GPU | Laptop CPU | Laptop CPU |
| **Served as** | int8 ONNX, about 30 ms per message on CPU | about 1 ms | about 1 ms |
| **Headline result** | Macro-F1 **0.986** (Arabic 0.983, English 0.987) | Macro-F1 0.970 | **98.5%** recall on look-alikes of 61 unseen UAE government entities, zero false alarms |

What the transformer bought over the fast baseline, measured on data it never saw:

| Test | Transformer | Baseline |
|---|---|---|
| Held-out test set (39,956 messages) | Recall 97.9%, false positives 0.8% | Recall 97.1%, false positives 2.6% |
| Message types never seen in training (2,240 messages) | Recall 99.1%, false positives 1.8% | Recall 90.3%, false positives 8.6% |
| Outside benchmarks with no training rows (572 messages, 4 sources) | Recall 95.8%, false positives **9.0%** | Recall 89.4%, false positives **30.4%** |

The engine falls back automatically: transformer, then the TF-IDF model, then rules alone, so a check never fails because a model is missing. Full metrics, data, limits and intended use are in the model cards under [`services/engine/burhan_engine/models/cards`](services/engine/burhan_engine/models/cards).

### Data

- **391,674 Arabic and English messages** from 69 public datasets plus about 10,450 UAE-style messages written for Burhan and labelled synthetic, deduplicated across sources and split by template family and near-duplicate cluster, so near-copies never leak between training and test. Every source has a dataset card in [`data/cards`](data/cards).
- **400,000 web addresses**, half phishing (PhishTank, OpenPhish, Phishing.Database, PhiUSIIL and others) and half safe (the Tranco ranking plus 202 UAE government domains), stored as text only and never opened.
- **Open government data** for impact estimates: Fujairah population statistics 2024 (Fujairah Statistics Center) and UAE mobile subscriptions (TDRA, through Bayanat), cited in [`data/open-data`](data/open-data) and on the app's Data sources page.

## Features at a glance

| Burhan Verify (citizens) | Burhan Command (government) | Partner view |
|---|---|---|
| Check any SMS, email, link, number or sender | KPI dashboard against the 70% and 50% targets | Requests addressed to this partner only |
| Warning signs highlighted and explained | Signal Inbox and campaign clustering | Evidence Pack and the reasons it is fake |
| Burhan Seal check | Case workflow with an exposure timer | Received, Action taken, Can't act, Need more info |
| "Go to the real one" from the Registry | AI investigator and Scam Network Map | Response deadline from the partner's SLA |
| One-tap anonymous report | Evidence Packs with SHA-256 and custody log | |
| Recovery steps for "I clicked" and "I paid" | Takedown Center | |
| Ask Burhan chat | Look-alike Domain Watch with live DNS and RDAP checks | |
| Official Directory | Official Presence Registry and Seal issuing | |
| Arabic and English, right to left | Bilingual public warnings | |

## Tech stack

| Layer | Technology |
|---|---|
| Web app (Verify, Command, API) | Next.js 16 App Router, React 19, TypeScript (strict), Tailwind CSS 4, next-intl, zod |
| Engine | Python 3.12, FastAPI, pydantic, onnxruntime, tokenizers, scikit-learn, LightGBM, dnspython, httpx |
| Training | Hugging Face Transformers on a Colab GPU, ONNX export with int8 quantisation |
| Database and realtime | Supabase (Postgres, Row Level Security, Realtime) |
| Language model | OpenAI Responses API, with a response cache and template fallbacks |
| Cryptography | Crockford Base32 seal codes with SHA-256 text binding; Ed25519 JWS for sealed documents |
| Testing | Vitest (269 tests), pytest (383 tests), Playwright end to end with axe accessibility checks |
| Hosting | Vercel (web) and a Docker container on Hugging Face Spaces (engine) |

## Run it locally

You need Node 24, pnpm and, for the engine, Python 3.12 with uv.

```bash
pnpm install
pnpm secrets:gen    # creates local env files with random secrets
pnpm dev:web        # http://localhost:3000
```

Open http://localhost:3000/verify for the citizen app and http://localhost:3000/command for the console. With no Supabase keys the app runs on an in-memory demo store; with no OpenAI key it uses templates; with no engine it uses a built-in rule-based analyzer. To run the engine too:

```bash
cd services/engine && uv sync && cd ../..
pnpm dev            # web and engine together
```

Other useful commands:

```bash
pnpm test           # web unit tests
pnpm test:engine    # engine lint and tests
pnpm test:e2e       # the full demo path in a real browser
pnpm demo:reset     # restore the demo data
```

The large transformer is not stored in git. Without it the engine uses the fallback message model automatically.

## Project structure

```
apps/web/            Next.js app: Burhan Verify, Burhan Command, partner view and the API
services/engine/     FastAPI engine: models, detectors, look-alike generator, training code, notebooks
supabase/            Postgres schema, policies and server functions
data/                dataset cards, open data, synthetic messages, demo fixtures
design/brand/        logo sources
docs/                design system, licences and the pitch deck
scripts/             seeding, smoke test, demo safety checks
```

## Responsible by design

- **People confirm, AI suggests.** Only a human can mark something *Confirmed fake*, approve a takedown or publish a warning.
- **Burhan judges channels, never people.** Verdicts are about websites, messages, numbers and accounts.
- **Privacy first.** Checks store no message text, reports are anonymous by default, and no full message text is ever logged.
- **Honest about the demo.** Every partner, person, phone number, IBAN and server in the demo is fictional and labelled simulated. Demo IBANs fail the checksum on purpose, demo IPs come from documentation ranges, and demo look-alike domains are verified to be unregistered by a repeatable safety script. No real takedown request is ever sent.
- **Honest about the models.** Metrics, synthetic data shares and known weak spots are published in the model and dataset cards.

## License

Released under the [MIT License](LICENSE).

---

<p align="center">
  Built by <a href="https://github.com/parthbtw"><b>Parth Kotak</b></a> for UAE Hackathon 2026, Challenge 31: Detecting Government Identity Impersonation.<br>
  <sub>Burhan (برهان) means "proof" in Arabic. All demo data is simulated; Burhan does not imply partnership with or endorsement by any real organization.</sub>
</p>
