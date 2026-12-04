-- Burhan core schema, shaped by the demo store types in
-- apps/web/lib/demo/types.ts so the in-memory store and this database hold the same rows.
--
-- Differences from the section 12 reference, on purpose:
-- * Primary keys are text ids (case-0107, td-0107-hosting) instead of uuids, because the API
--   returns these ids and the contract must stay identical between both backends.
-- * entities.verified_at, official_channels.verified_at and official_channels.renewal_due_at are
--   text: the Registry keeps the exact value it was given (for example 2026-11-09T00:00:00+04:00).
-- * Extra columns the store needs: short names and aliases on entities, labels on channels,
--   title and initials on demo_users, contact_provided on signals, seed_report_count on cases,
--   target_ids and summary on takedown_requests, first_detected_at on lookalike_domains,
--   ai_generated on alerts, sealed_text on seals, findings_applied_at on investigations,
--   status on open_data_sources.
-- * Extra tables: investigation_events (the streamed events of a run), check_feedback,
--   demo_state, and app_changes (the realtime "something changed" ping, decision D-19).
-- * row_seq keeps insertion order, so the app reads rows back in the order it wrote them.
-- * Foreign keys are deferrable, so one transaction can write related rows in any order.
--
-- Row Level Security is on for every table. Data tables have no policies at all: only the
-- server, with the secret key (service_role), reads and writes them. app_changes alone can be
-- read by the browser (publishable key) so it can subscribe to realtime pings.

-- Enums

create type public.channel_type as enum (
  'domain', 'website_url', 'email_domain', 'sms_sender_id', 'phone_number',
  'social_account', 'mobile_app', 'payment_page'
);
create type public.channel_status as enum ('active', 'delegated', 'retired', 'pending');
create type public.indicator_type as enum (
  'domain', 'url', 'ip', 'phone', 'sms_sender', 'email', 'iban', 'payment_link',
  'social_handle', 'mobile_app', 'registrar', 'hosting_provider', 'nameserver', 'template_hash'
);
create type public.indicator_status as enum (
  'unknown', 'suspicious', 'confirmed_fake', 'official', 'benign', 'neutralized'
);
create type public.verdict as enum ('verified_official', 'suspicious', 'confirmed_fake', 'not_verified');
create type public.signal_source as enum (
  'citizen_report', 'contact_centre', 'threat_feed', 'engine_detection', 'lookalike_watch', 'seal_alert'
);
create type public.case_status as enum ('new', 'triage', 'verified', 'action', 'monitoring', 'closed');
create type public.severity as enum ('low', 'medium', 'high', 'critical');
create type public.takedown_status as enum (
  'draft', 'pending_approval', 'sent', 'received', 'in_progress', 'action_taken', 'cant_act',
  'need_info', 'escalated', 'resolved'
);
create type public.takedown_request_type as enum (
  'remove_site', 'suspend_domain', 'block_sender', 'block_number', 'freeze_account',
  'remove_account', 'delist_app'
);
create type public.partner_type as enum (
  'telecom', 'registry', 'registrar', 'hosting', 'platform', 'bank', 'payment', 'app_store', 'other'
);
create type public.lookalike_risk as enum ('unregistered', 'watch', 'warning', 'critical');
create type public.demo_role as enum ('analyst', 'legal', 'comms', 'partner', 'admin');
create type public.input_type as enum ('link', 'sms', 'email', 'phone', 'sender_id', 'social', 'app');
create type public.seal_result as enum (
  'valid_match', 'valid_code_only', 'text_mismatch', 'sender_mismatch', 'expired', 'revoked',
  'unknown', 'no_seal_gov_claim'
);
create type public.link_relation as enum (
  'hosted_on', 'registered_with', 'same_registrant', 'same_template', 'payment_goes_to',
  'sent_from', 'links_to', 'resolves_to', 'mentions', 'uses_nameserver'
);

-- Registry

create table public.entities (
  id text primary key,
  slug text not null unique,
  name_en text not null,
  name_ar text not null,
  short_name_en text not null,
  short_name_ar text not null,
  emirate text,
  entity_type text not null,
  website_url text,
  seal_adopted boolean not null default false,
  is_pilot boolean not null default false,
  source_url text,
  verified_at text,
  aliases text[] not null default '{}',
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.official_channels (
  id text primary key,
  entity_id text not null references public.entities (id) on delete cascade deferrable initially deferred,
  channel_type public.channel_type not null,
  value text not null,
  display_value text not null,
  label_en text,
  label_ar text,
  platform text,
  status public.channel_status not null default 'active',
  owner_name text,
  owner_role text,
  delegated_to text,
  source_url text,
  verified_at text,
  is_placeholder boolean not null default false,
  renewal_due_at text,
  notes text,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (channel_type, value)
);
create index official_channels_entity_id_idx on public.official_channels (entity_id);

create table public.seal_keys (
  kid text primary key,
  entity_id text not null references public.entities (id) on delete cascade deferrable initially deferred,
  public_jwk jsonb not null,
  status text not null default 'active' check (status in ('active', 'retired')),
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  retired_at timestamptz
);
create index seal_keys_entity_id_idx on public.seal_keys (entity_id);

-- Partners and demo personas

create table public.partners (
  id text primary key,
  name text not null,
  partner_type public.partner_type not null,
  is_simulated boolean not null default true,
  on_burhan boolean not null default false,
  abuse_contact text not null,
  request_format text not null check (request_format in ('portal', 'email', 'api', 'form')),
  sla_hours integer not null,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);

create table public.demo_users (
  id text primary key,
  display_name text not null,
  title text not null,
  initials text not null,
  role public.demo_role not null,
  partner_id text references public.partners (id) on delete cascade deferrable initially deferred,
  entity_id text references public.entities (id) on delete set null deferrable initially deferred,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);
create index demo_users_partner_id_idx on public.demo_users (partner_id);
create index demo_users_entity_id_idx on public.demo_users (entity_id);

-- Indicators and the network graph

create table public.indicators (
  id text primary key,
  type public.indicator_type not null,
  value text not null,
  display_value text not null,
  status public.indicator_status not null default 'unknown',
  risk_score numeric,
  first_seen_at timestamptz,
  first_live_at timestamptz,
  last_seen_at timestamptz,
  confirmed_at timestamptz,
  confirmed_by text,
  neutralized_at timestamptz,
  metadata jsonb not null default '{}',
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (type, value)
);

create table public.indicator_links (
  id text primary key,
  source_id text not null references public.indicators (id) on delete cascade deferrable initially deferred,
  target_id text not null references public.indicators (id) on delete cascade deferrable initially deferred,
  relation public.link_relation not null,
  evidence jsonb not null default '{}',
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  unique (source_id, target_id, relation)
);
create index indicator_links_target_id_idx on public.indicator_links (target_id);

-- Cases and signals

create table public.cases (
  id text primary key,
  ref text not null unique,
  title text not null,
  summary text,
  status public.case_status not null default 'new',
  severity public.severity not null,
  risk_score numeric,
  impersonated_entity_id text references public.entities (id) on delete set null deferrable initially deferred,
  owner_name text,
  first_seen_at timestamptz,
  first_live_at timestamptz,
  identified_at timestamptz,
  action_started_at timestamptz,
  neutralized_at timestamptz,
  closed_at timestamptz,
  sla_due_at timestamptz,
  seed_report_count integer not null default 0,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cases_impersonated_entity_id_idx on public.cases (impersonated_entity_id);
create index cases_status_idx on public.cases (status);

create table public.signals (
  id text primary key,
  source public.signal_source not null,
  channel_type public.channel_type,
  content_hash text,
  content_redacted text,
  language text check (language in ('en', 'ar')),
  sender_input text,
  verdict_at_submit public.verdict,
  risk_score numeric,
  anonymous boolean not null default true,
  consent boolean not null default false,
  contact_provided boolean not null default false,
  -- Reserved for P1 (encrypted at rest). The demo never stores contact details.
  contact_encrypted text,
  tracking_code text unique,
  case_id text references public.cases (id) on delete set null deferrable initially deferred,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);
create index signals_case_id_idx on public.signals (case_id);
create index signals_source_idx on public.signals (source);

create table public.signal_indicators (
  signal_id text not null references public.signals (id) on delete cascade deferrable initially deferred,
  indicator_id text not null references public.indicators (id) on delete cascade deferrable initially deferred,
  position integer not null,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  primary key (signal_id, indicator_id)
);
create index signal_indicators_indicator_id_idx on public.signal_indicators (indicator_id);

create table public.case_indicators (
  case_id text not null references public.cases (id) on delete cascade deferrable initially deferred,
  indicator_id text not null references public.indicators (id) on delete cascade deferrable initially deferred,
  role text not null check (role in ('primary', 'related')),
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  primary key (case_id, indicator_id)
);
create index case_indicators_indicator_id_idx on public.case_indicators (indicator_id);

create table public.case_events (
  id text primary key,
  case_id text not null references public.cases (id) on delete cascade deferrable initially deferred,
  actor_role text not null,
  actor_name text not null,
  event_type text not null check (
    event_type in ('status_change', 'comment', 'assignment', 'investigation', 'evidence', 'takedown', 'alert')
  ),
  from_status public.case_status,
  to_status public.case_status,
  note text,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);
create index case_events_case_id_idx on public.case_events (case_id);

-- Investigations

create table public.investigations (
  id text primary key,
  case_id text references public.cases (id) on delete set null deferrable initially deferred,
  target text not null,
  mode text not null check (mode in ('live', 'replay')),
  status text not null check (status in ('running', 'completed', 'failed')),
  report jsonb,
  -- Read-only copies of the report fields (section 12 lists them as columns).
  verdict_suggestion text generated always as (report ->> 'verdict_suggestion') stored,
  confidence numeric generated always as ((report ->> 'confidence')::numeric) stored,
  summary_en text generated always as (report ->> 'summary_en') stored,
  summary_ar text generated always as (report ->> 'summary_ar') stored,
  model text,
  replay_source text,
  findings_applied_at timestamptz,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
create index investigations_case_id_idx on public.investigations (case_id);

-- Every Server-Sent Event of a run, in order, so a reloaded page can redraw it.
create table public.investigation_events (
  investigation_id text not null references public.investigations (id) on delete cascade deferrable initially deferred,
  position integer not null,
  event_type text generated always as (event ->> 'event') stored,
  event jsonb not null,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  primary key (investigation_id, position)
);

-- Tool steps of a live run (section 10.9). Replays in the demo do not write here.
create table public.investigation_steps (
  id text primary key,
  investigation_id text not null references public.investigations (id) on delete cascade deferrable initially deferred,
  step_no integer not null,
  tool text not null,
  narration_en text,
  narration_ar text,
  input jsonb,
  output jsonb,
  status text,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  started_at timestamptz not null default now(),
  duration_ms integer
);
create index investigation_steps_investigation_id_idx on public.investigation_steps (investigation_id);

-- Evidence and takedowns

create table public.evidence_packs (
  id text primary key,
  case_id text not null references public.cases (id) on delete cascade deferrable initially deferred,
  version integer not null,
  content jsonb not null,
  sha256 text not null,
  created_by text not null,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);
create index evidence_packs_case_id_idx on public.evidence_packs (case_id);

create table public.custody_events (
  id text primary key,
  evidence_pack_id text not null references public.evidence_packs (id) on delete cascade deferrable initially deferred,
  action text not null check (action in ('created', 'viewed', 'exported', 'sent')),
  actor text not null,
  sha256 text not null,
  note text,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);
create index custody_events_evidence_pack_id_idx on public.custody_events (evidence_pack_id);

create table public.takedown_requests (
  id text primary key,
  case_id text not null references public.cases (id) on delete cascade deferrable initially deferred,
  partner_id text not null references public.partners (id) on delete cascade deferrable initially deferred,
  indicator_id text not null references public.indicators (id) on delete cascade deferrable initially deferred,
  -- Every indicator the request covers. indicator_id is the main one.
  target_ids text[] not null default '{}',
  request_type public.takedown_request_type not null,
  status public.takedown_status not null default 'draft',
  summary text not null,
  payload jsonb not null,
  evidence_pack_id text references public.evidence_packs (id) on delete set null deferrable initially deferred,
  approved_by text,
  sent_at timestamptz,
  acknowledged_at timestamptz,
  actioned_at timestamptz,
  verified_offline_at timestamptz,
  reason text,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index takedown_requests_case_id_idx on public.takedown_requests (case_id);
create index takedown_requests_partner_id_idx on public.takedown_requests (partner_id);
create index takedown_requests_indicator_id_idx on public.takedown_requests (indicator_id);
create index takedown_requests_evidence_pack_id_idx on public.takedown_requests (evidence_pack_id);

create table public.takedown_events (
  id text primary key,
  request_id text not null references public.takedown_requests (id) on delete cascade deferrable initially deferred,
  actor_role text not null,
  actor_name text not null,
  event text not null,
  note text,
  attachment_path text,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);
create index takedown_events_request_id_idx on public.takedown_events (request_id);

-- Look-alike Watch

create table public.lookalike_domains (
  id text primary key,
  entity_id text not null references public.entities (id) on delete cascade deferrable initially deferred,
  official_domain text not null,
  candidate text not null unique,
  fuzzer text not null,
  similarity numeric not null,
  registered boolean not null default false,
  registered_at timestamptz,
  registrar text,
  has_dns boolean not null default false,
  has_mx boolean not null default false,
  has_website boolean not null default false,
  has_cert boolean not null default false,
  cert_first_seen_at timestamptz,
  page_title text,
  risk public.lookalike_risk not null,
  defensive_flag boolean not null default false,
  status_history jsonb not null default '[]',
  first_detected_at timestamptz not null default now(),
  last_checked_at timestamptz,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity
);
create index lookalike_domains_entity_id_idx on public.lookalike_domains (entity_id);

-- Public warnings

create table public.alerts (
  id text primary key,
  case_id text references public.cases (id) on delete set null deferrable initially deferred,
  title_en text not null,
  title_ar text not null,
  body_en text not null,
  body_ar text not null,
  emirate text,
  service text,
  status text not null check (status in ('draft', 'approved', 'published', 'retired')),
  ai_generated boolean not null default false,
  approved_by text,
  published_at timestamptz,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);
create index alerts_case_id_idx on public.alerts (case_id);

-- Burhan Seal

create table public.seals (
  id text primary key,
  -- Stored without the hyphen, upper case.
  code text not null unique,
  entity_id text not null references public.entities (id) on delete cascade deferrable initially deferred,
  channel text not null check (channel in ('sms', 'email')),
  sender_id text not null,
  display_text text,
  sealed_text text,
  message_hash text not null,
  recipient_hash text,
  issued_by text not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null check (status in ('active', 'revoked')),
  verify_count integer not null default 0,
  last_verified_at timestamptz,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity
);
create index seals_entity_id_idx on public.seals (entity_id);

create table public.seal_verifications (
  id text primary key,
  seal_id text references public.seals (id) on delete set null deferrable initially deferred,
  code_input text not null,
  result public.seal_result not null,
  -- Hash of the canonical text the user supplied. The text itself is never kept.
  text_hash text,
  sender_input text,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);
create index seal_verifications_seal_id_idx on public.seal_verifications (seal_id);

-- Anonymous statistics and feedback

create table public.checks (
  id text primary key,
  input_type public.input_type not null,
  verdict public.verdict not null,
  risk_score numeric not null,
  indicator_hashes text[] not null default '{}',
  language text not null check (language in ('en', 'ar')),
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);

create table public.check_feedback (
  id text primary key,
  -- Not a foreign key: a check that was not recorded can still get feedback.
  check_id text not null,
  verdict public.verdict not null,
  choice text not null check (choice in ('genuine', 'scam', 'other')),
  note text,
  text text,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);

-- Data sources, baselines, audit

create table public.open_data_sources (
  id text primary key,
  name text not null,
  portal text not null,
  url text not null,
  publisher text not null,
  coverage text,
  last_updated text,
  retrieved_at text,
  used_for text not null,
  license_note text,
  status text not null check (status in ('planned', 'retrieved')),
  is_demo boolean not null default false,
  row_seq bigint generated always as identity
);

create table public.kpi_baselines (
  metric text primary key check (metric in ('time_to_identify', 'exposure_period')),
  value_hours numeric not null,
  label text not null,
  source_note text not null,
  is_demo boolean not null default false,
  row_seq bigint generated always as identity
);

create table public.audit_log (
  id text primary key,
  actor text not null,
  action text not null,
  object_type text not null,
  object_id text not null,
  details jsonb not null default '{}',
  is_demo boolean not null default false,
  row_seq bigint generated always as identity,
  created_at timestamptz not null default now()
);

-- Demo bookkeeping

-- One row: when the demo data was seeded, and a revision that goes up on every write
-- (the server uses it to know whether its cached copy is current).
create table public.demo_state (
  id smallint primary key default 1 check (id = 1),
  seeded_at timestamptz not null default now(),
  revision bigint not null default 0
);
insert into public.demo_state (id) values (1);

-- One row, the realtime ping (decision D-19): ids and counters only, never content.
-- The browser subscribes to changes on this row and then refetches through the scoped API.
create table public.app_changes (
  id smallint primary key default 1 check (id = 1),
  version bigint not null default 0,
  changed_at timestamptz not null default now(),
  scope text not null default 'init'
);
insert into public.app_changes (id) values (1);

-- Each server request takes a block of ids from here, so ids it creates never clash with
-- another request's.
create sequence public.burhan_id_block start with 1;

-- Row Level Security

alter table public.entities enable row level security;
alter table public.official_channels enable row level security;
alter table public.seal_keys enable row level security;
alter table public.partners enable row level security;
alter table public.demo_users enable row level security;
alter table public.indicators enable row level security;
alter table public.indicator_links enable row level security;
alter table public.cases enable row level security;
alter table public.signals enable row level security;
alter table public.signal_indicators enable row level security;
alter table public.case_indicators enable row level security;
alter table public.case_events enable row level security;
alter table public.investigations enable row level security;
alter table public.investigation_events enable row level security;
alter table public.investigation_steps enable row level security;
alter table public.evidence_packs enable row level security;
alter table public.custody_events enable row level security;
alter table public.takedown_requests enable row level security;
alter table public.takedown_events enable row level security;
alter table public.lookalike_domains enable row level security;
alter table public.alerts enable row level security;
alter table public.seals enable row level security;
alter table public.seal_verifications enable row level security;
alter table public.checks enable row level security;
alter table public.check_feedback enable row level security;
alter table public.open_data_sources enable row level security;
alter table public.kpi_baselines enable row level security;
alter table public.audit_log enable row level security;
alter table public.demo_state enable row level security;
alter table public.app_changes enable row level security;

-- Defence in depth: the browser roles get no table privileges on data tables at all.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- app_changes: readable by the browser, written only by the server.
grant select on public.app_changes to anon, authenticated;
create policy "app_changes is readable by everyone"
  on public.app_changes for select
  to anon, authenticated
  using (true);
