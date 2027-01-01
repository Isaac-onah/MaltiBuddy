-- =============================================================================
-- Luzzu (Il-Malti MQF 1) — Hardened Supabase Schema, Admin Role, Audit Logs & Archive
-- =============================================================================
-- Safe to run multiple times (idempotent) in the Supabase SQL Editor.
--
-- After running this script, isaaconah6@gmail.com is promoted to Admin automatically.
-- To promote another account later, run:
--   update public.learners set role = 'admin' where lower(email) = 'other@example.com';
--
-- Recommended Supabase Dashboard settings (Authentication):
--   1. Enable MFA on your Supabase Dashboard org account.
--   2. Enable Email Confirmations, Leaked Password Protection, and Security Notification Emails.
--   3. Tighten Auth Rate Limits and optionally configure Cloudflare Turnstile CAPTCHA.
--   4. Run Supabase Security Advisor to confirm RLS is active on every exposed table.
-- =============================================================================

create schema if not exists archive;

revoke all on schema archive from public;
revoke all on schema archive from anon;
revoke all on schema archive from authenticated;

-- 1. LEARNERS TABLE (with hardened role + status columns)
create table if not exists public.learners (
  id uuid primary key references auth.users (id) on delete cascade,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 80),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 80),
  email text not null check (position('@' in email) > 1),
  role text not null default 'learner' check (role in ('learner', 'admin')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  gdpr_accepted boolean not null,
  gdpr_accepted_at timestamptz not null,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  constraint learners_gdpr_accepted check (gdpr_accepted = true),
  constraint learners_email_unique unique (email)
);

-- Upgrade existing installations cleanly
alter table public.learners add column if not exists role text not null default 'learner';
alter table public.learners add column if not exists status text not null default 'active';
alter table public.learners add column if not exists last_seen_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'learners_role_check') then
    alter table public.learners add constraint learners_role_check check (role in ('learner', 'admin'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'learners_status_check') then
    alter table public.learners add constraint learners_status_check check (status in ('active', 'suspended'));
  end if;
end $$;

-- 2. SCORES TABLE
create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references public.learners (id) on delete cascade,
  lesson_id integer not null,
  lesson_title text not null,
  section text not null,
  percent integer not null check (percent between 0 and 100),
  stars integer not null check (stars between 0 and 3),
  completed_at timestamptz not null default now()
);

create index if not exists scores_learner_completed_idx
  on public.scores (learner_id, completed_at);

-- 3. ARCHIVE TABLES (locked inside private `archive` schema)
create table if not exists archive.learners (
  archive_id uuid primary key default gen_random_uuid(),
  id uuid not null,
  first_name text not null,
  last_name text not null,
  email text not null,
  role text not null default 'learner',
  status text not null default 'active',
  gdpr_accepted boolean not null,
  gdpr_accepted_at timestamptz not null,
  created_at timestamptz not null,
  deleted_reason text not null default 'user_requested',
  archived_by text not null default 'self',
  scores_count integer not null default 0,
  avg_percent integer,
  archived_at timestamptz not null default now()
);

alter table archive.learners add column if not exists role text not null default 'learner';
alter table archive.learners add column if not exists status text not null default 'active';
alter table archive.learners add column if not exists deleted_reason text not null default 'user_requested';
alter table archive.learners add column if not exists archived_by text not null default 'self';
alter table archive.learners add column if not exists scores_count integer not null default 0;
alter table archive.learners add column if not exists avg_percent integer;

create table if not exists archive.scores (
  archive_id uuid primary key default gen_random_uuid(),
  archive_batch_id uuid,
  id uuid not null,
  learner_id uuid not null,
  lesson_id integer not null,
  lesson_title text not null,
  section text not null,
  percent integer not null,
  stars integer not null,
  completed_at timestamptz not null,
  archived_at timestamptz not null default now()
);

alter table archive.scores add column if not exists archive_batch_id uuid;

revoke all on archive.learners from public, anon, authenticated;
revoke all on archive.scores from public, anon, authenticated;

-- 4. AUDIT & SECURITY LOGS TABLE (append-only via triggers & RPCs; admin-read only)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid,
  actor_email text,
  target_id uuid,
  target_email text,
  event_type text not null,
  severity text not null default 'info' check (severity in ('info', 'warn', 'critical')),
  details jsonb not null default '{}'::jsonb
);

create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);
create index if not exists audit_logs_event_idx on public.audit_logs (event_type, created_at desc);
create index if not exists audit_logs_severity_idx on public.audit_logs (severity, created_at desc);

-- 5. ADMIN CHECK HELPER (server-side verified, never trusts client JWT claims alone)
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.learners
    where id = auth.uid()
      and role = 'admin'
      and status = 'active'
      and gdpr_accepted = true
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create or replace function public.user_has_mfa(p_uid uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, auth
as $$
declare
  ok boolean := false;
begin
  select exists (
    select 1 from auth.mfa_factors mf
    where mf.user_id = p_uid and mf.status = 'verified'
  ) into ok;
  return coalesce(ok, false);
exception when others then
  return false;
end;
$$;

revoke all on function public.user_has_mfa(uuid) from public, anon, authenticated;

-- 6. ROW LEVEL SECURITY POLICIES
alter table public.learners enable row level security;
alter table public.scores enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists "read own learner" on public.learners;
create policy "read own learner"
  on public.learners for select
  to authenticated
  using (id = auth.uid() and gdpr_accepted = true);

drop policy if exists "create own learner" on public.learners;
create policy "create own learner"
  on public.learners for insert
  to authenticated
  with check (
    id = auth.uid()
    and gdpr_accepted = true
    and role = 'learner'
    and status = 'active'
  );

drop policy if exists "read own scores" on public.scores;
create policy "read own scores"
  on public.scores for select
  to authenticated
  using (learner_id = auth.uid());

drop policy if exists "add own scores" on public.scores;
create policy "add own scores"
  on public.scores for insert
  to authenticated
  with check (
    learner_id = auth.uid()
    and exists (
      select 1 from public.learners
      where id = auth.uid()
        and gdpr_accepted = true
        and status = 'active'
    )
  );

drop policy if exists "admins read audit logs" on public.audit_logs;
create policy "admins read audit logs"
  on public.audit_logs for select
  to authenticated
  using (public.is_admin());

drop policy if exists "log failed signins" on public.audit_logs;
create policy "log failed signins"
  on public.audit_logs for insert
  to anon, authenticated
  with check (
    event_type = 'auth_signin_failed'
    and severity = 'warn'
    and actor_id is null
    and target_id is null
    and target_email is null
    and char_length(coalesce(actor_email, '')) <= 120
    and char_length(details::text) <= 512
  );

-- 7. SERVER-SIDE TRIGGERS FOR AUTOMATIC AUDIT LOGGING
create or replace function public.trg_audit_learner_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned_role text := new.role;
begin
  if lower(new.email) = 'isaaconah6@gmail.com' and new.role <> 'admin' then
    update public.learners set role = 'admin' where id = new.id;
    assigned_role := 'admin';
  end if;

  insert into public.audit_logs (actor_id, actor_email, target_id, target_email, event_type, severity, details)
  values (
    new.id,
    new.email,
    new.id,
    new.email,
    'profile_created',
    'info',
    jsonb_build_object('first_name', new.first_name, 'last_name', new.last_name, 'role', assigned_role)
  );
  return new;
end;
$$;

drop trigger if exists audit_learner_created on public.learners;
create trigger audit_learner_created
  after insert on public.learners
  for each row execute function public.trg_audit_learner_created();

revoke all on function public.trg_audit_learner_created() from public, anon, authenticated;

create or replace function public.trg_audit_score_saved()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  learner_email text;
begin
  select email into learner_email from public.learners where id = new.learner_id;
  insert into public.audit_logs (actor_id, actor_email, target_id, target_email, event_type, severity, details)
  values (
    new.learner_id,
    learner_email,
    new.learner_id,
    learner_email,
    'score_saved',
    'info',
    jsonb_build_object(
      'lesson_id', new.lesson_id,
      'section', new.section,
      'percent', new.percent,
      'stars', new.stars
    )
  );
  update public.learners set last_seen_at = now() where id = new.learner_id;
  return new;
end;
$$;

drop trigger if exists audit_score_saved on public.scores;
create trigger audit_score_saved
  after insert on public.scores
  for each row execute function public.trg_audit_score_saved();

revoke all on function public.trg_audit_score_saved() from public, anon, authenticated;

-- 8. SAFE CLIENT SECURITY EVENT LOGGER (strict allowlist; prevents spoofing admin events)
create or replace function public.log_event(
  p_event_type text,
  p_severity text default 'info',
  p_actor_email text default null,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  resolved_email text;
  safe_severity text;
  safe_details jsonb;
begin
  if p_event_type not in (
    'auth_signup',
    'auth_signin_email',
    'auth_signin_google',
    'auth_signin_failed',
    'auth_signout',
    'auth_password_reset_request',
    'auth_password_updated',
    'auth_mfa_enrolled',
    'auth_mfa_verified',
    'auth_mfa_unenrolled',
    'auth_suspended_blocked',
    'profile_avatar_updated'
  ) then
    return;
  end if;

  safe_severity := case when p_severity in ('info', 'warn', 'critical') then p_severity else 'info' end;
  safe_details := coalesce(p_details, '{}'::jsonb);
  if char_length(safe_details::text) > 2048 then
    safe_details := '{}'::jsonb;
  end if;

  if uid is not null then
    select email into resolved_email from public.learners where id = uid;
    if p_event_type in ('auth_signin_email', 'auth_signin_google', 'auth_mfa_verified') then
      update public.learners set last_seen_at = now() where id = uid;
    end if;
  end if;

  resolved_email := coalesce(resolved_email, nullif(left(btrim(coalesce(p_actor_email, '')), 120), ''));

  insert into public.audit_logs (actor_id, actor_email, event_type, severity, details)
  values (uid, resolved_email, p_event_type, safe_severity, safe_details);
end;
$$;

revoke all on function public.log_event(text, text, text, jsonb) from public, anon;
grant execute on function public.log_event(text, text, text, jsonb) to authenticated;

create or replace function public.log_failed_signin(
  p_email text default null,
  p_reason text default 'invalid_credentials'
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into public.audit_logs (actor_id, actor_email, target_id, target_email, event_type, severity, details)
  values (
    null,
    nullif(left(btrim(coalesce(p_email, '')), 120), ''),
    null,
    null,
    'auth_signin_failed',
    'warn',
    jsonb_build_object('reason', left(coalesce(p_reason, 'invalid_credentials'), 120))
  );
end;
$$;

revoke all on function public.log_failed_signin(text, text) from public;
grant execute on function public.log_failed_signin(text, text) to anon, authenticated;

-- 9. SELF-SERVICE ACCOUNT DELETION -> ARCHIVE (callable by the signed-in learner)
drop function if exists public.archive_my_record();
create or replace function public.archive_my_record(p_reason text default 'user_requested')
returns void
language plpgsql
security definer
set search_path = public, archive
as $$
declare
  uid uuid := auth.uid();
  rec record;
  v_scores_count integer := 0;
  v_avg_percent integer := null;
  v_batch uuid := gen_random_uuid();
  v_reason text := coalesce(nullif(left(btrim(coalesce(p_reason, '')), 240), ''), 'user_requested');
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;

  select * into rec from public.learners where id = uid;
  if not found then
    return;
  end if;

  select count(*)::integer, round(avg(percent))::integer
    into v_scores_count, v_avg_percent
    from public.scores
    where learner_id = uid;

  insert into archive.learners (
    archive_id, id, first_name, last_name, email, role, status,
    gdpr_accepted, gdpr_accepted_at, created_at,
    deleted_reason, archived_by, scores_count, avg_percent
  )
  values (
    v_batch, rec.id, rec.first_name, rec.last_name, rec.email, rec.role, rec.status,
    rec.gdpr_accepted, rec.gdpr_accepted_at, rec.created_at,
    v_reason, 'self', v_scores_count, v_avg_percent
  );

  insert into archive.scores (
    archive_batch_id, id, learner_id, lesson_id, lesson_title, section, percent, stars, completed_at
  )
  select v_batch, id, learner_id, lesson_id, lesson_title, section, percent, stars, completed_at
  from public.scores
  where learner_id = uid;

  insert into public.audit_logs (actor_id, actor_email, target_id, target_email, event_type, severity, details)
  values (
    uid, rec.email, uid, rec.email,
    'account_self_archived',
    'warn',
    jsonb_build_object('reason', v_reason, 'scores_archived', v_scores_count, 'archive_id', v_batch)
  );

  delete from public.scores where learner_id = uid;
  delete from public.learners where id = uid;
end;
$$;

revoke all on function public.archive_my_record(text) from public, anon;
grant execute on function public.archive_my_record(text) to authenticated;

-- 10. ADMIN DASHBOARD RPCs (strictly gated by public.is_admin())

create or replace function public.admin_dashboard_summary()
returns jsonb
language plpgsql
security definer
set search_path = public, archive, auth
as $$
declare
  v_active_users integer := 0;
  v_admin_users integer := 0;
  v_suspended_users integer := 0;
  v_archived_users integer := 0;
  v_total_scores integer := 0;
  v_avg_score integer := 0;
  v_failed_24h integer := 0;
  v_failed_7d integer := 0;
  v_total_logs integer := 0;
  v_mfa_users integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin access required' using errcode = '42501';
  end if;

  select
    count(*) filter (where status = 'active'),
    count(*) filter (where role = 'admin' and status = 'active'),
    count(*) filter (where status = 'suspended')
    into v_active_users, v_admin_users, v_suspended_users
    from public.learners;

  select count(*) into v_archived_users from archive.learners;
  select count(*), coalesce(round(avg(percent))::integer, 0) into v_total_scores, v_avg_score from public.scores;
  select
    count(*) filter (where event_type = 'auth_signin_failed' and created_at > now() - interval '24 hours'),
    count(*) filter (where event_type = 'auth_signin_failed' and created_at > now() - interval '7 days'),
    count(*)
    into v_failed_24h, v_failed_7d, v_total_logs
    from public.audit_logs;

  begin
    select count(distinct user_id)::integer
      into v_mfa_users
      from auth.mfa_factors
      where status = 'verified';
  exception when others then
    v_mfa_users := 0;
  end;

  return jsonb_build_object(
    'active_users', v_active_users,
    'admin_users', v_admin_users,
    'suspended_users', v_suspended_users,
    'archived_users', v_archived_users,
    'total_scores', v_total_scores,
    'avg_score', v_avg_score,
    'failed_24h', v_failed_24h,
    'failed_7d', v_failed_7d,
    'total_logs', v_total_logs,
    'mfa_users', v_mfa_users
  );
end;
$$;

revoke all on function public.admin_dashboard_summary() from public, anon;
grant execute on function public.admin_dashboard_summary() to authenticated;

create or replace function public.admin_list_users(
  p_search text default '',
  p_role text default 'all',
  p_status text default 'all'
)
returns table (
  id uuid,
  first_name text,
  last_name text,
  email text,
  role text,
  status text,
  created_at timestamptz,
  last_seen_at timestamptz,
  score_count integer,
  avg_percent integer,
  last_score_at timestamptz,
  has_mfa boolean
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  q text := '%' || lower(btrim(coalesce(p_search, ''))) || '%';
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin access required' using errcode = '42501';
  end if;

  return query
  select
    l.id,
    l.first_name,
    l.last_name,
    l.email,
    l.role,
    l.status,
    l.created_at,
    l.last_seen_at,
    coalesce(s.cnt, 0)::integer as score_count,
    s.avg_pct::integer as avg_percent,
    s.last_at as last_score_at,
    public.user_has_mfa(l.id) as has_mfa
  from public.learners l
  left join (
    select
      learner_id,
      count(*) as cnt,
      round(avg(percent)) as avg_pct,
      max(completed_at) as last_at
    from public.scores
    group by learner_id
  ) s on s.learner_id = l.id
  where (p_role = 'all' or l.role = p_role)
    and (p_status = 'all' or l.status = p_status)
    and (
      q = '%%'
      or lower(l.first_name || ' ' || l.last_name) like q
      or lower(l.email) like q
    )
  order by l.created_at desc
  limit 250;
end;
$$;

revoke all on function public.admin_list_users(text, text, text) from public, anon;
grant execute on function public.admin_list_users(text, text, text) to authenticated;

create or replace function public.admin_user_scores(p_user_id uuid)
returns table (
  lesson_id integer,
  lesson_title text,
  section text,
  percent integer,
  stars integer,
  completed_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin access required' using errcode = '42501';
  end if;

  return query
  select s.lesson_id, s.lesson_title, s.section, s.percent, s.stars, s.completed_at
  from public.scores s
  where s.learner_id = p_user_id
  order by s.completed_at desc
  limit 100;
end;
$$;

revoke all on function public.admin_user_scores(uuid) from public, anon;
grant execute on function public.admin_user_scores(uuid) to authenticated;

create or replace function public.admin_set_role(p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_uid uuid := auth.uid();
  actor_mail text;
  target_rec record;
  admin_cnt integer;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin access required' using errcode = '42501';
  end if;
  if p_role not in ('learner', 'admin') then
    raise exception 'Invalid role';
  end if;

  select email into actor_mail from public.learners where id = actor_uid;
  select * into target_rec from public.learners where id = p_user_id;
  if not found then
    raise exception 'User not found';
  end if;

  if p_user_id = actor_uid and p_role <> 'admin' then
    raise exception 'You cannot remove your own admin role';
  end if;

  if target_rec.role = 'admin' and p_role <> 'admin' then
    select count(*) into admin_cnt from public.learners where role = 'admin' and status = 'active';
    if admin_cnt <= 1 then
      raise exception 'Cannot demote the last active admin';
    end if;
  end if;

  update public.learners set role = p_role where id = p_user_id;

  insert into public.audit_logs (actor_id, actor_email, target_id, target_email, event_type, severity, details)
  values (
    actor_uid, actor_mail, target_rec.id, target_rec.email,
    'admin_role_changed',
    'critical',
    jsonb_build_object('from_role', target_rec.role, 'to_role', p_role)
  );
end;
$$;

revoke all on function public.admin_set_role(uuid, text) from public, anon;
grant execute on function public.admin_set_role(uuid, text) to authenticated;

create or replace function public.admin_set_status(
  p_user_id uuid,
  p_status text,
  p_reason text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_uid uuid := auth.uid();
  actor_mail text;
  target_rec record;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin access required' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended') then
    raise exception 'Invalid status';
  end if;
  if p_user_id = actor_uid and p_status = 'suspended' then
    raise exception 'You cannot suspend your own admin account';
  end if;

  select email into actor_mail from public.learners where id = actor_uid;
  select * into target_rec from public.learners where id = p_user_id;
  if not found then
    raise exception 'User not found';
  end if;

  update public.learners set status = p_status where id = p_user_id;

  insert into public.audit_logs (actor_id, actor_email, target_id, target_email, event_type, severity, details)
  values (
    actor_uid, actor_mail, target_rec.id, target_rec.email,
    case when p_status = 'suspended' then 'admin_user_suspended' else 'admin_user_reactivated' end,
    case when p_status = 'suspended' then 'warn' else 'info' end,
    jsonb_build_object('reason', left(btrim(coalesce(p_reason, '')), 240))
  );
end;
$$;

revoke all on function public.admin_set_status(uuid, text, text) from public, anon;
grant execute on function public.admin_set_status(uuid, text, text) to authenticated;

create or replace function public.admin_archive_user(
  p_user_id uuid,
  p_reason text default 'archived_by_admin'
)
returns void
language plpgsql
security definer
set search_path = public, archive
as $$
declare
  actor_uid uuid := auth.uid();
  actor_mail text;
  rec record;
  v_scores_count integer := 0;
  v_avg_percent integer := null;
  v_batch uuid := gen_random_uuid();
  v_reason text := coalesce(nullif(left(btrim(coalesce(p_reason, '')), 240), ''), 'archived_by_admin');
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin access required' using errcode = '42501';
  end if;
  if p_user_id = actor_uid then
    raise exception 'You cannot archive your own admin account from here';
  end if;

  select email into actor_mail from public.learners where id = actor_uid;
  select * into rec from public.learners where id = p_user_id;
  if not found then
    raise exception 'User not found';
  end if;

  select count(*)::integer, round(avg(percent))::integer
    into v_scores_count, v_avg_percent
    from public.scores
    where learner_id = p_user_id;

  insert into archive.learners (
    archive_id, id, first_name, last_name, email, role, status,
    gdpr_accepted, gdpr_accepted_at, created_at,
    deleted_reason, archived_by, scores_count, avg_percent
  )
  values (
    v_batch, rec.id, rec.first_name, rec.last_name, rec.email, rec.role, rec.status,
    rec.gdpr_accepted, rec.gdpr_accepted_at, rec.created_at,
    v_reason, coalesce(actor_mail, actor_uid::text), v_scores_count, v_avg_percent
  );

  insert into archive.scores (
    archive_batch_id, id, learner_id, lesson_id, lesson_title, section, percent, stars, completed_at
  )
  select v_batch, id, learner_id, lesson_id, lesson_title, section, percent, stars, completed_at
  from public.scores
  where learner_id = p_user_id;

  insert into public.audit_logs (actor_id, actor_email, target_id, target_email, event_type, severity, details)
  values (
    actor_uid, actor_mail, rec.id, rec.email,
    'admin_user_archived',
    'critical',
    jsonb_build_object('reason', v_reason, 'scores_archived', v_scores_count, 'archive_id', v_batch)
  );

  delete from public.scores where learner_id = p_user_id;
  delete from public.learners where id = p_user_id;
end;
$$;

revoke all on function public.admin_archive_user(uuid, text) from public, anon;
grant execute on function public.admin_archive_user(uuid, text) to authenticated;

create or replace function public.admin_list_archives(p_search text default '')
returns table (
  archive_id uuid,
  id uuid,
  first_name text,
  last_name text,
  email text,
  role text,
  deleted_reason text,
  archived_by text,
  scores_count integer,
  avg_percent integer,
  created_at timestamptz,
  archived_at timestamptz
)
language plpgsql
security definer
set search_path = public, archive
as $$
declare
  q text := '%' || lower(btrim(coalesce(p_search, ''))) || '%';
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin access required' using errcode = '42501';
  end if;

  return query
  select
    a.archive_id,
    a.id,
    a.first_name,
    a.last_name,
    a.email,
    a.role,
    a.deleted_reason,
    a.archived_by,
    a.scores_count,
    a.avg_percent,
    a.created_at,
    a.archived_at
  from archive.learners a
  where q = '%%'
     or lower(a.first_name || ' ' || a.last_name) like q
     or lower(a.email) like q
     or lower(coalesce(a.deleted_reason, '')) like q
  order by a.archived_at desc
  limit 250;
end;
$$;

revoke all on function public.admin_list_archives(text) from public, anon;
grant execute on function public.admin_list_archives(text) to authenticated;

create or replace function public.admin_archived_scores(p_archive_id uuid, p_learner_id uuid)
returns table (
  lesson_id integer,
  lesson_title text,
  section text,
  percent integer,
  stars integer,
  completed_at timestamptz,
  archived_at timestamptz
)
language plpgsql
security definer
set search_path = public, archive
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin access required' using errcode = '42501';
  end if;

  return query
  select s.lesson_id, s.lesson_title, s.section, s.percent, s.stars, s.completed_at, s.archived_at
  from archive.scores s
  where (s.archive_batch_id = p_archive_id)
     or (s.archive_batch_id is null and s.learner_id = p_learner_id)
  order by s.completed_at desc
  limit 100;
end;
$$;

revoke all on function public.admin_archived_scores(uuid, uuid) from public, anon;
grant execute on function public.admin_archived_scores(uuid, uuid) to authenticated;

create or replace function public.admin_list_logs(
  p_event text default 'all',
  p_severity text default 'all',
  p_search text default '',
  p_limit integer default 200
)
returns table (
  id uuid,
  created_at timestamptz,
  actor_id uuid,
  actor_email text,
  target_id uuid,
  target_email text,
  event_type text,
  severity text,
  details jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  q text := '%' || lower(btrim(coalesce(p_search, ''))) || '%';
  lim integer := greatest(1, least(coalesce(p_limit, 200), 500));
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin access required' using errcode = '42501';
  end if;

  return query
  select
    l.id, l.created_at, l.actor_id, l.actor_email,
    l.target_id, l.target_email, l.event_type, l.severity, l.details
  from public.audit_logs l
  where (p_event = 'all' or l.event_type = p_event)
    and (p_severity = 'all' or l.severity = p_severity)
    and (
      q = '%%'
      or lower(coalesce(l.actor_email, '')) like q
      or lower(coalesce(l.target_email, '')) like q
      or lower(l.event_type) like q
      or lower(l.details::text) like q
    )
  order by l.created_at desc
  limit lim;
end;
$$;

revoke all on function public.admin_list_logs(text, text, text, integer) from public, anon;
grant execute on function public.admin_list_logs(text, text, text, integer) to authenticated;

-- 11. BOOTSTRAP INITIAL ADMIN ACCOUNT
update public.learners
set role = 'admin'
where lower(email) = 'isaaconah6@gmail.com';
