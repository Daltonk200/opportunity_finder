-- The team's own page. What protects it is here, not the address or the menu: every function below first asks
-- is_admin(), which wants (1) a row in `admins`, and (2) a code from the person's phone, given in this session
-- in the last 12 hours. Rows in `admins` are only added by hand (scripts/admin.py), never from the website.

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
     and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]' end) a
                 where a ->> 'method' = 'totp' and to_timestamp((a ->> 'timestamp')::bigint) > now() - interval '12 hours')
$$;
create function public.admin_only() returns void language plpgsql stable security definer set search_path = '' as $$
begin if not public.is_admin() then raise exception 'not_allowed'; end if; end $$;

-- For the menu: null for everybody else. "locked" = an admin who has not given the code yet; then only a number is shown.
create function public.admin_state() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('open', public.is_admin(),
    'waiting', (select count(*) from public.tickets where unread_team and owner <> auth.uid()))
  where exists (select 1 from public.admins where user_id = auth.uid())
$$;
-- The team's number has its own place now.
create or replace function public.unread_tickets() returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.tickets where owner = auth.uid() and unread_author
$$;

-- What admins did. Only the functions here write it, and nobody can change it from the website.
create table public.admin_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin uuid references auth.users(id) on delete set null,
  action text not null,
  target text not null,
  detail jsonb
);
alter table public.admin_log enable row level security;
revoke all on public.admin_log from anon, authenticated;
grant select on public.admin_log to authenticated;
create policy "team only" on public.admin_log for select to authenticated using ((select public.is_admin()));
create function public.admin_note(p_action text, p_target text, p_detail jsonb default null) returns void language sql security definer set search_path = '' as $$
  insert into public.admin_log (admin, action, target, detail) values (auth.uid(), p_action, left(p_target, 200), p_detail)
$$;

-- ---------------------------------------------------------------- posts
alter table public.opportunities
  add column fixed jsonb,                         -- values an admin corrected; they win over every later reading
  add column unfixed jsonb,                       -- what was there before, to undo it
  add column hidden boolean not null default false;

create function public.keep_fixes() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.fixed is not null then new := jsonb_populate_record(new, new.fixed); end if;
  return new;
end $$;
create trigger keep_fixes before update on public.opportunities for each row execute function public.keep_fixes();

-- The same view as before, without posts an admin hid.
create or replace view public.active_opportunities with (security_invoker = true) as
SELECT id,
    source,
    url,
    title,
    posted_at,
    categories,
    summary,
    type,
    deadline,
    deadline_status,
    deadlines,
    min_age,
    max_age,
    nationality,
    residence,
    min_degree,
    enrolled_in,
    fields,
    applicant_type,
    women_only,
    min_experience,
    languages,
    funding,
    paid,
    app_fee,
    ielts_required,
    mode,
    host_country,
    title_years,
    also_on,
    ai_status,
    special
   FROM public.opportunities o
  WHERE ((duplicate_of IS NULL) AND (NOT hidden) AND (COALESCE(type, ''::text) <> 'guide'::text) AND ((( SELECT max(d.d) AS max
           FROM unnest((o.deadlines || o.deadline)) d(d)) >= ((now() AT TIME ZONE 'Africa/Douala'::text))::date) OR ((deadline IS NULL) AND (deadline_status = 'rolling'::text) AND (posted_at > (now() - '120 days'::interval))) OR ((deadline IS NULL) AND (deadline_status = 'unknown'::text) AND (posted_at > (now() - '45 days'::interval)))));

create function public.valid_region(r jsonb) returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(r) = 'null' or (jsonb_typeof(r) = 'object' and r ->> 'mode' in ('all', 'restricted')
    and jsonb_typeof(r -> 'include') = 'array' and jsonb_typeof(r -> 'exclude') = 'array'
    and (r ->> 'mode' = 'all' or jsonb_array_length(r -> 'include') > 0)
    and not exists (select 1 from jsonb_array_elements((r -> 'include') || (r -> 'exclude')) c where jsonb_typeof(c) <> 'string' or c #>> '{}' !~ '^[A-Z_]{2,24}$'))
$$;
create function public.valid_list(v jsonb, allowed text[]) returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(v) = 'null' or (jsonb_typeof(v) = 'array' and not exists (select 1 from jsonb_array_elements(v) x where not (x #>> '{}' = any (allowed))))
$$;

create function public.admin_fix_post(p_id bigint, p_fix jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare o public.opportunities; k text; v jsonb; t text; ok boolean; fix jsonb := p_fix; old jsonb;
begin
  perform public.admin_only();
  select * into o from public.opportunities where id = p_id for update;
  if o.id is null then raise exception 'post_gone'; end if;
  if jsonb_typeof(fix) <> 'object' or fix = '{}' then raise exception 'nothing_changed'; end if;
  for k, v in select * from jsonb_each(fix) loop
    t := v #>> '{}';
    ok := case k
      when 'type' then t in ('scholarship', 'fellowship', 'internship', 'conference', 'exchange', 'training', 'competition', 'grant', 'award', 'job', 'volunteer', 'other')
      when 'deadline' then t is null or t ~ '^20\d\d-\d\d-\d\d$'
      when 'nationality' then public.valid_region(v)
      when 'residence' then public.valid_region(v)
      when 'min_age' then t is null or t ~ '^\d{1,2}$'
      when 'max_age' then t is null or t ~ '^\d{1,2}$'
      when 'min_experience' then t is null or t ~ '^\d{1,2}$'
      when 'min_degree' then t is null or t in ('none', 'high_school', 'bachelor', 'masters', 'phd')
      when 'enrolled_in' then public.valid_list(v, array['high_school', 'undergraduate', 'masters', 'phd'])
      when 'fields' then public.valid_list(v, array['any', 'tech', 'medicine_health', 'science', 'engineering', 'business', 'agriculture', 'law_policy', 'social_sciences', 'education', 'arts_media', 'journalism', 'environment_climate', 'humanities'])
      when 'languages' then public.valid_list(v, array['en', 'fr', 'es', 'pt', 'ar', 'de', 'zh'])
      when 'applicant_type' then t is null or t in ('individual', 'organization', 'team_or_startup')
      when 'women_only' then jsonb_typeof(v) in ('boolean', 'null')
      when 'app_fee' then jsonb_typeof(v) in ('boolean', 'null')
      when 'funding' then t is null or t in ('full', 'partial', 'none', 'paid')
      when 'special' then t is null or length(t) between 3 and 200
      else false end;
    if ok is not true then raise exception 'bad_value %', left(k, 30); end if;
  end loop;
  if fix ? 'deadline' then  -- one date, or none: then it counts as open without a fixed date
    fix := fix || case when jsonb_typeof(fix -> 'deadline') = 'null' then '{"deadlines": [], "deadline_status": "rolling"}'::jsonb
                       else jsonb_build_object('deadlines', jsonb_build_array(fix -> 'deadline'), 'deadline_status', 'date') end;
  end if;
  if fix ? 'funding' then fix := fix || jsonb_build_object('paid', case when fix ->> 'funding' = 'paid' then true end); end if;
  select jsonb_object_agg(e.key, e.value) into old from jsonb_each(to_jsonb(o)) e where fix ? e.key;
  update public.opportunities set unfixed = old || coalesce(unfixed, '{}'), fixed = coalesce(fixed, '{}') || fix, updated_at = now() where id = p_id;
  perform public.admin_note('fix_post', o.title, jsonb_build_object('id', p_id, 'from', old, 'to', fix));
end $$;

create function public.admin_unfix_post(p_id bigint) returns void language plpgsql security definer set search_path = '' as $$
declare o public.opportunities; b public.opportunities;
begin
  perform public.admin_only();
  select * into o from public.opportunities where id = p_id and fixed is not null for update;
  if o.id is null then raise exception 'nothing_changed'; end if;
  b := jsonb_populate_record(o, o.unfixed);
  update public.opportunities set fixed = null, unfixed = null, updated_at = now(), type = b.type, deadline = b.deadline, deadlines = b.deadlines,
    deadline_status = b.deadline_status, nationality = b.nationality, residence = b.residence, min_age = b.min_age, max_age = b.max_age,
    min_experience = b.min_experience, min_degree = b.min_degree, enrolled_in = b.enrolled_in, fields = b.fields, languages = b.languages,
    applicant_type = b.applicant_type, women_only = b.women_only, app_fee = b.app_fee, funding = b.funding, paid = b.paid, special = b.special where id = p_id;
  perform public.admin_note('unfix_post', o.title, jsonb_build_object('id', p_id, 'was', o.fixed));
end $$;

create function public.admin_hide_post(p_id bigint, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare name text;
begin
  perform public.admin_only();
  update public.opportunities set hidden = p_on, updated_at = now() where id = p_id returning title into name;
  if not found then raise exception 'post_gone'; end if;
  perform public.admin_note(case when p_on then 'hide_post' else 'show_post' end, name, jsonb_build_object('id', p_id));
end $$;

-- ---------------------------------------------------------------- sites
alter table public.sites
  add column approved boolean not null default false,  -- an admin vouches for it: the checker skips "is it about opportunities?"
  add column handled_at timestamptz;                   -- an admin has seen this refusal

create function public.admin_sites() returns table (id bigint, url text, host text, name text, status text, step text, problem jsonb, is_default boolean, approved boolean,
  added_by uuid, added_by_name text, last_ok_at timestamptz, last_error text, created_at timestamptz, posts bigint, collectable boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_only();
  return query select s.id, s.url, coalesce(s.host, regexp_replace(lower(split_part(regexp_replace(s.url, '^\s*[a-zA-Z]+://', ''), '/', 1)), '^www\.', '')),
    s.name, s.status, s.step, s.problem, s.is_default, s.approved, s.added_by, s.added_by_name, s.last_ok_at, s.last_error, s.created_at,
    (select count(*) from public.opportunities o where o.source = s.key and o.duplicate_of is null), s.endpoint is not null
  from public.sites s where s.endpoint is not null or s.status = 'checking' or (s.problem is not null and s.handled_at is null)
  order by s.is_default desc, s.id desc limit 1000;
end $$;

create function public.admin_check_site(p_id bigint, p_url text, p_trust boolean) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sites;
begin
  perform public.admin_only();
  select * into s from public.sites where id = p_id for update;
  if s.id is null or s.status not in ('refused', 'removed') or s.endpoint is not null then raise exception 'not_allowed'; end if;
  update public.sites set status = 'checking', step = null, problem = null, handled_at = null, approved = p_trust, url = trim(p_url), updated_at = now() where id = p_id;
  perform public.admin_note('check_site', trim(p_url), jsonb_build_object('id', p_id, 'trust', p_trust, 'refused_for', s.problem ->> 'code'));
end $$;

create function public.admin_dismiss_site(p_ids bigint[]) returns void language plpgsql security definer set search_path = '' as $$
declare names text;
begin
  perform public.admin_only();
  with done as (update public.sites set handled_at = now() where id = any (p_ids) and problem is not null returning url)
  select string_agg(distinct url, ', ') into names from done;
  if names is null then raise exception 'not_allowed'; end if;
  perform public.admin_note('dismiss_site', names);
end $$;

create function public.admin_use_site(p_id bigint, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare s public.sites;
begin
  perform public.admin_only();
  update public.sites set status = case when p_on then 'active' else 'removed' end, last_error = null, updated_at = now()
   where id = p_id and endpoint is not null and status in ('active', 'removed') returning * into s;
  if s.id is null then raise exception 'not_allowed'; end if;
  perform public.admin_note(case when p_on then 'use_site' else 'stop_site' end, coalesce(s.name, s.url), jsonb_build_object('id', p_id));
exception when unique_violation then raise exception 'site_twice';
end $$;

-- ---------------------------------------------------------------- people
-- Who has an account and whether they use it. Not what they saved, applied to, or wrote in their profiles.
create function public.admin_people() returns table (id uuid, email text, joined timestamptz, last_seen timestamptz, profiles bigint, tickets bigint, sites bigint, blocked boolean, admin boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_only();
  return query select u.id, u.email::text, u.created_at,
    greatest(u.last_sign_in_at, (select max(greatest(x.updated_at, x.refreshed_at at time zone 'UTC')) from auth.sessions x where x.user_id = u.id)),
    (select count(*) from public.profiles p where p.owner = u.id), (select count(*) from public.tickets t where t.owner = u.id),
    (select count(*) from public.sites s where s.added_by = u.id), coalesce(u.banned_until > now(), false), exists (select 1 from public.admins a where a.user_id = u.id)
  from auth.users u order by u.created_at desc limit 1000;
end $$;

-- Signs the person out everywhere and refuses the next sign-in. Nothing of theirs is deleted.
create function public.admin_block_person(p_id uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
declare who text;
begin
  perform public.admin_only();
  if exists (select 1 from public.admins where user_id = p_id) then raise exception 'is_admin'; end if;
  update auth.users set banned_until = case when p_on then now() + interval '100 years' end where id = p_id returning email into who;
  if not found then raise exception 'not_allowed'; end if;
  if p_on then delete from auth.sessions where user_id = p_id; end if;
  perform public.admin_note(case when p_on then 'block_person' else 'unblock_person' end, coalesce(who, p_id::text), jsonb_build_object('id', p_id));
end $$;

-- ---------------------------------------------------------------- health
create function public.admin_health() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; timer jsonb; answer jsonb;
begin
  perform public.admin_only();
  select jsonb_build_object(
    'open_posts', (select count(*) from public.active_opportunities),
    'waiting', (select count(*) from public.active_opportunities where ai_status in ('pending', 'failed')),
    'new_day', (select count(*) from public.opportunities where created_at > now() - interval '1 day' and duplicate_of is null),
    'new_week', (select count(*) from public.opportunities where created_at > now() - interval '7 days' and duplicate_of is null),
    'cost', (select coalesce(sum(cost_usd), 0) from public.ai_runs where started_at >= date_trunc('month', now()))
          + (select coalesce(sum(check_cost), 0) from public.sites where created_at >= date_trunc('month', now())),
    'members_cost', (select coalesce(sum(cost_usd), 0) from public.ai_key_usage where month = date_trunc('month', now())::date),
    'last_sites', (select max(last_ok_at) from public.sites),
    'runs', (select coalesce(jsonb_agg(x), '[]') from (select id, status, started_at, read_count, failed_count, cost_usd, errors from public.ai_runs order by id desc limit 8) x),
    'db_mb', round(pg_database_size(current_database()) / 1048576.0)) into r;
  -- The timer only exists online.
  if to_regclass('cron.job') is not null and to_regclass('net._http_response') is not null then
    execute 'select jsonb_build_object(''on'', active, ''every'', schedule) from cron.job where jobname = ''collect-opportunities''' into timer;
    execute 'select jsonb_build_object(''code'', status_code, ''error'', left(error_msg, 200), ''at'', created) from net._http_response order by id desc limit 1' into answer;
  end if;
  return r || jsonb_build_object('timer', timer, 'answer', answer);
end $$;

-- The same call the timer makes, now. A run already going is not started twice (api/update.py).
create function public.admin_update_now() returns void language plpgsql security definer set search_path = '' as $$
declare job text;
begin
  perform public.admin_only();
  if exists (select 1 from public.admin_log where action = 'update_now' and at > now() - interval '2 minutes') then raise exception 'just_started'; end if;
  if to_regclass('cron.job') is not null then execute 'select command from cron.job where jobname = ''collect-opportunities''' into job; end if;
  if job is null then raise exception 'no_timer'; end if;
  execute job;
  perform public.admin_note('update_now', 'All sites');
end $$;

-- A ticket the team deletes leaves a line in the log.
create or replace function public.delete_ticket(p_ticket bigint) returns boolean language plpgsql security definer set search_path = '' as $$
declare t public.tickets;
begin
  delete from public.tickets where id = p_ticket and (owner = auth.uid() or public.is_admin()) returning * into t;
  if t.id is null then return false; end if;
  if t.owner <> auth.uid() then perform public.admin_note('delete_ticket', t.title, jsonb_build_object('kind', t.kind, 'from', t.author_name)); end if;
  return true;
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname like 'admin\_%' or p.proname in ('valid_region', 'valid_list', 'keep_fixes')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text !~ '(admin_only|admin_note|valid_|keep_fixes)' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
