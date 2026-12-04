-- Server-side functions for the Burhan web server's database backend
-- (apps/web/lib/supabase/repository.ts). Only service_role (the secret key) may call them.
--
-- burhan_snapshot  reads every table in one statement, so the server sees one consistent state.
-- burhan_apply     writes the rows and columns a request changed, in one transaction, and bumps the counters.
-- burhan_reset     deletes only is_demo rows and loads the seed, in one transaction.
-- burhan_changes   the cheap counter behind GET /api/changes.

-- The tables the functions may touch. Anything else is refused.
create function public.burhan__check_table(p_table text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_table is null or not (p_table = any (array[
    'entities', 'official_channels', 'partners', 'demo_users', 'indicators', 'indicator_links',
    'cases', 'signals', 'signal_indicators', 'case_indicators', 'case_events', 'investigations',
    'investigation_events', 'evidence_packs', 'custody_events', 'takedown_requests',
    'takedown_events', 'lookalike_domains', 'alerts', 'seals', 'seal_verifications', 'checks',
    'check_feedback', 'open_data_sources', 'kpi_baselines', 'audit_log'
  ])) then
    raise exception 'burhan: table % is not writable', p_table using errcode = '42501';
  end if;
end;
$$;

-- Inserts or updates rows given as a JSON array of objects. Only the keys of the first object
-- are written (every row of one call has the same keys); identity and generated columns never are.
create function public.burhan__upsert(p_table text, p_rows jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_rel regclass;
  v_cols text[];
  v_pk text[];
  v_update text;
  v_count integer;
begin
  perform public.burhan__check_table(p_table);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return 0;
  end if;
  v_rel := format('public.%I', p_table)::regclass;

  select array_agg(a.attname::text order by a.attnum) into v_cols
  from pg_catalog.pg_attribute a
  where a.attrelid = v_rel
    and a.attnum > 0
    and not a.attisdropped
    and a.attidentity = ''
    and a.attgenerated = ''
    and a.attname::text in (select jsonb_object_keys(p_rows -> 0));

  select array_agg(a.attname::text order by a.attnum) into v_pk
  from pg_catalog.pg_index i
  join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
  where i.indrelid = v_rel and i.indisprimary;

  if v_cols is null or not (v_pk <@ v_cols) then
    raise exception 'burhan: rows for % must include the primary key', p_table using errcode = '22023';
  end if;

  select string_agg(format('%1$I = excluded.%1$I', c), ', ') into v_update
  from unnest(v_cols) as c
  where c <> all (v_pk);

  execute format(
    'insert into public.%1$I (%2$s) select %2$s from jsonb_populate_recordset(null::public.%1$I, $1) on conflict (%3$s) %4$s',
    p_table,
    (select string_agg(quote_ident(c), ', ') from unnest(v_cols) as c),
    (select string_agg(quote_ident(c), ', ') from unnest(v_pk) as c),
    case when v_update is null then 'do nothing' else 'do update set ' || v_update end
  ) using p_rows;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Updates existing rows: each object holds the primary key and the columns to change.
-- Columns that are not in the objects are left alone.
create function public.burhan__update(p_table text, p_rows jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_rel regclass;
  v_pk text[];
  v_set text;
  v_match text;
  v_count integer;
begin
  perform public.burhan__check_table(p_table);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    return 0;
  end if;
  v_rel := format('public.%I', p_table)::regclass;

  select array_agg(a.attname::text order by a.attnum) into v_pk
  from pg_catalog.pg_index i
  join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
  where i.indrelid = v_rel and i.indisprimary;

  select string_agg(format('%1$I = k.%1$I', a.attname), ', ' order by a.attnum) into v_set
  from pg_catalog.pg_attribute a
  where a.attrelid = v_rel
    and a.attnum > 0
    and not a.attisdropped
    and a.attidentity = ''
    and a.attgenerated = ''
    and a.attname::text <> all (v_pk)
    and a.attname::text in (select jsonb_object_keys(p_rows -> 0));
  if v_set is null then
    return 0;
  end if;

  select string_agg(format('t.%1$I = k.%1$I', c), ' and ') into v_match from unnest(v_pk) as c;
  execute format(
    'update public.%1$I t set %2$s from jsonb_populate_recordset(null::public.%1$I, $1) k where %3$s',
    p_table, v_set, v_match
  ) using p_rows;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Deletes the rows whose primary keys are given as a JSON array of objects.
create function public.burhan__delete_keys(p_table text, p_keys jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_rel regclass;
  v_match text;
  v_count integer;
begin
  perform public.burhan__check_table(p_table);
  if p_keys is null or jsonb_typeof(p_keys) <> 'array' or jsonb_array_length(p_keys) = 0 then
    return 0;
  end if;
  v_rel := format('public.%I', p_table)::regclass;
  select string_agg(format('t.%1$I = k.%1$I', a.attname), ' and ') into v_match
  from pg_catalog.pg_index i
  join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
  where i.indrelid = v_rel and i.indisprimary;
  execute format(
    'delete from public.%1$I t using jsonb_populate_recordset(null::public.%1$I, $1) k where %2$s',
    p_table, v_match
  ) using p_keys;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Deletes every row whose column equals one of the given values (used to replace child rows).
create function public.burhan__delete_where(p_table text, p_column text, p_values jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform public.burhan__check_table(p_table);
  if p_values is null or jsonb_typeof(p_values) <> 'array' or jsonb_array_length(p_values) = 0 then
    return 0;
  end if;
  if not exists (
    select 1 from pg_catalog.pg_attribute a
    where a.attrelid = format('public.%I', p_table)::regclass
      and a.attname = p_column and a.attnum > 0 and not a.attisdropped
  ) then
    raise exception 'burhan: column %.% does not exist', p_table, p_column using errcode = '42703';
  end if;
  execute format(
    'delete from public.%1$I where %2$I::text in (select jsonb_array_elements_text($1))',
    p_table, p_column
  ) using p_values;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Every demo table as JSON arrays, in the order the rows were written.
-- One statement, so every table comes from the same snapshot.
create function public.burhan__tables()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'entities', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.entities t),
    'official_channels', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.official_channels t),
    'partners', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.partners t),
    'demo_users', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.demo_users t),
    'indicators', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.indicators t),
    'indicator_links', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.indicator_links t),
    'cases', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.cases t),
    'signals', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.signals t),
    'signal_indicators', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.signal_id, t.position), '[]'::jsonb) from public.signal_indicators t),
    'case_indicators', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.case_indicators t),
    'case_events', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.case_events t),
    'investigations', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.investigations t),
    'investigation_events', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.investigation_id, t.position), '[]'::jsonb) from public.investigation_events t),
    'evidence_packs', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.evidence_packs t),
    'custody_events', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.custody_events t),
    'takedown_requests', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.takedown_requests t),
    'takedown_events', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.takedown_events t),
    'lookalike_domains', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.lookalike_domains t),
    'alerts', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.alerts t),
    'seals', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.seals t),
    'seal_verifications', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.seal_verifications t),
    'checks', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.checks t),
    'check_feedback', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.check_feedback t),
    'open_data_sources', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.open_data_sources t),
    'kpi_baselines', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.kpi_baselines t),
    'audit_log', (select coalesce(jsonb_agg(to_jsonb(t) - 'row_seq' order by t.row_seq), '[]'::jsonb) from public.audit_log t),
    '_state', (
      select jsonb_build_object('revision', s.revision, 'seeded_at', s.seeded_at, 'version', c.version)
      from public.demo_state s cross join public.app_changes c
      where s.id = 1 and c.id = 1
    )
  );
$$;

-- p_known_revision: the revision of the copy the server already holds. When it is still current,
-- the tables are left out and the server reuses its copy.
create function public.burhan_snapshot(p_known_revision bigint default null)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_block bigint := nextval('public.burhan_id_block');
  v_revision bigint;
  v_result jsonb;
begin
  select revision into v_revision from public.demo_state where id = 1;
  if p_known_revision is not null and p_known_revision = v_revision then
    select jsonb_build_object(
      'revision', s.revision, 'seeded_at', s.seeded_at, 'version', c.version,
      'id_block', v_block, 'tables', null
    ) into v_result
    from public.demo_state s cross join public.app_changes c
    where s.id = 1 and c.id = 1;
    return v_result;
  end if;
  v_result := public.burhan__tables();
  return jsonb_build_object(
    'revision', v_result -> '_state' -> 'revision',
    'seeded_at', v_result -> '_state' -> 'seeded_at',
    'version', v_result -> '_state' -> 'version',
    'id_block', v_block,
    'tables', v_result - '_state'
  );
end;
$$;

-- p_ops: a JSON array of
--   {"op": "upsert", "table": "...", "rows": [...]}        insert whole rows (update on conflict)
--   {"op": "update", "table": "...", "rows": [...]}        change only the given columns
--   {"op": "delete_keys", "table": "...", "keys": [...]}
--   {"op": "delete_where", "table": "...", "column": "...", "values": [...]}
-- applied in order, in one transaction. p_bump: true when the change should make screens refetch.
create function public.burhan_apply(p_ops jsonb, p_bump boolean default true, p_scope text default 'data')
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_op jsonb;
  v_revision bigint;
  v_version bigint;
begin
  for v_op in select value from jsonb_array_elements(coalesce(p_ops, '[]'::jsonb)) loop
    case v_op ->> 'op'
      when 'upsert' then perform public.burhan__upsert(v_op ->> 'table', v_op -> 'rows');
      when 'update' then perform public.burhan__update(v_op ->> 'table', v_op -> 'rows');
      when 'delete_keys' then perform public.burhan__delete_keys(v_op ->> 'table', v_op -> 'keys');
      when 'delete_where' then
        perform public.burhan__delete_where(v_op ->> 'table', v_op ->> 'column', v_op -> 'values');
      else raise exception 'burhan: unknown operation %', v_op ->> 'op' using errcode = '22023';
    end case;
  end loop;

  update public.demo_state set revision = revision + 1 where id = 1 returning revision into v_revision;
  if p_bump then
    update public.app_changes
      set version = version + 1, changed_at = now(), scope = left(coalesce(p_scope, 'data'), 40)
      where id = 1
      returning version into v_version;
  else
    select version into v_version from public.app_changes where id = 1;
  end if;
  return jsonb_build_object('revision', v_revision, 'version', v_version);
end;
$$;

-- Deletes only is_demo rows, then loads p_tables (the same JSON shape burhan__tables returns).
create function public.burhan_reset(p_tables jsonb, p_seeded_at timestamptz)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_table text;
  v_order text[] := array[
    'entities', 'official_channels', 'partners', 'demo_users', 'indicators', 'indicator_links',
    'cases', 'signals', 'signal_indicators', 'case_indicators', 'case_events', 'investigations',
    'investigation_events', 'evidence_packs', 'custody_events', 'takedown_requests',
    'takedown_events', 'lookalike_domains', 'alerts', 'seals', 'seal_verifications', 'checks',
    'check_feedback', 'open_data_sources', 'kpi_baselines', 'audit_log'
  ];
  v_revision bigint;
  v_version bigint;
begin
  -- Children first, so a cascade never reaches a row that is not demo data.
  for i in reverse array_upper(v_order, 1)..1 loop
    execute format('delete from public.%I where is_demo', v_order[i]);
  end loop;
  foreach v_table in array v_order loop
    perform public.burhan__upsert(v_table, p_tables -> v_table);
  end loop;
  update public.demo_state
    set seeded_at = p_seeded_at, revision = revision + 1
    where id = 1
    returning revision into v_revision;
  update public.app_changes
    set version = version + 1, changed_at = now(), scope = 'reset'
    where id = 1
    returning version into v_version;
  return jsonb_build_object('revision', v_revision, 'version', v_version, 'seeded_at', p_seeded_at);
end;
$$;

create function public.burhan_changes()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('version', c.version, 'seeded_at', s.seeded_at, 'revision', s.revision)
  from public.app_changes c cross join public.demo_state s
  where c.id = 1 and s.id = 1;
$$;

-- Only the server (service_role) may call these.
revoke all on function public.burhan__check_table(text) from public, anon, authenticated;
revoke all on function public.burhan__upsert(text, jsonb) from public, anon, authenticated;
revoke all on function public.burhan__update(text, jsonb) from public, anon, authenticated;
revoke all on function public.burhan__delete_keys(text, jsonb) from public, anon, authenticated;
revoke all on function public.burhan__delete_where(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.burhan__tables() from public, anon, authenticated;
revoke all on function public.burhan_snapshot(bigint) from public, anon, authenticated;
revoke all on function public.burhan_apply(jsonb, boolean, text) from public, anon, authenticated;
revoke all on function public.burhan_reset(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.burhan_changes() from public, anon, authenticated;

grant execute on function public.burhan__check_table(text) to service_role;
grant execute on function public.burhan__upsert(text, jsonb) to service_role;
grant execute on function public.burhan__update(text, jsonb) to service_role;
grant execute on function public.burhan__delete_keys(text, jsonb) to service_role;
grant execute on function public.burhan__delete_where(text, text, jsonb) to service_role;
grant execute on function public.burhan__tables() to service_role;
grant execute on function public.burhan_snapshot(bigint) to service_role;
grant execute on function public.burhan_apply(jsonb, boolean, text) to service_role;
grant execute on function public.burhan_reset(jsonb, timestamptz) to service_role;
grant execute on function public.burhan_changes() to service_role;
grant usage, select on sequence public.burhan_id_block to service_role;

-- Realtime: the browser listens to app_changes only (decision D-19).
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.app_changes;
  end if;
end;
$$;
