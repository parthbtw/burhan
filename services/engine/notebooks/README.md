# Training the Burhan message transformer in Google Colab

This folder holds one notebook, burhan_message_transformer.ipynb. It trains Burhan's strongest scam-message model on a Google Colab GPU and saves the files the engine needs. You press Run all, wait, and the finished model appears in your Google Drive.

The engine works without this model. It falls back to the smaller TF-IDF model that ships in the repository, so nothing breaks while the transformer is missing.

## What you need

- A Google account with Google Drive, signed in to Google Colab (https://colab.research.google.com).
- The data bundle, already in your Drive at My Drive/Burhan_Colab/burhan_messages_v1.zip. You do not need to unzip it.
- The Google Drive app on your Mac, so the finished model syncs back automatically.
- Plan for about three to five hours of runtime on a G4 (longer on smaller GPUs). The training set has about 314,000 messages and the notebook trains three models to pick the best one. Keep the tab open and the laptop awake and plugged in. If you want it faster, set TRAIN_ALL_CANDIDATES = False in the settings cell: it then trains only XLM-R large, which takes roughly half the time.

## If G4 and A100 will not connect: use the L4 version

There are two notebooks in this folder:

- burhan_message_transformer.ipynb: for a G4 or A100. It trains three models and keeps the best (about 3 to 5 hours on a G4).
- burhan_message_transformer_l4.ipynb: for an L4 (24 GB). It trains only XLM-R large, the strongest model, for two passes over the data, with smaller batches so it fits in memory. XLM-R base runs only as a backup if the large model fails. Expect about 3 to 5 hours on an L4.

Both produce the same output files, and the steps below are the same. Just open the L4 file in Step 1 and choose L4 in Step 2.

## Step 1: open the notebook in Colab

Option A, upload the file (simplest):

1. Open https://colab.research.google.com.
2. Click File, then Upload notebook.
3. Choose this file from the repository on your Mac: services/engine/notebooks/burhan_message_transformer.ipynb (inside the Burhan folder in Developer).
4. The notebook opens in a new tab.

Option B, open it from GitHub:

1. In Colab, click File, then Open notebook, then the GitHub tab.
2. Tick Include private repos and allow Colab to see your GitHub account when asked.
3. Search for parthbtw/burhan, pick the branch that has the notebook, and click the notebook name.

## Step 2: choose a GPU

1. Click Runtime, then Change runtime type.
2. Under Hardware accelerator, choose G4. Any other GPU in the list (L4, A100, T4) also works, just more slowly.
3. Click Save.

If you skip this step, the notebook stops at the GPU check with a message telling you to do it.

## Step 3: run everything

1. Click Runtime, then Run all.
2. When Colab asks to connect to Google Drive, click Connect to Google Drive, choose your account and click Allow. The notebook needs this to read the bundle and to save the model.
3. Leave the tab open. Each step shows a small spinner while it runs and a green tick when done.

The first time, the install step may restart the session on purpose (it prints "The session restarts now"). When Colab reconnects, click Runtime, then Run all again. The second run skips the slow install.

## What you should see, step by step

| Step in the notebook | What it shows | Roughly how long |
|---|---|---|
| My settings | The list of three candidate models | A second |
| My GPU check | The GPU name and memory, for example a G4 with its memory size | A few seconds |
| My package install | A list of package versions | 1 to 3 minutes |
| My data | "SHA-256 verified" for train.jsonl, val.jsonl, test.jsonl and demo_checks.jsonl, then tables of rows by split, language and label | Under a minute |
| My baseline | Scores for a TF-IDF reference model on validation and test | 5 to 15 minutes |
| My training run | A progress bar and a score table after every epoch, for each of the three models | 2.5 to 4.5 hours in total |
| My model selection and calibration | A table ranking the three models, and a calibration chart | Under a minute |
| My test evaluation | Results tables, charts, the demo checks and the 25 worst mistakes each way | Under a minute |
| My ONNX export | "Exported with torchscript" and the file sizes | 3 to 10 minutes |
| My parity and speed checks | Agreement numbers, time per message, and the int8 test scores | 2 to 15 minutes |
| My saved outputs | The list of saved files and "Copied to Google Drive" | 1 to 3 minutes |
| My summary | The headline numbers in plain English, then "Google Drive upload finished" and the next step | A few seconds to a few minutes (it waits for the upload to Drive) |

A browser download of a zip file may also start at the end. That zip is only a backup copy; you can ignore it if the Drive copy worked.

## Step 4: bring the model back to the Mac

The notebook saves everything to My Drive/Burhan_Colab/outputs/VERSION, where VERSION looks like msg-xlmr-large-2026-11-10. The summary cell prints the exact name.

1. In Colab, wait for the last cell to print "Google Drive upload finished" before you close or disconnect the runtime. Then, on the Mac, open Finder, then Google Drive, then My Drive, then Burhan_Colab, then outputs, and check that the folder named VERSION is there with model.onnx, tokenizer.json and burhan_model.json inside. A small cloud icon next to the files is fine: Google Drive streams files on demand, and the fetch command downloads them as it copies.
2. Open Terminal and run:

```bash
cd ~/Developer/Burhan
pnpm ml:fetch-transformer
```

If the feat/engine-models branch has not been merged into main yet, run the same command from the branch folder instead:

```bash
cd ~/Developer/burhan-models
pnpm ml:fetch-transformer
```

This copies the new model into the engine of that folder, at services/engine/burhan_engine/models/artifacts/transformer. Those files are not committed to git because they are large, so they do not move between folders or branches with git. If you ran the fetch in ~/Developer/burhan-models and the branch is merged into main later, run pnpm ml:fetch-transformer once more from ~/Developer/Burhan. The Drive copy is still there, so this takes a minute.

### Another copy: the GitHub Release

The trained model msg-xlmr-large-2026-11-10 is also attached to a private GitHub Release named model-msg-xlmr-large-2026-11-10, so a teammate can install it without your Google Drive. Download the three files into one folder, then:

```bash
cd ~/Developer/Burhan/services/engine
gh release download model-msg-xlmr-large-2026-11-10 -R parthbtw/burhan -D /tmp/burhan-model
uv run python -m burhan_engine.training.fetch_transformer --source /tmp/burhan-model
```

## Step 5: confirm it worked

Start the engine from the same folder where you ran the fetch in Step 4. If the branch is merged into main:

```bash
cd ~/Developer/Burhan
pnpm dev:engine
```

If you used the branch folder in Step 4:

```bash
cd ~/Developer/burhan-models
pnpm dev:engine
```

Then, in a second Terminal window:

```bash
curl http://localhost:8000/health
```

The answer lists the loaded model versions. You should see the same VERSION the notebook printed, starting with msg-. If you still see a version starting with msg-tfidf-lr, the engine is using the fallback model: check that the fetch step finished without errors, that you ran the fetch in the same folder you start the engine from, and restart the engine. If you see "message": null, the engine was started from a folder whose code cannot load models yet (main before the branch is merged): stop it and start pnpm dev:engine from ~/Developer/burhan-models, where you ran the fetch.

## If something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| "No GPU is attached" | The runtime has no GPU | Do Step 2, then Runtime, Run all |
| The session restarted after the install step | Expected the first time | Runtime, Run all again |
| An upload button appears in the data step | The notebook could not find the bundle in Drive | Click the button and choose burhan_messages_v1.zip from your Mac, or move the file to My Drive/Burhan_Colab and run again |
| "SHA-256 mismatch" | The bundle file is damaged or incomplete | Download or copy burhan_messages_v1.zip into Drive again, wait for the upload to finish, then run again |
| "has no SHA-256 for train, val and test" or "lists hashes for ... but the bundle does not contain them" | The zip in Drive is not the bundle the dataset build wrote, or it is incomplete | Copy data/processed/burhan_messages_v1.zip from the repository on the Mac into My Drive/Burhan_Colab again, then run again |
| "rows out of dataset order" or "rows came back out of file order" | The Trainer returned predictions in a different order from the data, so the metrics would be wrong | Do not use the run; take a screenshot of the error and share it |
| /health shows "message": null | The engine was started from a folder that does not have the model code yet (main before the branch is merged) | Stop it and start pnpm dev:engine from ~/Developer/burhan-models, where you ran the fetch |
| /health shows msg-tfidf-lr after a successful fetch | The fetch and the engine ran in different folders | Run pnpm ml:fetch-transformer in the folder you start the engine from, then restart the engine |
| "pip install failed" | A temporary network problem | Runtime, Run all again |
| "CUDA out of memory" for one model | That model did not fit on this GPU | Nothing; the notebook skips it and continues with the others. For a smaller GPU, choose G4 or A100 instead |
| "Every candidate failed" | All three models hit errors | Scroll up to the first red error, take a screenshot and share it |
| "Your session crashed after using all available RAM" | The export step needs more memory | Runtime, Change runtime type, turn on High-RAM if offered, then Run all |
| The page says the runtime disconnected | Colab stopped because the tab was idle or closed | Keep the tab open and the laptop awake, then Run all again |
| "WARNING: parity is weaker than expected" | The small int8 file differs from the full model more than expected | The files are still saved; share metrics.json before using this model |
| The download of the zip did not start | The browser blocked the pop-up | Ignore it; the Drive copy is what matters |
| The folder does not appear on the Mac | Google Drive has not synced yet | Wait a few minutes, or open the Google Drive app and check that sync is on |

## For developers: the smoke test

The notebook has a smoke mode that runs every step on a laptop CPU in about a minute, with a tiny test model and a tiny data file. It proves the code runs end to end; its scores mean nothing.

Set up a Python environment with the same package versions the notebook pins:

```bash
uv venv --python 3.12 /tmp/burhan-nb-venv
VIRTUAL_ENV=/tmp/burhan-nb-venv uv pip install torch==2.15.0 transformers==5.22.2 accelerate==1.15.0 tokenizers==0.23.3 onnx==1.23.2 onnxruntime==1.31.1 onnxscript==0.7.2 sentencepiece==0.2.3 scikit-learn==1.9.1 matplotlib==3.11.2 pandas nbconvert ipykernel
```

Then run the notebook headless, pointing it at a bundle zip and an output folder:

```bash
cd ~/Developer/Burhan/services/engine/notebooks
BURHAN_SMOKE=1 BURHAN_DATA_ZIP=/path/to/burhan_messages_v1.zip BURHAN_OUT_DIR=/tmp/burhan-nb-out \
  /tmp/burhan-nb-venv/bin/jupyter nbconvert --to notebook --execute burhan_message_transformer.ipynb --output /tmp/burhan-nb-executed.ipynb
```

The output folder then holds model.onnx, tokenizer.json, burhan_model.json, metrics.json, model_card.md and the plots. Setting BURHAN_ONNX_EXPORTER=dynamo forces the second export method, which the notebook otherwise uses only if the first one fails.

## What the files contain

- model.onnx: the fine-tuned model in ONNX format with int8 weights. Inputs input_ids and attention_mask (int64, shape batch by tokens), output logits (batch by 2).
- tokenizer.json: the matching Hugging Face fast tokenizer, with truncation to max_length already switched on. Load it with the tokenizers library.
- burhan_model.json: version, base_model, max_length, temperature, threshold, labels (legit, scam), input_names, positive_index and a metrics_summary. The scam probability is softmax(logits divided by temperature) at positive_index, and a message counts as a scam when that probability is at or above threshold.
- metrics.json: every number the notebook computed, including per-language and per-benchmark results, the comparison with a TF-IDF reference model and with the shipped TF-IDF fallback, calibration, export parity and latency.
- model_card.md: a plain description of the model, its data, its results and its limits.
