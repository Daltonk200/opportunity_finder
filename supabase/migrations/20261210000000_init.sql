-- Opportunities collected from the sites (written by the collector with the service connection).
create table if not exists public.opportunities (
  id               bigserial primary key,
  source           text not null,                 -- ocorners | ofy | ofa | s365
  source_id        text not null,
  url              text not null unique,
  title            text not null,
  posted_at        timestamptz not null,
  categories       text[] not null default '{}',
  body_text        text,                          -- plain text of the post (trimmed)
  summary          text,

  type             text,                          -- scholarship | fellowship | internship | ...
  deadline         date,
  deadline_status  text not null default 'unknown', -- date | rolling | unknown
  deadlines        date[] not null default '{}',
  min_age          int,
  max_age          int,
  nationality      jsonb,                         -- {"mode":"all"|"restricted","include":[...],"exclude":[...]}
  residence        jsonb,
  min_degree       text,                          -- none | high_school | bachelor | masters | phd
  enrolled_in      text[],                        -- must currently study at one of these levels
  fields           text[],                        -- ['any'] or specific fields
  applicant_type   text,                          -- individual | organization | team_or_startup | any
  women_only       boolean,
  min_experience   int,
  languages        text[],
  funding          text,                          -- full | partial | none | paid
  paid             boolean,
  app_fee          boolean,
  ielts_required   boolean,
  mode             text,                          -- online | in_person | hybrid
  host_country     text,
  title_years      int[] not null default '{}',

  dedupe_key       text,
  duplicate_of     bigint references public.opportunities(id) on delete set null,
  also_on          jsonb not null default '[]',   -- [{"source":..., "url":...}] for duplicates found elsewhere

  rules_result     jsonb,
  ai_result        jsonb,
  ai_status        text not null default 'pending', -- pending | done | skipped | failed
  ai_attempts      int not null default 0,
  ai_model         text,

  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists opportunities_deadline_idx on public.opportunities (deadline);
create index if not exists opportunities_posted_idx on public.opportunities (posted_at desc);
create index if not exists opportunities_source_idx on public.opportunities (source, posted_at desc);

-- A person can keep several profiles (themself, a younger sibling, ...).
create table if not exists public.profiles (
  id                uuid primary key default gen_random_uuid(),
  owner             uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name              text not null,
  nationalities     text[] not null default '{CM}',
  residence         text default 'CM',
  birth_year        int,
  gender            text,                      -- female | male | other | null
  highest_degree    text not null default 'high_school', -- none | high_school | bachelor | masters | phd
  enrolled_in       text,                      -- null | high_school | undergraduate | masters | phd
  fields            text[] not null default '{}',
  languages         text[] not null default '{en}',
  experience_years  int not null default 0,
  has_organization  boolean not null default false,
  has_startup       boolean not null default false,
  created_at        timestamptz not null default now()
);
create index if not exists profiles_owner_idx on public.profiles (owner);

-- Saved / applied / dismissed, per profile.
create table if not exists public.interactions (
  profile_id      uuid not null references public.profiles(id) on delete cascade,
  opportunity_id  bigint not null references public.opportunities(id) on delete cascade,
  status          text not null check (status in ('saved', 'applied', 'dismissed')),
  updated_at      timestamptz not null default now(),
  primary key (profile_id, opportunity_id)
);

-- Row level security: signed-in users read opportunities; profiles and interactions are private.
alter table public.opportunities enable row level security;
alter table public.profiles enable row level security;
alter table public.interactions enable row level security;

drop policy if exists "read opportunities" on public.opportunities;
create policy "read opportunities" on public.opportunities
  for select to authenticated using (true);

drop policy if exists "own profiles" on public.profiles;
create policy "own profiles" on public.profiles
  for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "own interactions" on public.interactions;
create policy "own interactions" on public.interactions
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = profile_id and p.owner = auth.uid()))
  with check (exists (select 1 from public.profiles p where p.id = profile_id and p.owner = auth.uid()));

-- What the dashboard loads: canonical posts that are not clearly over.
create or replace view public.active_opportunities with (security_invoker = true) as
select id, source, url, title, posted_at, categories, summary, type, deadline, deadline_status, deadlines,
       min_age, max_age, nationality, residence, min_degree, enrolled_in, fields, applicant_type, women_only,
       min_experience, languages, funding, paid, app_fee, ielts_required, mode, host_country, title_years,
       also_on, ai_status
from public.opportunities o
where o.duplicate_of is null
  and coalesce(o.type, '') <> 'guide'
  and (
        -- latest known deadline still ahead (Cameroon time)
        (select max(d) from unnest(o.deadlines || o.deadline) d) >= (now() at time zone 'Africa/Douala')::date
     or (o.deadline is null and o.deadline_status = 'rolling' and o.posted_at > now() - interval '120 days')
     or (o.deadline is null and o.deadline_status = 'unknown' and o.posted_at > now() - interval '45 days')
  );

grant select on public.active_opportunities to authenticated;
