"""Request and response models for the engine API.

These mirror the zod schemas in apps/web/lib/contracts/engine.ts field for field.
Any change here must update that file and the contract tests.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

MAX_TEXT_LENGTH = 5000
MAX_URL_LENGTH = 2048

Verdict = Literal["verified_official", "suspicious", "confirmed_fake", "not_verified"]
Severity = Literal["low", "medium", "high", "critical"]
Confidence = Literal["low", "medium", "high"]
Language = Literal["en", "ar"]
LookalikeRisk = Literal["unregistered", "watch", "warning", "critical"]
PartnerType = Literal[
    "telecom", "registry", "registrar", "hosting", "platform", "bank", "payment", "app_store", "other"
]
IndicatorType = Literal[
    "domain",
    "url",
    "ip",
    "phone",
    "sms_sender",
    "email",
    "iban",
    "payment_link",
    "social_handle",
    "mobile_app",
    "registrar",
    "hosting_provider",
    "nameserver",
    "template_hash",
]
RedFlagCategory = Literal[
    "urgency",
    "threat_penalty",
    "reward_lure",
    "payment_request",
    "credential_request",
    "suspicious_link",
    "lookalike_domain",
    "sender_mismatch",
    "unofficial_channel",
    "shortened_link",
    "hidden_characters",
    "seal_missing",
    "seal_mismatch",
]
Technique = Literal[
    "typo", "homoglyph", "tld_swap", "combosquat", "subdomain_abuse", "transliteration", "hyphenation"
]
Relation = Literal[
    "hosted_on",
    "registered_with",
    "same_registrant",
    "same_template",
    "payment_goes_to",
    "sent_from",
    "links_to",
    "resolves_to",
    "mentions",
    "uses_nameserver",
]

Probability = Annotated[float, Field(ge=0, le=1)]
Offset = Annotated[int, Field(ge=0)]


class Contract(BaseModel):
    """Base model: unknown fields are an error, so drift between the two sides is caught."""

    model_config = ConfigDict(extra="forbid")


class Bilingual(Contract):
    en: str
    ar: str


# Shared pieces


class RedFlag(Contract):
    category: RedFlagCategory
    matched_text: str
    start: Offset
    end: Offset
    severity: Severity
    reason_code: str


class ExtractedIndicator(Contract):
    type: IndicatorType
    value: str
    display_value: str


class NearestOfficial(Contract):
    official_domain: str
    entity_slug: str
    distance: Offset
    skeleton_distance: Offset
    similarity: Probability
    technique: Technique


class OfficialDomain(Contract):
    domain: str
    entity_slug: str


class OfficialSender(Contract):
    sender_id: str
    entity_slug: str


class RegistryContext(Contract):
    official_domains: list[OfficialDomain]
    official_senders: list[OfficialSender]
    seal_adopted_entities: list[str]


# GET /health


class HealthModels(Contract):
    url: str | None
    message: str | None


class HealthResponse(Contract):
    status: Literal["ok"]
    version: str
    models: HealthModels
    demo_mode: bool
    replay_mode: Literal["auto", "always", "never"]
    live_lookups: bool


# POST /v1/analyze/message


class AnalyzeMessageRequest(Contract):
    text: str = Field(min_length=1, max_length=MAX_TEXT_LENGTH)
    claimed_sender: str | None = Field(default=None, max_length=100)
    registry: RegistryContext | None = None


class AnalyzeMessageResponse(Contract):
    language: Language
    score: Probability
    model_version: str
    red_flags: list[RedFlag]
    indicators: list[ExtractedIndicator]
    nearest_official: NearestOfficial | None
    seal_code: str | None


# POST /v1/analyze/url


class AnalyzeUrlRequest(Contract):
    url: str = Field(min_length=1, max_length=MAX_URL_LENGTH)
    registry: RegistryContext | None = None


class AnalyzeUrlResponse(Contract):
    registrable_domain: str
    score: Probability
    model_version: str
    features: dict[str, bool | int | float | str]
    red_flags: list[RedFlag]
    indicators: list[ExtractedIndicator]
    nearest_official: NearestOfficial | None


# POST /v1/score


class ScoreFlag(Contract):
    category: RedFlagCategory
    severity: Severity


class ScoreRequest(Contract):
    s_url: Probability = 0.0
    s_msg: Probability = 0.0
    red_flags: list[ScoreFlag]
    lookalike: Literal["close_match", "combosquat", "none"] = "none"


class ScoreComponents(Contract):
    s_url: float
    s_msg: float
    s_flags: float
    s_lookalike: float


class ScoreResponse(Contract):
    risk: Probability
    band: Literal["suspicious_high", "suspicious", "not_verified"]
    # The model never produces confirmed_fake on its own.
    verdict: Literal["suspicious", "not_verified"]
    confidence: Confidence
    components: ScoreComponents


# POST /v1/explain


class ExplainFact(Contract):
    code: str
    params: dict[str, str] = Field(default_factory=dict)


class ExplainRequest(Contract):
    verdict: Verdict
    facts: list[ExplainFact]
    entity_name: Bilingual | None = None


class ExplainReason(Contract):
    code: str
    en: str
    ar: str


class ExplainResponse(Contract):
    summary: Bilingual
    reasons: list[ExplainReason] = Field(max_length=5)
    source: Literal["llm", "cache", "template"]


# POST /v1/cluster


class ClusterIndicator(Contract):
    type: IndicatorType
    value: str


class ClusterSignal(Contract):
    id: str
    indicators: list[ClusterIndicator]
    text: str | None = None
    created_at: str
    case_id: str | None = None


class ClusterRequest(Contract):
    signals: list[ClusterSignal]


class Cluster(Contract):
    signal_ids: list[str]
    case_id: str | None
    link_reasons: list[str]


class ClusterResponse(Contract):
    clusters: list[Cluster]


# POST /v1/lookalikes/generate


class LookalikesGenerateRequest(Contract):
    domain: str = Field(min_length=1, max_length=253)
    limit: int = Field(default=500, gt=0, le=2000)


class LookalikeCandidate(Contract):
    candidate: str
    fuzzer: str
    similarity: Probability


class LookalikesGenerateResponse(Contract):
    official_domain: str
    candidates: list[LookalikeCandidate]


# POST /v1/lookalikes/check


class LookalikesCheckRequest(Contract):
    candidates: list[str] = Field(min_length=1, max_length=200)


class LookalikeCheckResult(Contract):
    candidate: str
    registered: bool
    registered_at: str | None
    registrar: str | None
    has_dns: bool
    has_mx: bool
    has_website: bool
    has_cert: bool
    cert_first_seen_at: str | None
    page_title: str | None
    risk: LookalikeRisk
    simulated: bool


class LookalikesCheckResponse(Contract):
    results: list[LookalikeCheckResult]


# POST /v1/investigate (Server-Sent Events)


class InvestigateRequest(Contract):
    target: str = Field(min_length=1, max_length=MAX_URL_LENGTH)
    case_id: str | None = None
    mode: Literal["auto", "live", "replay"] = "auto"


class GraphNode(Contract):
    id: str
    type: IndicatorType | Literal["report_group", "campaign"]
    label: str
    status: str | None = None
    report_count: int = Field(default=0, ge=0)
    first_seen_at: str | None = None


class GraphEdge(Contract):
    id: str
    source: str
    target: str
    relation: Relation


class KeyFinding(Contract):
    text_en: str
    text_ar: str
    evidence_refs: list[str]


class ReportIndicator(Contract):
    type: IndicatorType
    value: str
    relation: str


class RecommendedAction(Contract):
    action: str
    partner_type: PartnerType
    priority: Literal["low", "medium", "high"]


class InvestigationReport(Contract):
    verdict_suggestion: Literal["likely_impersonation", "suspicious", "benign", "inconclusive"]
    confidence: Probability
    summary_en: str
    summary_ar: str
    key_findings: list[KeyFinding]
    indicators: list[ReportIndicator]
    recommended_actions: list[RecommendedAction]


class StepStartedEvent(Contract):
    event: Literal["step_started"]
    step_no: int = Field(gt=0)
    tool: str
    narration_en: str
    narration_ar: str


class StepCompletedEvent(Contract):
    event: Literal["step_completed"]
    step_no: int = Field(gt=0)
    summary_en: str
    data_ref: str
    duration_ms: int = Field(ge=0)


class FindingEvent(Contract):
    event: Literal["finding"]
    text_en: str
    text_ar: str
    severity: Severity


class GraphUpdateEvent(Contract):
    event: Literal["graph_update"]
    nodes: list[GraphNode]
    edges: list[GraphEdge]


class ReportEvent(Contract):
    event: Literal["report"]
    report: InvestigationReport


class ErrorEvent(Contract):
    event: Literal["error"]
    code: str
    message: str
    recoverable: bool


class DoneEvent(Contract):
    event: Literal["done"]
    investigation_id: str
    mode: Literal["live", "replay"]


InvestigationEvent = Annotated[
    StepStartedEvent
    | StepCompletedEvent
    | FindingEvent
    | GraphUpdateEvent
    | ReportEvent
    | ErrorEvent
    | DoneEvent,
    Field(discriminator="event"),
]
