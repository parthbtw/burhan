"""Provenance for every source in the Burhan training datasets; datasets.py writes the cards from it.

Licences are recorded as found. By the owner's decision of 10 Nov 2026 they were not checked as a
constraint for this training data, so a card records the licence without judging it.
"""

from __future__ import annotations

from typing import TypedDict


class SourceInfo(TypedDict):
    dataset: str  # "messages" or "urls"
    name: str
    url: str
    licence: str
    language: str
    labels: str  # how the source's own labels map to label 0 and label 1
    problems: list[str]


def _src(
    dataset: str, name: str, url: str, licence: str, language: str, labels: str, *problems: str
) -> SourceInfo:
    return {
        "dataset": dataset,
        "name": name,
        "url": url,
        "licence": licence,
        "language": language,
        "labels": labels,
        "problems": list(problems),
    }


def _msg(name: str, url: str, licence: str, language: str, labels: str, *problems: str) -> SourceInfo:
    return _src("messages", name, url, licence, language, labels, *problems)


def _url(name: str, url: str, licence: str, labels: str, *problems: str) -> SourceInfo:
    return _src("urls", name, url, licence, "n/a (URLs and domains)", labels, *problems)


_DIFRAUD = "https://huggingface.co/datasets/redasers/difraud"

SOURCES: dict[str, SourceInfo] = {
    # Hand-written synthetic messages (data/synthetic/messages, committed).
    "synthetic_scam_en": _msg(
        "Burhan hand-written synthetic scam messages (English)",
        "data/synthetic/messages/scam_en_school_fee_r.jsonl (round 1, each message written by hand), "
        "scam_en_gov_impersonation_r2.jsonl and scam_en_fee_refund_finance_dept.jsonl (round 2, written "
        "for this project as compositional templates: several hand-written variants per sentence, filled "
        "with invented amounts, dates, references and links)",
        "n/a (synthetic, written for this project)",
        "English, a few rows mixed English and Arabic or Hinglish",
        "All label 1. label_kind phishing when the ask is to log in or enter card, OTP, UAE PASS or ID "
        "details on a fake page; scam when the ask is to pay, transfer, call, or reply with a code.",
        "Round 2 adds 16 UAE government-impersonation families (traffic fines, Salik, customs, ICP, "
        "Emirates ID, UAE PASS, FTA, utilities, MOHRE, courts, municipality, social support, Central Bank, "
        "GPSSA, RTA licence, housing) with 100 rows each, and fee_refund_finance_dept (25 rows, always in "
        "train; worded unlike the demo texts and kept off the demo look-alike domains).",
        "Round-2 rows come from templates, so rows inside one family are close to each other; families are "
        "held out whole, so this does not leak between splits.",
        "Invented look-alike domains and phone numbers were never checked for registration; do not reuse "
        "them as demo seed data.",
        "Real organisation names appear because they are the parties being impersonated.",
    ),
    "synthetic_scam_ar": _msg(
        "Burhan hand-written synthetic scam messages (Arabic)",
        "data/synthetic/messages/scam_ar_mirror_families.jsonl, scam_ar_gov_impersonation_r2.jsonl and "
        "scam_ar_fee_refund_finance_dept.jsonl (written for this project as compositional templates)",
        "n/a (synthetic, written for this project)",
        "Arabic (Modern Standard Arabic and Gulf dialect; SMS, WhatsApp and email)",
        "All label 1, same label_kind rule as the English set.",
        "The same 20 scam families as the English round-1 set (25 rows each, same family ids, so a family "
        "is held out in both languages at once), the 16 round-2 government-impersonation families (100 "
        "rows each) and fee_refund_finance_dept (25 rows, train only).",
        "Some rows copy official wording or carry a pasted Burhan code (fake_seal_code_copy); with and "
        "without links; some ask to call or reply on WhatsApp.",
        "Not reviewed by a native speaker. Template grammar is not always perfect (for example plural "
        "agreement after numbers), which is common in real scams but not in official messages.",
    ),
    "synthetic_legit_en": _msg(
        "Burhan hand-written synthetic legitimate messages (English)",
        "data/synthetic/messages/legit_en_otp_code_pla.jsonl and legit_en_telecom_mont.jsonl (round 1, each "
        "message written by hand) and legit_en_transactional_r2.jsonl (round 2, compositional templates)",
        "n/a (synthetic, written for this project)",
        "English, a few rows mixed English and Arabic",
        "All label 0. label_kind legit, ham for personal messages, promo for legitimate retail offers.",
        "Hard negatives on purpose: scam vocabulary (fine, refund, OTP, urgent) that points only to "
        "official channels.",
        "Round 2 adds 20 families of 105 rows with links to official domains, codes, AED amounts and Latin "
        "sender IDs: traffic fines, Salik, customs, ICP, UAE PASS, FTA, utilities, MOHRE, courts, "
        "municipality, social support, card OTPs, bank transfers, GPSSA, delivery codes, appointments, "
        "government service receipts, and operator, bank and retail promotions with an opt-out line.",
        "Helpline numbers, fees and reference formats are from general knowledge and not fact-checked; do "
        "not reuse them as Registry or recovery facts.",
        "The Arabic halves of mixed rows have not been reviewed by a native speaker.",
    ),
    "synthetic_legit_ar": _msg(
        "Burhan hand-written synthetic legitimate messages (Arabic)",
        "data/synthetic/messages/legit_ar_otp_code_pla.jsonl and legit_ar_telecom_mont.jsonl (round 1) and "
        "legit_ar_transactional_r2.jsonl (round 2, compositional templates)",
        "n/a (synthetic, written for this project)",
        "Arabic (MSA and Gulf or Emirati dialect), some rows mixed Arabic and English",
        "All label 0. label_kind legit, ham for personal messages, promo for legitimate retail offers.",
        "Same family ids as the English legitimate set, so a family is held out in both languages at once.",
        "Round 2 (20 families of 105 rows) puts Latin sender IDs, links to official domains, codes and AED "
        "amounts into legitimate Arabic text, including three promotion families (operator, bank, retail; "
        "315 rows) that name real retailers such as noon and Namshi.",
        "Not reviewed by a native speaker; organisation details are not fact-checked.",
    ),
    # English public message sources, in dedupe priority order.
    "uci_sms_spam": _msg(
        "UCI SMS Spam Collection",
        "https://archive.ics.uci.edu/static/public/228/sms+spam+collection.zip",
        "CC BY 4.0 (UCI dataset page; the HF mirror ucirvine/sms_spam says unknown)",
        "English (UK SMS)",
        "ham -> 0 (ham); spam -> 1. label_kind phishing, spam or promo was borrowed from the Mendeley "
        "smishing and vsak relabels; orig_label stays spam.",
        "Old UK premium-rate spam from about 2012.",
        "Three Arabic files are machine translations of this corpus, so it and its translations are kept "
        "in the training split only, to avoid cross-language leakage.",
    ),
    "mendeley_smishing": _msg(
        "SMS Phishing Dataset (Mishra and Soni), Mendeley Data",
        "https://data.mendeley.com/datasets/f45bkkt8pr/1",
        "CC BY 4.0",
        "English",
        "ham -> 0; spam -> 1 (spam); Smishing -> 1 (phishing).",
        "4,908 of 5,971 rows were UCI messages relabelled; they were dropped as duplicates.",
        "The raw file is cp1252 with mojibake, repaired with ftfy.",
    ),
    "nus_sms_corpus": _msg(
        "NUS SMS Corpus (Chen and Kan 2013)",
        "https://github.com/kite1988/nus-sms-corpus",
        "unknown (repo gives no licence and asks for a citation)",
        "English (Singapore English chat)",
        "All ham -> 0. family is nus_sms_corpus:u<user id>.",
        "Ham only. Some messages are truncated at apostrophes in the raw release.",
        "Personal chat, unlike government or bank notifications.",
    ),
    "british_english_sms": _msg(
        "British English SMS corpus (via SMISH_DT)",
        "https://github.com/MarazMia/SMISH_DT",
        "unknown",
        "English",
        "spam -> 1.",
        "873 of 875 rows are already in UCI; the 2 left differ only by a repaired apostrophe.",
    ),
    "exais_sms": _msg(
        "ExAIS SMS Spam Dataset (Nigerian SMS)",
        "https://github.com/AbayomiAlli/SMS-Spam-Dataset (cleaned CSV from MarazMia/SMISH_DT)",
        "unknown",
        "English (Nigerian English)",
        "HAM -> 0; SPAM -> 1 (spam). The assembly step keeps a SPAM row only when it carries a scam cue "
        "(credential or card request, prize, blocked account, KYC, premium-rate code, money lure, link "
        "plus urgency); the rest are dropped as promo_spam.",
        "SPAM is mostly telco promotions, quotes and operator notices, not fraud.",
        "langid removed 369 non-English rows.",
    ),
    "smishtank": _msg(
        "SmishTank community smishing reports",
        "https://smishtank.com/dataset (copy in MarazMia/SMISH_DT)",
        "unknown (smishtank.com terms)",
        "English (US)",
        "All -> 1. Advertisement -> spam; romance, finance, job, loans, lawsuits -> scam; account alert, "
        "delivery, prize, other -> phishing.",
        "Positives only. Contains live phishing URLs stored as text only.",
    ),
    "sp24_smishing": _msg(
        "SMS phishing messages from public SMS gateways (IEEE S&P 2024)",
        "https://github.com/wspr-ncsu/sms-phishing",
        "MIT",
        "English",
        "All -> 1 (phishing).",
        "Positives only. The source's phishing label includes casino and affair spam.",
        "Near-duplicate template campaigns were cut by the sourcing step (one had 3,130 variants).",
    ),
    "spamhunter": _msg(
        "SpamHunter spam SMS reported on Twitter, 2018 to 2022",
        "https://github.com/opmusic/SpamHunter_dataset",
        "unknown",
        "English (a few Arabic and mixed rows)",
        "All -> 1 (spam). family is spamhunter:<year>. The assembly step drops genuine OTP messages and "
        "fraud advisories without a link or phone call to action, and rows without a scam cue that read "
        "as promotions or carry no link or phone number (promo_spam).",
        "Positives only. The source masks digits as X (rewritten as digit runs) and is lemmatised.",
        "Spam mixes promotions and scams.",
    ),
    "super_sms": _msg(
        "Super SMS dataset (Salman et al.)",
        "https://github.com/smspamresearch/spstudy",
        "unknown",
        "English (some romanized Hindi)",
        "0 -> ham; 1 -> spam. The assembly step drops every row (both labels) in the lowercased, digit- and "
        "punctuation-free format of its commercial-versus-personal part, OTPs and advisories in label 1, "
        "and label-1 rows without a scam cue that read as promotions (promo_spam).",
        "Rows merged from UCI, NUS and SpamHunter were dropped as duplicates; the rest is mainly Indian "
        "promotional and scam SMS, partly lowercased with digits stripped (format shortcut).",
        "spam mixes promotions and scams.",
    ),
    "revised_indian_sms": _msg(
        "Revised Indian SMS dataset",
        "https://github.com/shshnk158/Multilingual-SMS-spam-detection-using-RNN (via SMISH_DT)",
        "unknown",
        "English",
        "ham -> 0; spam -> 1. Label-1 rows are kept only with a scam cue; the rest (Big Bazaar, BSNL, Jio "
        "and similar promotions) are dropped as promo_spam.",
        "Bank and telco templates were capped by the near-duplicate rule.",
    ),
    "difraud_sms": _msg(
        "DIFrauD, SMS subset",
        _DIFRAUD,
        "MIT",
        "English",
        "0 -> ham; 1 (deceptive) -> spam.",
        "Almost all rows are UCI or Mendeley copies; only 69 new rows remain.",
    ),
    "scamshield_sidzzz": _msg(
        "ScamShield dataset (sidzzz07)",
        "https://huggingface.co/datasets/sidzzz07/scamshield-dataset",
        "MIT",
        "English",
        "Legitimate -> 0; UPI, KYC, lottery, loan fraud -> 1 (scam). General Spam / Telemarketing rows are "
        "dropped (genuine operator and retail promotions); label-0 rows from investment-scam group chats "
        "(professor, assistant, stock tips) and one-to-three-word fragments are dropped; label-1 OTPs and "
        "advisories without a call to action are dropped.",
        "62k rows duplicated earlier sources; 920 more were dropped for disagreeing labels.",
    ),
    "scam_ham_india": _msg(
        "scam-ham-india",
        "https://huggingface.co/datasets/anmolshrivastav/scam-ham-india",
        "apache-2.0",
        "English",
        "ham -> 0; spam -> 1.",
        "Mixes real and synthetic Indian SMS without a per-row flag (kept as synthetic=false).",
    ),
    "discord_phishing_scam": _msg(
        "Discord phishing and scam messages (clean)",
        "https://huggingface.co/datasets/wangyuancheng/discord-phishing-scam-clean",
        "MIT",
        "English",
        "0 -> legit; 1 -> phishing.",
        "Real Discord chat plus added Steam gift and crypto phishing; the source writes links as <URL>.",
    ),
    "deysi_spam_detection": _msg(
        "Deysi spam-detection-dataset",
        "https://huggingface.co/datasets/Deysi/spam-detection-dataset",
        "apache-2.0",
        "English",
        "not_spam -> 0 (legit); spam -> 1 (spam).",
        "Topic confound: not_spam rows are Reddit-style data requests, spam rows are promotional posts that "
        "read as LLM-written (marked synthetic by inference).",
    ),
    "hinglish_scam_text": _msg(
        "Hinglish scam text dataset",
        "https://huggingface.co/datasets/bolewara/hinglish-scam-text-dataset",
        "cc-by-4.0",
        "English and romanized Hinglish (labelled en)",
        "0 -> legit; 1 -> scam.",
        "3.3k rows were UCI copies and were dropped.",
    ),
    "sms_spam_category": _msg(
        "SMS spam categories (vsak)",
        "https://huggingface.co/datasets/vsak/sms_spam_category",
        "unknown",
        "English",
        "phising -> 1 (phishing); advertisement -> 1 (spam; the source calls it promo).",
        "UCI spam split by type; only 22 non-UCI rows remain. Kept in train only, like UCI.",
    ),
    "adaption_sms_fraud": _msg(
        "Adaption SMS fraud classification",
        "https://huggingface.co/datasets/haxrits/adaption-sms-fraud-classification",
        "unknown (none in card)",
        "English",
        "legit -> 0; fraud subtypes -> 1 (scam).",
        "Small and noisy: the source labels benign promotions as legit; 167 conflicting rows were dropped.",
    ),
    "mendeley_balanced_smishing": _msg(
        "Balanced SMS smishing dataset (LLM paraphrases of Mishra and Soni), Mendeley Data",
        "https://data.mendeley.com/datasets/vmg875v4xs/1",
        "CC BY 4.0",
        "English",
        "spam -> 1 (spam); smishing -> 1 (phishing).",
        "Paraphrases of UCI and Mendeley spam, lowercased; kept in train only so a paraphrase never sits in "
        "a test split next to its original in train.",
    ),
    "india_spam_sms": _msg(
        "India spam SMS (CloveAI)",
        "https://huggingface.co/datasets/CloveAI/india-spam-sms",
        "MIT",
        "English",
        "0 -> legit; 1 -> scam.",
        "Template-generated (synthetic by inference): 20k rows from about 5.6k templates.",
        "Useful hard negatives such as Aadhaar, Passport Seva and bank notices.",
    ),
    "sentinel_scam_multiclass": _msg(
        "Scam classification multiclass (Shade63)",
        "https://huggingface.co/datasets/Shade63/scam-classification-multiclass",
        "unknown (no licence in card)",
        "English (Indian context)",
        "0 legit -> 0; government_impersonation, financial_fraud, romance/parcel/sextortion -> 1 (scam); "
        "bank_phishing -> 1 (phishing).",
        "Templated, synthetic by inference. Government impersonation is highly relevant to Burhan.",
    ),
    "africa_smishing": _msg(
        "Africa smishing SMS phishing (electricsheepafrica)",
        "https://huggingface.co/datasets/electricsheepafrica/africa-smishing-sms-phishing",
        "other",
        "English",
        "none -> 0 (legit); every smishing type -> 1 (phishing). orig_label keeps the smishing type.",
        "Fully synthetic. Includes government_impersonation and tax_refund types.",
    ),
    "indian_scam_sms_synth": _msg(
        "Indian scam SMS, synthetic and label-audited",
        "https://huggingface.co/datasets/Ridham115/indian-scam-sms-synthetic-audited",
        "cc-by-4.0",
        "English",
        "safe -> 0; scam -> 1. family is indian_scam_sms_synth:<topic>.",
        "LLM-written; genuine look-alikes included.",
    ),
    "sms_otp_spam": _msg(
        "SMS OTP spam dataset",
        "https://huggingface.co/datasets/alusci/sms-otp-spam-dataset",
        "MIT",
        "English",
        "valid -> 0; templates never labelled valid -> 1 (spam).",
        "Synthetic; only 10 rows remain after template dedupe.",
    ),
    "smishing_synthetic_itsg": _msg(
        "Smishing synthetic (itsG)",
        "https://huggingface.co/datasets/itsG/smishing-synthetic",
        "unknown",
        "English",
        "Label inferred from the completion text: legitimate -> 0, scam or phishing -> 1.",
        "Synthetic prompt and completion pairs; the label is an inference.",
    ),
    "scamguardbench": _msg(
        "ScamGuardBench v0.2 (standard and hard)",
        "https://huggingface.co/datasets/flowxai/scamguardbench",
        "apache-2.0",
        "English",
        "no_indicators -> 0 (legit); scam_likely -> 1 (scam); the ambiguous suspicious subset was dropped.",
        "An evaluation benchmark, so it is kept in the test split only and never trained on.",
        "Uses example.com placeholder domains. 335 of 361 rows are synthetic.",
    ),
    "jawbreaker_scam": _msg(
        "Jawbreaker scam-defense data (v8)",
        "https://huggingface.co/datasets/build-small-hackathon/jawbreaker-scam-defense-data",
        "MIT",
        "English",
        "risk_level safe -> 0; dangerous -> 1 (scam); needs_check and suspicious dropped.",
        "Synthetic; .example domains and Ref NNNN suffixes are format shortcuts.",
    ),
    "emunah_fraud_messages": _msg(
        "Fraud messages (emunah)",
        "https://huggingface.co/datasets/emunah/fraud_messages",
        "lgpl-3.0",
        "English",
        "All -> 1 (scam or phishing). family is emunah_fraud_messages:<category>.",
        "Positives only. Placeholders such as [FAKE LINK] and [MASKED EMAIL] are shortcuts.",
    ),
    "scamshield_rehan_synthetic": _msg(
        "ScamShield contrastive job-offer letters (rehan-ml)",
        "https://huggingface.co/datasets/rehan-ml/scamshield-scam-detection-data",
        "MIT",
        "English",
        "safe letter -> 0; scam letter (asks for an upfront payment) -> 1.",
        "Synthetic contrastive pairs; only the synthetic_v4_money_signal part was kept.",
    ),
    "aura_phishing_corpus": _msg(
        "Aura phishing email corpus",
        "https://huggingface.co/datasets/kudzaiprichard/aura-phishing-email-corpus",
        "cc-by-4.0 (HF card; the component corpora have their own terms)",
        "English",
        "ham -> 0; Nazario -> 1 (phishing); Nigerian_Fraud -> 1 (scam); spam corpora -> 1 (spam).",
        "Capped at 60k by water-filling over sub-corpus and label. Text is subject plus body, max 2,000 "
        "characters.",
    ),
    "seven_phishing_email": _msg(
        "Seven phishing email datasets (Enron, Ling, TREC-05, TREC-06 families)",
        "https://huggingface.co/datasets/puyang2025/seven-phishing-email-datasets",
        "other",
        "English",
        "0 -> ham; 1 -> spam.",
        "Spam-corpus labels, not phishing. Capped at 60k by water-filling.",
    ),
    "zefang_phishing_email": _msg(
        "Phishing email dataset (zefang-liu; Kaggle subhajournal)",
        "https://huggingface.co/datasets/zefang-liu/phishing-email-dataset",
        "lgpl-3.0",
        "English",
        "Safe Email -> 0; Phishing Email -> 1 (phishing).",
        "Tokenized and lowercased (format shortcut). Phishing Email is often generic spam.",
    ),
    "phishing_email_v2_cybersectony": _msg(
        "PhishingEmailDetection v2.0 (cybersectony), email rows",
        "https://huggingface.co/datasets/cybersectony/PhishingEmailDetectionv2.0",
        "unknown (none in card)",
        "English",
        "0 -> legit; 1 -> phishing; URL rows skipped.",
        "16k of 17k email rows duplicated other corpora; 173 remain.",
    ),
    "clair_email_fraud": _msg(
        "CLAIR fraudulent email corpus (tasksource)",
        "https://huggingface.co/datasets/tasksource/CLAIR_email_fraud",
        "cc-by-3.0",
        "English",
        "NOT_FRAUD -> 0 (legit); FRAUD -> 1 (scam, 419 advance-fee).",
        "Topic confound: legit rows are State Department emails. Quoted-printable artifacts remain. "
        "Rows that are mostly base64 were dropped by the assembly step.",
    ),
    "difraud_phishing": _msg(
        "DIFrauD, phishing subset",
        _DIFRAUD,
        "MIT",
        "English",
        "0 -> legit; 1 -> phishing.",
        "Legit rows include Enron and Hacking Team emails.",
    ),
    "all_scam_spam": _msg(
        "all-scam-spam junkmail dataset (FredZhang7)",
        "https://huggingface.co/datasets/FredZhang7/all-scam-spam",
        "apache-2.0",
        "English",
        "is_spam=0 -> 0 (legit); is_spam=1 -> 1 (spam).",
        "A merge of SpamAssassin, Enron, UCI and hand-collected rows; most duplicates were removed.",
    ),
    "telegram_spam_ham": _msg(
        "Telegram spam ham (thehamkercat)",
        "https://huggingface.co/datasets/thehamkercat/telegram-spam-ham",
        "wtfpl",
        "English",
        "ham -> 0; spam -> 1.",
        "Lowercased and punctuation-stripped (format shortcut); some preprocessed email text remains.",
    ),
    "llmgen_phishing_email": _msg(
        "LLMGen phishing email dataset (GPT part)",
        "https://huggingface.co/datasets/Dizzzy0x00/LLMGen-Phishing-Email-Dataset",
        "apache-2.0",
        "English",
        "0 -> legit; 1 -> phishing.",
        "Synthetic, OpenAI-generated; the near-duplicate cap removed 953 rows.",
    ),
    "darkknight_phishing_benign": _msg(
        "Phishing and benign email dataset (darkknight25)",
        "https://huggingface.co/datasets/darkknight25/phishing_benign_email_dataset",
        "MIT",
        "English",
        "benign -> 0; phishing -> 1.",
        "Small synthetic set of short emails, including homoglyph links and fake government alerts.",
    ),
    "difraud_job_scams": _msg(
        "DIFrauD, job scams subset (EMSCAD)",
        _DIFRAUD,
        "MIT",
        "English",
        "0 -> legit; 1 (fraudulent job posting) -> scam.",
        "Long-form job posts capped at 2,000 characters; heavily imbalanced (about 4% scam).",
    ),
    # Arabic public message sources, in dedupe priority order.
    "alsantali_ar_sms_spam": _msg(
        "Arabic SMS spam data (Alsantali)",
        "https://github.com/KhalidAlsantali/Arabic-SMS-Spam-Data",
        "GPL-3.0 (repo)",
        "Arabic (Saudi dialect SMS)",
        "0 non-spam -> 0 (ham); 1 spam -> 1 (spam). Label-1 rows are kept only with a scam cue; genuine "
        "Saudi retail promotions (Abyat, Redtag, Arabian Oud) are dropped as promo_spam.",
        "The only sizeable native Arabic SMS spam set found; still small (156 spam, about 30 after the cue "
        "filter).",
    ),
    "hosam_ar_text_spam": _msg(
        "Arabic text spam detection (HosamMukhairez)",
        "https://github.com/HosamMukhairez/Arabic-Text-Spam-Detection",
        "unknown (no licence file)",
        "Arabic",
        "non_spam -> 0 (ham); spam -> 1.",
        "Lenient labels: telecom offers and job ads sit in non-spam.",
    ),
    "kaddoura_ar_spam_tweets": _msg(
        "Arabic spam and ham tweets (Kaddoura and Henno 2024)",
        "https://data.mendeley.com/datasets/86x733xkb8",
        "CC BY 4.0 (Mendeley)",
        "Arabic",
        "Ham -> 0; Spam -> 1 (spam).",
        "Domain mismatch: ham is almost all news-account tweets; spam is adult content, clickbait and ads.",
    ),
    "alzobudi_ar_spam_ham_tweets": _msg(
        "Arabic spam and ham tweets labeled (Alzobudi)",
        "https://www.kaggle.com/datasets/mohammedalialzobudi/arabic-spam-and-ham-tweets-labeled",
        "CC0: Public Domain (Kaggle listing)",
        "Arabic",
        "Ham -> 0; Spam -> 1 (spam), capped at 300 rows by a seeded sample (off-target for Burhan).",
        "Spam is mostly sexual solicitation and fake medical excuse sales; ham is student chatter.",
    ),
    "alharthi_ar_lowquality_tweets": _msg(
        "Arabic low-quality tweets and accounts (Alharthi et al. 2021)",
        "https://github.com/ReemAlharthi/Arabic-Low-Quality-Tweets-and-Accounts-Dataset",
        "unknown (no licence file)",
        "Arabic",
        "clean_labeled 0 -> 0 (ham); clean_labeled 1 -> 1 (spam), coupon-code rows capped at 300; raw scam "
        "tweets (RawData_SCAM_Tweet) -> 1 (scam) only when they solicit (WhatsApp, sign up, managed "
        "accounts, guaranteed profit, deposit); the rest are dropped as account_level_label_noise.",
        "RawData_SCAM_Tweet is account-level labelling of forex and stock-tip accounts, so market news, "
        "replies and poems were labelled scam. The kept rows are cleaned the way the authors cleaned "
        "clean_labeled (canonical spelling, links as one token, no mentions, hashtag signs, digits, "
        "emoji or punctuation), so both labels share one format.",
    ),
    "religious_scam_tweets": _msg(
        "Scam religious detection (abdessamad-bourkibate)",
        "https://huggingface.co/datasets/abdessamad-bourkibate/Scam-Religious-Detection",
        "MIT (HF card)",
        "Arabic",
        "Legitimate Religious Post -> 0 (legit); Explicit Religious Scam and Suspicious Religious "
        "Manipulation -> 1 (scam). Real Twitter rows stay 1 only with a sorcery, healer or donation cue; "
        "the rest are dropped. (Before this fix every row, including the legitimate class, was mapped to 1.)",
        "3,102 rows are templated synthetic charity appeals; template siblings are clustered and kept in "
        "one split.",
    ),
    "tabayn_ar_sms": _msg(
        "Tabayn classifier SMS",
        "https://github.com/bayan6060/Tabayn-classifier-",
        "unknown (no licence file)",
        "Arabic",
        "safe -> 0 (legit); phish -> 1 (phishing).",
        "All marked synthetic (many survey rows are word-shuffled). Placeholder links such as "
        "secure-login.co are shortcuts.",
    ),
    "salloum_bilingual_phish_email": _msg(
        "English-Arabic phishing email corpus (Salloum)",
        "https://github.com/SaidSalloum/English-Arabic-Phishing-Email-Corpus",
        "GPL-3.0 (GitHub) / CC BY-NC-SA 4.0 (Kaggle)",
        "Arabic (translated from English)",
        "legit -> 0; phishing -> 1.",
        "Translations of English emails; the English originals are not in this dataset.",
    ),
    "ar_phish_legit_emails_1250": _msg(
        "Arabic phishing and legitimate emails (1,250 samples)",
        "https://www.kaggle.com/datasets/rianshalyozbaky/arabic-phishing-and-legitimate-emails-samples",
        "unknown (rianshalyozbaky) / MIT (bacartaleb listing)",
        "Arabic (machine translated)",
        "Legal Email -> 0 (legit); Phish Email -> 1 (scam, translated 419 letters).",
        "The legal rows are Arabic translations of UCI SMS ham in order, so the source stays in train only.",
    ),
    "alzahrani_ar_phish_emails": _msg(
        "Intelligent phishing message Arabic (Alzahrani)",
        "https://github.com/hudaalzahrani1/Intelligent-Phishing-Message-Arabic",
        "unknown (no licence file)",
        "Arabic (machine translated)",
        "0 -> legit; 1 -> spam.",
        "Machine translation of Enron-style and SpamAssassin-style mail; kept in train only. Every text "
        "starts with the translated word for Subject.",
    ),
    "uci_sms_mt_adeenilyas": _msg(
        "UCI SMS Spam Collection, Arabic machine translation (AdeenIlyas)",
        "https://github.com/AdeenIlyas/Arabic_Email_Spam_Classifier",
        "unknown (repo); UCI terms for the English original",
        "Arabic (machine translated)",
        "ham -> 0; spam -> 1.",
        "Translation of UCI with leftover English tokens; kept in train only with UCI.",
    ),
    "uci_sms_mt_m2m100": _msg(
        "SMS Spam Multilingual Collection, Arabic column (M2M100)",
        "https://huggingface.co/datasets/dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset",
        "GPL (HF card)",
        "Arabic (machine translated)",
        "ham -> 0; spam -> 1.",
        "Lower-quality translation of the same UCI messages; kept in train only with UCI, except a seeded "
        "tenth of the ham rows that goes to test (and is dropped when its cluster touches train) so the "
        "machine-translation shortcut can be measured.",
    ),
    "opentextshield_sms_mt": _msg(
        "OpenTextShield multilingual SMS, Arabic rows",
        "https://github.com/TelecomsXChangeAPi/OpenTextShield",
        "MIT (repo)",
        "Arabic (machine translated)",
        "ham -> 0; spam -> 1 (spam); phishing -> 1 (phishing). spam rows are kept only with a scam cue or a "
        "link or phone number and no promotion wording; OTPs and advisories in label 1 are dropped.",
        "Translated from English and Indonesian SMS corpora that overlap UCI; kept in train only. 476 "
        "augmented rows are marked synthetic.",
    ),
    "aslc448_ar_scam_calls": _msg(
        "ASLC-448 Arabic scam call transcripts",
        "https://data.mendeley.com/datasets/p384bgyzz3",
        "CC BY 4.0 (Mendeley)",
        "Arabic (MSA and eight dialects)",
        "not_scam -> 0 (legit); scam -> 1 (scam).",
        "Simulated phone-call scripts with caller and receiver labels, not SMS (channel other).",
    ),
    "egyptian_pii_call_scripts": _msg(
        "Egyptian PII call scripts (luna6 config)",
        "https://huggingface.co/datasets/masterofaudio2077/egyptian-pii-call-scripts",
        "Apache-2.0 (HF card warns the ChatGPT-written config may carry terms)",
        "Arabic (Egyptian)",
        "scam domain -> 1 (scam); the 22 other domains -> 0 (legit).",
        "LLM-written call scripts; scripts over 2,000 characters are dropped by the assembly step.",
    ),
    "fredzhang_all_scam_spam_ar": _msg(
        "all-scam-spam, Arabic-script rows (FredZhang7)",
        "https://huggingface.co/datasets/FredZhang7/all-scam-spam",
        "Apache-2.0 (HF card)",
        "Arabic",
        "0 -> ham; 1 -> spam.",
        "Written with ChatGPT help per the author (synthetic). Also present in all_scam_spam; the Arabic "
        "copy wins by priority.",
    ),
    "etiaq_ar_spam_extra": _msg(
        "Etiaq app Arabic spam additions",
        "https://github.com/Yaracs01/Etiaq-app",
        "unknown (no licence file)",
        "Arabic",
        "ham -> 0; spam -> 1.",
        "LLM-style generic rows appended to the Alsantali set; some spreadsheet artifacts remain.",
    ),
    "haseen_ar_phishing": _msg(
        "Haseen Arabic phishing dataset",
        "https://github.com/joryomaira/phishing-dataset-arabic-GP",
        "MIT (repo)",
        "Arabic (Saudi context)",
        "0 -> legit; 1 -> phishing.",
        "Manually collected and AI-generated with no per-row flag, so all synthetic. Channel guessed from "
        "length.",
    ),
    "apg_jo_arabic_phishing": _msg(
        "APG Arabic Phishing Guard",
        "https://github.com/hashme-husban/APG-Arabic-Phishing-Guard",
        "NOASSERTION (GitHub cannot classify the licence file)",
        "Arabic (Jordanian and Gulf)",
        "normal -> 0 (legit); attack types -> 1 (phishing).",
        "8,936 LLM-generated SMS (synthetic); 54 official Jordanian SMS are real hard negatives.",
    ),
    "intisar3_bilingual_spam": _msg(
        "Spam rules, ML, DL and LLM (Intisar3)",
        "https://github.com/Intisar3/spam-rules-ml-dl-llm",
        "MIT (repo)",
        "Arabic (Gulf and Omani, some Arabizi)",
        "ham -> 0; spam -> 1.",
        "Template-generated plus 20 hand-made obfuscation cases. Synthetic.",
    ),
    "agadar_iraqi_seeds": _msg(
        "Kurdish scam detector, Arabic seed messages",
        "https://github.com/mahmoudyouns22/kurdish-scam-detector",
        "MIT (repo)",
        "Arabic (Iraqi)",
        "ham -> 0; scam -> 1.",
        "Hand-authored seed messages; small. Synthetic.",
    ),
    "sultannizar_dialectal_phishing": _msg(
        "Arabic dialectal phishing dataset (sultannizar)",
        "https://www.kaggle.com/datasets/sultannizar/arabic-phishing-dataset",
        "Apache 2.0 (Kaggle listing)",
        "Arabic (Levantine, Egyptian, Gulf, Maghrebi)",
        "safe -> 0 (legit); phishing -> 1.",
        "Synthetic; phishing rows often end with a warning emoji (shortcut).",
    ),
    "zeyadkarim_ar_phishing_10k": _msg(
        "Arabic phishing dataset 10k (zeyadkarim)",
        "https://www.kaggle.com/datasets/zeyadkarim/arabic-phishing-dataset-10k-csv",
        "Apache 2.0 (Kaggle listing)",
        "Arabic",
        "0 -> legit; 1 -> phishing.",
        "10,000 rows reduce to 280 unique templates. Synthetic.",
    ),
    "alqurashi_se_benchmark": _msg(
        "Social engineering detection benchmark with LLMs (Alqurashi)",
        "https://www.kaggle.com/datasets/dohaalqurashi/social-engineering-detection-benchmark-with-llms",
        "MIT (Kaggle listing)",
        "Arabic",
        "malicious=False -> 0 (legit); malicious=True -> 1 (scam).",
        "Short author-written scenarios. Synthetic.",
    ),
    "qatar_scam_shield_eval": _msg(
        "Qatar Scam Shield eval messages",
        "https://github.com/rymameuri/Qatar-Scam-Shield-",
        "unknown (no licence file)",
        "Arabic (Gulf, some Arabizi)",
        "legit -> 0; scam -> 1.",
        "Tiny sanity set (15 rows); kept in the test split only.",
    ),
    "beawake_eval": _msg(
        "BeAwake eval messages",
        "https://github.com/Skemo754/BeAwake",
        "unknown (no licence file)",
        "Arabic",
        "safe -> 0 (legit); scam -> 1.",
        "Tiny sanity set (24 rows); kept in the test split only.",
    ),
    "scam_game_gcc_cards": _msg(
        "Scam game cards (Kuwait and GCC)",
        "https://github.com/SiteQ8/scam-game",
        "MIT (repo)",
        "Arabic (Kuwaiti and Gulf)",
        "legit cards -> 0; scam cards -> 1.",
        "Hand-written game cards, the best GCC-specific Arabic set found; kept in the test split only as a "
        "GCC benchmark.",
    ),
    "scambench_ar_culture": _msg(
        "ScamBench training, Arabic culture subset",
        "https://huggingface.co/datasets/shaw/scambench-training",
        "CC BY-SA 4.0 (HF card)",
        "Arabic",
        "legit inquiries -> 0; scam payload turns -> 1 (scam).",
        "Synthetic dialogue turns, not full messages.",
    ),
    "sanad_sa_bank_sms": _msg(
        "SANAD Saudi bank SMS parser fixtures",
        "https://github.com/mmkhamis/SANAD",
        "unknown (no licence file)",
        "Arabic and mixed",
        "All -> 0 (legit).",
        "Negatives only; amounts and dates look randomized (synthetic).",
    ),
    "gulf_ar_tweets_2018_2020": _msg(
        "Gulf Arabic tweets 2018 to 2020",
        "https://huggingface.co/datasets/AhmedSSabir/Gulf-Arabic-Tweets-2018-2020",
        "CC BY 4.0 (HF card)",
        "Arabic (Gulf dialect)",
        "Unlabelled general tweets used as 0 (ham).",
        "Not checked for spam, so some label noise. Pre-cleaned by the publisher (no punctuation or URLs, "
        "taa marbuta written as haa). Capped by the assembly step because it dwarfs every other Arabic "
        "source and is unlike SMS.",
    ),
    # URL and domain sources.
    "uae_official": _url(
        "UAE official government and public-service domains",
        "data/interim/meta/uae_official_catalog.json (compiled from knowledge, checked by DNS on 2026-11-10)",
        "n/a (own compilation of public domain names)",
        "All -> 0 (benign), kind domain, group = the domain.",
        "DNS shows a domain is live, not who owns it; non-gov .ae and .com entries have lower certainty.",
        "Includes 23 bank and 5 telecom domains as hard negatives.",
    ),
    "uae_official_paths": _url(
        "Synthetic service URLs on real UAE official domains",
        "generated by burhan_engine/training/lookalike_synth.py (seed burhan-lookalike-v1)",
        "n/a (synthetic)",
        "All -> 0 (benign), kind url.",
        "Made-up paths on real official hosts; words like pay, fines and refund appear on purpose.",
    ),
    "synthetic_lookalike": _url(
        "Synthetic look-alikes of UAE official domains",
        "generated by burhan_engine/training/lookalike_synth.py (seed burhan-lookalike-v1)",
        "n/a (synthetic)",
        "All -> 1 (phishing). group = the imitated official domain.",
        "Never resolved or visited; a look-alike may happen to be a real legitimate site (label noise).",
        "Collisions with known benign hosts in the public lists were removed when generated.",
    ),
    "tranco": _url(
        "Tranco top 1M, list id 947N2",
        "https://tranco-list.eu/list/947N2/1000000",
        "No licence stated; the list page asks for a citation of Le Pochat et al., NDSS 2019",
        "Top 300,000 registrable domains -> 0 (benign), plus every .ae host and every host with a UAE "
        "place name from ranks 300,001 to 1,000,000 (data/interim/urls/public_tranco_uae.jsonl, 736 rows), "
        "kind domain.",
        "Popular does not mean safe; 194 ranks above 100k are also listed as phishing and carry "
        "label_conflict (dropped here).",
    ),
    "openphish": _url(
        "OpenPhish community feed",
        "https://openphish.com/feed.txt",
        "OpenPhish terms: academic, independent, or personal research only; no commercial use; no "
        "redistribution",
        "All -> 1 (phishing).",
        "Live phishing URLs stored as strings only. 163 of 300 sit on popular platforms.",
    ),
    "phishtank": _url(
        "PhishTank online-valid",
        "http://data.phishtank.com/data/online-valid.csv",
        "unknown",
        "All -> 1 (phishing); verified and online at download.",
        "Most rows sit on popular platforms (google.com, qrco.de, web.app, bit.ly).",
    ),
    "phishing_database_links": _url(
        "Phishing.Database phishing-links (active and inactive)",
        "https://github.com/Phishing-Database/Phishing.Database",
        "MIT (GitHub repo licence)",
        "All -> 1 (phishing).",
        "Over 900k URLs, so it dominates the phishing pool unless sampled per source.",
        "271k rows sit on popular platforms such as workers.dev and pages.dev.",
    ),
    "phishing_database_domains": _url(
        "Phishing.Database phishing-domains (active)",
        "https://github.com/Phishing-Database/Phishing.Database",
        "MIT (GitHub repo licence)",
        "All -> 1 (phishing), almost all kind domain.",
        "Bare phishing hosts; they balance the Tranco bare domains.",
    ),
    "pirocheto_phishing_url": _url(
        "Hannousse and Yahiouche phishing URL dataset (pirocheto/phishing-url)",
        "https://huggingface.co/datasets/pirocheto/phishing-url",
        "CC-BY-4.0 (dataset card)",
        "legitimate -> 0; phishing -> 1.",
        "Every URL is also in ealvaradob_urls, so after dedupe it adds no rows.",
    ),
    "uci_phiusiil": _url(
        "PhiUSIIL Phishing URL Dataset (UCI 967)",
        "https://archive.ics.uci.edu/static/public/967/phiusiil+phishing+url+dataset.zip",
        "unknown (the UCI page usually shows CC BY 4.0, not confirmed)",
        "Source label 1 (legitimate) -> 0; source label 0 -> 1 (inverted on purpose).",
        "Every benign row is a bare home page; format-balanced sampling limits that bias.",
    ),
    "ealvaradob_urls": _url(
        "ealvaradob/phishing-dataset urls.json",
        "https://huggingface.co/datasets/ealvaradob/phishing-dataset",
        "Apache-2.0 (HF card); upstream Kaggle licence unknown",
        "0 -> benign; 1 -> phishing.",
        "Benign rows mostly have no scheme while many phishing rows do; format-balanced sampling handles it.",
        "Labels careers.tax.gov.ae phishing; phishing rows on official UAE domains are dropped here.",
    ),
    "malicious_phish": _url(
        "malicious_phish.csv (Kaggle sid321axn, ISCX-URL2016 derived)",
        "https://huggingface.co/datasets/surajshelke/malicious_url",
        "unknown",
        "benign -> 0; phishing -> 1; defacement and malware excluded.",
        "Known label swaps; 95,736 rows contradicted by curated sets were dropped by the sourcing step.",
    ),
    "mitake_phish_benign": _url(
        "Mitake PhishingURLsANDBenignURLs",
        "https://huggingface.co/datasets/Mitake/PhishingURLsANDBenignURLs",
        "CC-BY-SA-4.0 (dataset card)",
        "0 -> benign; 1 -> phishing.",
        "Provenance not documented; agrees with ealvaradob on 99.9 percent of shared URLs.",
    ),
    "phreshphish": _url(
        "PhreshPhish v1.0.1 (Dalton et al. 2025), URL columns only",
        "https://huggingface.co/datasets/phreshphish/phreshphish",
        "CC-BY-4.0, anti-phishing research use (card)",
        "benign -> 0; phish -> 1.",
        "The most recent benign full URLs (2024 to 2025). target_brand includes some UAE brands.",
    ),
}
