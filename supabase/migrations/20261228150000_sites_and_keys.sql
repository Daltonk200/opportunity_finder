-- ---------------------------------------------------------------- sites
-- Where posts come from: the four we started with, plus what members add. A member only inserts a link;
-- the collector (service connection) checks it and decides the rest.
create table if not exists public.sites (
  id             bigserial primary key,
  key            text not null unique,              -- opportunities.source
  url            text not null check (length(url) between 4 and 500),
  host           text,                              -- example.org, set by the checker
  name           text,
  kind           text check (kind in ('wordpress', 'feed', 'sitemap', 's365')),
  endpoint       text,                              -- what the collector reads
  status         text not null default 'checking' check (status in ('checking', 'active', 'refused', 'removed')),
  step           text,                              -- what the checker is doing now
  problem        jsonb,                             -- {code, title, fix}, why it was refused
  is_default     boolean not null default false,
  added_by       uuid references auth.users(id) on delete set null default auth.uid(),
  added_by_name  text check (length(added_by_name) <= 40),
  last_ok_at     timestamptz,
  last_error     text,
  check_cost     numeric(10,6) not null default 0,  -- AI cost of the check, part of the monthly budget
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists sites_one_per_host on public.sites (host) where status = 'active';
create index if not exists sites_added_by_idx on public.sites (added_by);

insert into public.sites (key, url, host, name, kind, endpoint, status, is_default, added_by) values
  ('ocorners', 'https://opportunitiescorners.com', 'opportunitiescorners.com', 'Opportunities Corners', 'wordpress', 'https://opportunitiescorners.com', 'active', true, null),
  ('ofy', 'https://opportunitiesforyouth.org', 'opportunitiesforyouth.org', 'Opportunities for Youth', 'wordpress', 'https://opportunitiesforyouth.org', 'active', true, null),
  ('ofa', 'https://www.opportunitiesforafricans.com', 'opportunitiesforafricans.com', 'Opportunities for Africans', 'wordpress', 'https://www.opportunitiesforafricans.com', 'active', true, null),
  ('s365', 'https://scholarships365.info', 'scholarships365.info', 'Scholarships365', 's365', 'https://scholarships365.info', 'active', true, null)
on conflict (key) do nothing;

alter table public.sites enable row level security;
revoke all on public.sites from anon, authenticated;
grant select on public.sites to authenticated;
grant insert (url, added_by_name, key) on public.sites to authenticated;
grant usage on sequence public.sites_id_seq to authenticated;

drop policy if exists "read sites" on public.sites;
create policy "read sites" on public.sites for select to authenticated
  using (status = 'active' or added_by = auth.uid());
drop policy if exists "add a site" on public.sites;
create policy "add a site" on public.sites for insert to authenticated
  with check (added_by = auth.uid() and status = 'checking' and not is_default and key ~ '^m[0-9a-f]{16}$');

-- Every check downloads pages and may ask the AI, so one person cannot start them without end.
create or replace function public.limit_site_checks() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.added_by is not null and (select count(*) from public.sites s
      where s.added_by = new.added_by and s.created_at > now() - interval '1 day') >= 15 then
    raise exception 'too_many_sites';
  end if;
  return new;
end $$;
drop trigger if exists limit_site_checks on public.sites;
create trigger limit_site_checks before insert on public.sites for each row execute function public.limit_site_checks();

-- Take back a site you added: nothing new is collected, posts already here stay until they expire.
create or replace function public.remove_site(site_id bigint) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.sites set status = 'removed', updated_at = now()
   where id = site_id and added_by = auth.uid() and not is_default;
  return found;
end $$;
revoke all on function public.remove_site(bigint) from public, anon;
grant execute on function public.remove_site(bigint) to authenticated;

-- Names stay readable for posts of a site that was removed since.
create or replace view public.site_stats with (security_invoker = false) as
select s.id, s.key, s.name, s.host,
       (select count(*) from public.opportunities o where o.source = s.key and o.duplicate_of is null) as posts,
       (select max(o.posted_at) from public.opportunities o where o.source = s.key) as newest
from public.sites s where s.status in ('active', 'removed') and s.name is not null;
revoke all on public.site_stats from anon, authenticated;
grant select on public.site_stats to authenticated;

-- ---------------------------------------------------------------- members' own AI keys
-- `sealed` is locked in the browser with the reader's public key (RSA-OAEP). The database and the website
-- never hold what opens it. The column is not even readable by its owner: replace or delete only.
create table if not exists public.ai_keys (
  id              uuid primary key default gen_random_uuid(),
  owner           uuid not null references auth.users(id) on delete cascade default auth.uid(),
  provider        text not null check (provider in ('openrouter', 'gemini', 'anthropic', 'openai', 'groq', 'mistral', 'deepseek')),
  model           text not null check (length(model) between 2 and 120),
  sealed          text not null check (length(sealed) between 300 and 2000),
  hint            text not null check (length(hint) <= 4),
  monthly_budget  numeric(8,2) not null check (monthly_budget between 0.1 and 100),
  enabled         boolean not null default true,
  problem         jsonb,                            -- why the reader could not use it, for its owner only
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (owner, provider)
);
-- What each key spent, kept apart from the key so replacing or deleting it does not reset the budget.
create table if not exists public.ai_key_usage (
  owner     uuid not null references auth.users(id) on delete cascade,
  provider  text not null,
  month     date not null,
  cost_usd  numeric(12,6) not null default 0,
  posts     int not null default 0,
  primary key (owner, provider, month)
);

alter table public.ai_keys enable row level security;
alter table public.ai_key_usage enable row level security;
revoke all on public.ai_keys, public.ai_key_usage from anon, authenticated;
grant select (id, owner, provider, model, hint, monthly_budget, enabled, problem, created_at, updated_at) on public.ai_keys to authenticated;
grant insert (provider, model, sealed, hint, monthly_budget, enabled) on public.ai_keys to authenticated;
grant update (model, sealed, hint, monthly_budget, enabled) on public.ai_keys to authenticated;
grant delete on public.ai_keys to authenticated;
grant select on public.ai_key_usage to authenticated;

drop policy if exists "own ai keys" on public.ai_keys;
create policy "own ai keys" on public.ai_keys for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists "own ai usage" on public.ai_key_usage;
create policy "own ai usage" on public.ai_key_usage for select to authenticated using (owner = auth.uid());

-- Any change by the owner gives the key a new chance.
create or replace function public.touch_ai_key() returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.sealed, new.model, new.monthly_budget, new.enabled) is distinct from (old.sealed, old.model, old.monthly_budget, old.enabled) then
    new.problem := null;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists touch_ai_key on public.ai_keys;
create trigger touch_ai_key before update on public.ai_keys for each row execute function public.touch_ai_key();
