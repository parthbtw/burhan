# Model card: message_tfidf_lr

Burhan Engine Model B: the Arabic and English scam message classifier, and the offline fallback when the transformer (Model C) is not installed. The training script writes this card from the metrics file; change the template in burhan_engine/training/train_message_model.py, not this file.

| Field | Value |
|---|---|
| Version | msg-tfidf-lr-2026-11-10 |
| Trained at | 2026-11-10T07:39:08+04:00 |
| Algorithm | TF-IDF character n-grams (2 to 5, char_wb) plus word n-grams (1 to 2), logistic regression with balanced class weights, C = 4.0 |
| Vocabulary | 300000 character and 150000 word n-grams |
| Calibration | sigmoid (Platt) scaling on the validation split |
| Decision threshold | 0.3926 |
| Text normaliser | msg-norm-2 |
| Data manifest SHA-256 | 1dda81d1b40273d5edb6b489095f71216e692b667fded17cbbf2180df1d419f1 |

## Purpose

Scores how likely a message (SMS, email, or chat) is a scam, in Arabic, English, or a mix. The output is a calibrated probability that feeds the risk fusion as s_msg. Before vectorising, every text goes through the same normaliser the engine uses: Unicode NFKC, invisible characters removed, Arabic letter forms unified, diacritics and tatweel removed, Arabic digits converted, lowercase, links replaced by their domain words, and long numbers masked.

## Data

| Split | Rows | Scam | Legitimate | Synthetic share |
|---|---|---|---|---|
| train | 314336 | 101792 | 212544 | 0.1324 |
| val | 37382 | 12276 | 25106 | 0.1483 |
| test | 39956 | 13650 | 26306 | 0.1980 |

Training rows by language:

| Language | Rows | Scam | Synthetic share |
|---|---|---|---|
| en | 224176 | 81688 | 0.0943 |
| ar | 89142 | 19625 | 0.2274 |
| mixed | 1018 | 479 | 0.2151 |

Training rows by source:

| Source | Rows | Scam | Synthetic share |
|---|---|---|---|
| seven_phishing_email | 47605 | 19968 | 0.0000 |
| aura_phishing_corpus | 47042 | 24059 | 0.0000 |
| nus_sms_corpus | 34579 | 0 | 0.0000 |
| alharthi_ar_lowquality_tweets | 20143 | 3428 | 0.0000 |
| gulf_ar_tweets_2018_2020 | 20003 | 0 | 0.0000 |
| kaddoura_ar_spam_tweets | 10340 | 1515 | 0.0000 |
| difraud_phishing | 10331 | 3665 | 0.0000 |
| difraud_job_scams | 10043 | 431 | 0.0000 |
| telegram_spam_ham | 8558 | 2712 | 0.0000 |
| deysi_spam_detection | 8332 | 4235 | 0.5083 |
| clair_email_fraud | 7381 | 3043 | 0.0000 |
| alzobudi_ar_spam_ham_tweets | 5709 | 240 | 0.0000 |
| zefang_phishing_email | 5623 | 1742 | 0.0000 |
| apg_jo_arabic_phishing | 5605 | 2965 | 0.9929 |
| uci_sms_spam | 5087 | 588 | 0.0000 |
| spamhunter | 5076 | 5076 | 0.0000 |
| all_scam_spam | 5034 | 2050 | 0.0000 |
| opentextshield_sms_mt | 4713 | 2213 | 0.0395 |
| haseen_ar_phishing | 4587 | 2076 | 1.0000 |
| sentinel_scam_multiclass | 4522 | 2425 | 1.0000 |

Sources recorded in the dataset manifest:

| Source | Licence | URL |
|---|---|---|
| Burhan hand-written synthetic scam messages (English) | n/a (synthetic, written for this project) | data/synthetic/messages/scam_en_school_fee_r.jsonl (round 1, each message written by hand), scam_en_gov_impersonation_r2.jsonl and scam_en_fee_refund_finance_dept.jsonl (round 2, written for this p... |
| Burhan hand-written synthetic scam messages (Arabic) | n/a (synthetic, written for this project) | data/synthetic/messages/scam_ar_mirror_families.jsonl, scam_ar_gov_impersonation_r2.jsonl and scam_ar_fee_refund_finance_dept.jsonl (written for this project as compositional templates) |
| Burhan hand-written synthetic legitimate messages (English) | n/a (synthetic, written for this project) | data/synthetic/messages/legit_en_otp_code_pla.jsonl and legit_en_telecom_mont.jsonl (round 1, each message written by hand) and legit_en_transactional_r2.jsonl (round 2, compositional templates) |
| Burhan hand-written synthetic legitimate messages (Arabic) | n/a (synthetic, written for this project) | data/synthetic/messages/legit_ar_otp_code_pla.jsonl and legit_ar_telecom_mont.jsonl (round 1) and legit_ar_transactional_r2.jsonl (round 2, compositional templates) |
| Arabic SMS spam data (Alsantali) | GPL-3.0 (repo) | https://github.com/KhalidAlsantali/Arabic-SMS-Spam-Data |
| Arabic text spam detection (HosamMukhairez) | unknown (no licence file) | https://github.com/HosamMukhairez/Arabic-Text-Spam-Detection |
| Arabic spam and ham tweets (Kaddoura and Henno 2024) | CC BY 4.0 (Mendeley) | https://data.mendeley.com/datasets/86x733xkb8 |
| Arabic spam and ham tweets labeled (Alzobudi) | CC0: Public Domain (Kaggle listing) | https://www.kaggle.com/datasets/mohammedalialzobudi/arabic-spam-and-ham-tweets-labeled |
| Arabic low-quality tweets and accounts (Alharthi et al. 2021) | unknown (no licence file) | https://github.com/ReemAlharthi/Arabic-Low-Quality-Tweets-and-Accounts-Dataset |
| Scam religious detection (abdessamad-bourkibate) | MIT (HF card) | https://huggingface.co/datasets/abdessamad-bourkibate/Scam-Religious-Detection |
| Tabayn classifier SMS | unknown (no licence file) | https://github.com/bayan6060/Tabayn-classifier- |
| English-Arabic phishing email corpus (Salloum) | GPL-3.0 (GitHub) / CC BY-NC-SA 4.0 (Kaggle) | https://github.com/SaidSalloum/English-Arabic-Phishing-Email-Corpus |
| Arabic phishing and legitimate emails (1,250 samples) | unknown (rianshalyozbaky) / MIT (bacartaleb listing) | https://www.kaggle.com/datasets/rianshalyozbaky/arabic-phishing-and-legitimate-emails-samples |
| Intelligent phishing message Arabic (Alzahrani) | unknown (no licence file) | https://github.com/hudaalzahrani1/Intelligent-Phishing-Message-Arabic |
| UCI SMS Spam Collection, Arabic machine translation (AdeenIlyas) | unknown (repo); UCI terms for the English original | https://github.com/AdeenIlyas/Arabic_Email_Spam_Classifier |
| SMS Spam Multilingual Collection, Arabic column (M2M100) | GPL (HF card) | https://huggingface.co/datasets/dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset |
| OpenTextShield multilingual SMS, Arabic rows | MIT (repo) | https://github.com/TelecomsXChangeAPi/OpenTextShield |
| ASLC-448 Arabic scam call transcripts | CC BY 4.0 (Mendeley) | https://data.mendeley.com/datasets/p384bgyzz3 |
| Egyptian PII call scripts (luna6 config) | Apache-2.0 (HF card warns the ChatGPT-written config may carry terms) | https://huggingface.co/datasets/masterofaudio2077/egyptian-pii-call-scripts |
| all-scam-spam, Arabic-script rows (FredZhang7) | Apache-2.0 (HF card) | https://huggingface.co/datasets/FredZhang7/all-scam-spam |
| Etiaq app Arabic spam additions | unknown (no licence file) | https://github.com/Yaracs01/Etiaq-app |
| Haseen Arabic phishing dataset | MIT (repo) | https://github.com/joryomaira/phishing-dataset-arabic-GP |
| APG Arabic Phishing Guard | NOASSERTION (GitHub cannot classify the licence file) | https://github.com/hashme-husban/APG-Arabic-Phishing-Guard |
| Spam rules, ML, DL and LLM (Intisar3) | MIT (repo) | https://github.com/Intisar3/spam-rules-ml-dl-llm |
| Kurdish scam detector, Arabic seed messages | MIT (repo) | https://github.com/mahmoudyouns22/kurdish-scam-detector |
| Arabic dialectal phishing dataset (sultannizar) | Apache 2.0 (Kaggle listing) | https://www.kaggle.com/datasets/sultannizar/arabic-phishing-dataset |
| Arabic phishing dataset 10k (zeyadkarim) | Apache 2.0 (Kaggle listing) | https://www.kaggle.com/datasets/zeyadkarim/arabic-phishing-dataset-10k-csv |
| Social engineering detection benchmark with LLMs (Alqurashi) | MIT (Kaggle listing) | https://www.kaggle.com/datasets/dohaalqurashi/social-engineering-detection-benchmark-with-llms |
| Qatar Scam Shield eval messages | unknown (no licence file) | https://github.com/rymameuri/Qatar-Scam-Shield- |
| BeAwake eval messages | unknown (no licence file) | https://github.com/Skemo754/BeAwake |
| Scam game cards (Kuwait and GCC) | MIT (repo) | https://github.com/SiteQ8/scam-game |
| ScamBench training, Arabic culture subset | CC BY-SA 4.0 (HF card) | https://huggingface.co/datasets/shaw/scambench-training |
| SANAD Saudi bank SMS parser fixtures | unknown (no licence file) | https://github.com/mmkhamis/SANAD |
| Gulf Arabic tweets 2018 to 2020 | CC BY 4.0 (HF card) | https://huggingface.co/datasets/AhmedSSabir/Gulf-Arabic-Tweets-2018-2020 |
| UCI SMS Spam Collection | CC BY 4.0 (UCI dataset page; the HF mirror ucirvine/sms_spam says unknown) | https://archive.ics.uci.edu/static/public/228/sms+spam+collection.zip |
| SMS Phishing Dataset (Mishra and Soni), Mendeley Data | CC BY 4.0 | https://data.mendeley.com/datasets/f45bkkt8pr/1 |
| NUS SMS Corpus (Chen and Kan 2013) | unknown (repo gives no licence and asks for a citation) | https://github.com/kite1988/nus-sms-corpus |
| British English SMS corpus (via SMISH_DT) | unknown | https://github.com/MarazMia/SMISH_DT |
| ExAIS SMS Spam Dataset (Nigerian SMS) | unknown | https://github.com/AbayomiAlli/SMS-Spam-Dataset (cleaned CSV from MarazMia/SMISH_DT) |
| SmishTank community smishing reports | unknown (smishtank.com terms) | https://smishtank.com/dataset (copy in MarazMia/SMISH_DT) |
| SMS phishing messages from public SMS gateways (IEEE S&P 2024) | MIT | https://github.com/wspr-ncsu/sms-phishing |
| SpamHunter spam SMS reported on Twitter, 2018 to 2022 | unknown | https://github.com/opmusic/SpamHunter_dataset |
| Super SMS dataset (Salman et al.) | unknown | https://github.com/smspamresearch/spstudy |
| Revised Indian SMS dataset | unknown | https://github.com/shshnk158/Multilingual-SMS-spam-detection-using-RNN (via SMISH_DT) |
| DIFrauD, SMS subset | MIT | https://huggingface.co/datasets/redasers/difraud |
| ScamShield dataset (sidzzz07) | MIT | https://huggingface.co/datasets/sidzzz07/scamshield-dataset |
| scam-ham-india | apache-2.0 | https://huggingface.co/datasets/anmolshrivastav/scam-ham-india |
| Discord phishing and scam messages (clean) | MIT | https://huggingface.co/datasets/wangyuancheng/discord-phishing-scam-clean |
| Deysi spam-detection-dataset | apache-2.0 | https://huggingface.co/datasets/Deysi/spam-detection-dataset |
| Hinglish scam text dataset | cc-by-4.0 | https://huggingface.co/datasets/bolewara/hinglish-scam-text-dataset |
| SMS spam categories (vsak) | unknown | https://huggingface.co/datasets/vsak/sms_spam_category |
| Adaption SMS fraud classification | unknown (none in card) | https://huggingface.co/datasets/haxrits/adaption-sms-fraud-classification |
| Balanced SMS smishing dataset (LLM paraphrases of Mishra and Soni), Mendeley Data | CC BY 4.0 | https://data.mendeley.com/datasets/vmg875v4xs/1 |
| India spam SMS (CloveAI) | MIT | https://huggingface.co/datasets/CloveAI/india-spam-sms |
| Scam classification multiclass (Shade63) | unknown (no licence in card) | https://huggingface.co/datasets/Shade63/scam-classification-multiclass |
| Africa smishing SMS phishing (electricsheepafrica) | other | https://huggingface.co/datasets/electricsheepafrica/africa-smishing-sms-phishing |
| Indian scam SMS, synthetic and label-audited | cc-by-4.0 | https://huggingface.co/datasets/Ridham115/indian-scam-sms-synthetic-audited |
| SMS OTP spam dataset | MIT | https://huggingface.co/datasets/alusci/sms-otp-spam-dataset |
| Smishing synthetic (itsG) | unknown | https://huggingface.co/datasets/itsG/smishing-synthetic |
| ScamGuardBench v0.2 (standard and hard) | apache-2.0 | https://huggingface.co/datasets/flowxai/scamguardbench |
| Jawbreaker scam-defense data (v8) | MIT | https://huggingface.co/datasets/build-small-hackathon/jawbreaker-scam-defense-data |
| Fraud messages (emunah) | lgpl-3.0 | https://huggingface.co/datasets/emunah/fraud_messages |
| ScamShield contrastive job-offer letters (rehan-ml) | MIT | https://huggingface.co/datasets/rehan-ml/scamshield-scam-detection-data |
| Aura phishing email corpus | cc-by-4.0 (HF card; the component corpora have their own terms) | https://huggingface.co/datasets/kudzaiprichard/aura-phishing-email-corpus |
| Seven phishing email datasets (Enron, Ling, TREC-05, TREC-06 families) | other | https://huggingface.co/datasets/puyang2025/seven-phishing-email-datasets |
| Phishing email dataset (zefang-liu; Kaggle subhajournal) | lgpl-3.0 | https://huggingface.co/datasets/zefang-liu/phishing-email-dataset |
| PhishingEmailDetection v2.0 (cybersectony), email rows | unknown (none in card) | https://huggingface.co/datasets/cybersectony/PhishingEmailDetectionv2.0 |
| CLAIR fraudulent email corpus (tasksource) | cc-by-3.0 | https://huggingface.co/datasets/tasksource/CLAIR_email_fraud |
| DIFrauD, phishing subset | MIT | https://huggingface.co/datasets/redasers/difraud |
| all-scam-spam junkmail dataset (FredZhang7) | apache-2.0 | https://huggingface.co/datasets/FredZhang7/all-scam-spam |
| Telegram spam ham (thehamkercat) | wtfpl | https://huggingface.co/datasets/thehamkercat/telegram-spam-ham |
| LLMGen phishing email dataset (GPT part) | apache-2.0 | https://huggingface.co/datasets/Dizzzy0x00/LLMGen-Phishing-Email-Dataset |
| Phishing and benign email dataset (darkknight25) | MIT | https://huggingface.co/datasets/darkknight25/phishing_benign_email_dataset |
| DIFrauD, job scams subset (EMSCAD) | MIT | https://huggingface.co/datasets/redasers/difraud |

## Split method

- Description: Arabic and English scam-message classification data for Burhan Model B.
- Split method: Hand-written synthetic rows split by family (the messages_v1 hold-out is pinned; new families get about 20 percent of scam and of legit families to test, 10 percent to val); public rows 80/10/10 by near-duplicate cluster, stratified by source and label; UCI-derived sources train only, except a te...
- C, calibration, and the threshold all use the validation split; the test split is only used for the numbers below.

## Metrics

The threshold 0.3926 was chosen on the validation split to maximise F1. ROC-AUC and PR-AUC do not depend on it.

| Set | Rows | ROC-AUC | PR-AUC | Precision | Recall | F1 | False positive rate |
|---|---|---|---|---|---|---|---|
| Validation | 37382 | 0.9953 | 0.9919 | 0.9546 | 0.9602 | 0.9574 | 0.0223 |
| Test | 39956 | 0.9950 | 0.9910 | 0.9517 | 0.9707 | 0.9611 | 0.0255 |
| Test, ar | 11360 | 0.9928 | 0.9852 | 0.9537 | 0.9582 | 0.9560 | 0.0168 |
| Test, en | 28525 | 0.9957 | 0.9927 | 0.9512 | 0.9749 | 0.9629 | 0.0297 |
| Test, mixed | 71 | 0.9725 | 0.9355 | 0.9286 | 0.6500 | 0.7647 | 0.0196 |
| Test, real | 32045 | 0.9951 | 0.9902 | 0.9576 | 0.9645 | 0.9611 | 0.0171 |
| Test, synthetic | 7911 | 0.9900 | 0.9912 | 0.9401 | 0.9834 | 0.9613 | 0.0813 |
| Test, held-out template families | 2240 | 0.9783 | 0.9716 | 0.8706 | 0.9620 | 0.9140 | 0.1153 |
| Test-only benchmark, beawake_eval | 24 | 0.9861 | 0.9866 | 0.9167 | 0.9167 | 0.9167 | 0.0833 |
| Test-only benchmark, qatar_scam_shield_eval | 15 | 1.0000 | 1.0000 | 1.0000 | 0.8571 | 0.9231 | 0.0000 |
| Test-only benchmark, scam_game_gcc_cards | 172 | 0.9686 | 0.9777 | 0.9551 | 0.8333 | 0.8901 | 0.0571 |
| Test-only benchmark, scamguardbench | 361 | 0.9766 | 0.9601 | 0.6532 | 1.0000 | 0.7902 | 0.4322 |
| Test-only benchmarks, pooled (sources differ in calibration) | 572 | 0.9279 | 0.9253 | 0.7437 | 0.9329 | 0.8276 | 0.3149 |

Held-out families: bank_promo_optout, customs_declaration_cleared, gov_anti_scam_awareness_warning, hajj_official_portal_notice, hajj_umrah_registration, health_insurance_renewal, housing_grant_processing_fee, icp_visa_overstay_fine, municipality_violation_fine, national_lottery_prize, operator_promo_optout, ride_hailing_receipt, telecom_bundle_activated, telecom_monthly_bill, traffic_fine_discount_link, uae_pass_signing_request, utility_bill_ready_official, vaccination_reminder, vehicle_registration_renewal, visa_status_update_official.

### Demo checks

| Id | Language | Label | Probability | Flagged |
|---|---|---|---|---|
| demo-hero-sms-en | en | 1 | 0.9805 | True |
| demo-hero-sms-ar | ar | 1 | 0.9943 | True |
| demo-genuine-sealed-sms | en | 0 | 0.0182 | False |
| demo-copy-attack-sms | en | 1 | 0.9742 | True |
| demo-expired-sealed-sms | en | 0 | 0.0034 | False |
| demo-sister-scam-sms | en | 1 | 0.9301 | True |
| demo-hero-report-en-1 | en | 1 | 0.9805 | True |
| demo-hero-report-en-2 | en | 1 | 0.9877 | True |
| demo-hero-report-en-3 | en | 1 | 0.9840 | True |
| demo-hero-report-en-4 | en | 1 | 0.9288 | True |
| demo-hero-report-ar-1 | ar | 1 | 0.9688 | True |
| demo-hero-report-ar-2 | ar | 1 | 0.9990 | True |

## Limits

- A bag of character and word n-grams: it reacts to wording, not meaning. A scam written in words the training data never used can score low, and a genuine message that borrows scam wording can score high.
- Synthetic messages come from templates. The held-out family row shows how well it handles template families it never saw; real scams vary more than templates do.
- Calibration was fitted on the validation split and can drift on traffic that looks different from the training sources.
- Arabic SMS in the training data is mostly machine-translated or machine-written; natural Arabic SMS is a small share. Arabic scores on real traffic can be lower than the Arabic test numbers suggest.
- The UAE-specific scam examples are hand-written and template-built for this project, not collected from real victims; a pilot should retrain on real, consented reports.
- The Test row shares sources and formats with the training data, so its false positive rate of 2.5% understates what new traffic will see. The test-only benchmarks, about 1.4% of the test split, come from sources with no training rows. At this threshold their false positive rate is 43% on scamguardbench (361 rows; its genuine rows are ordinary bank, tax, utility and delivery notices), and 0% to 8% on the other benchmarks.
- Genuine messages that talk about scams, payments, or offers are the hardest case. Families flagged wrongly at 10% or more on the test split: gov_anti_scam_awareness_warning (46%), bank_promo_optout (19%), telecom_monthly_bill (14%), customs_declaration_cleared (13%), operator_promo_optout (13%). The Registry, the Seal, and the red-flag rules carry these cases in the product, and a person reviews before anything is confirmed.

## Intended use

One input to the risk fusion for Burhan Verify checks and Signal Inbox triage, used when the transformer model is not installed. It explains nothing by itself; the red-flag detectors and highlights do that.

## Human oversight

The model never decides Confirmed fake. On its own its score can make a check Suspicious at most; Confirmed fake needs a case verified by a human analyst or a match with an indicator a human confirmed.
