-- One row per AI reading run: progress while it works, and the reason when it stops.
create table if not exists public.ai_runs (
  id            bigserial primary key,
  status        text not null default 'running'
                check (status in ('running', 'done', 'limit', 'stopped', 'crashed')),
  total         int not null default 0,        -- posts this run wants to read
  read_count    int not null default 0,
  failed_count  int not null default 0,
  model         text,                          -- provider:model that answered last
  note          text,                          -- e.g. waiting for a rate limit
  errors        jsonb not null default '[]',   -- [{code, provider, model, title, fix, detail, url}], never a key
  started_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  finished_at   timestamptz
);

alter table public.ai_runs enable row level security;
drop policy if exists "read ai runs" on public.ai_runs;
create policy "read ai runs" on public.ai_runs for select to authenticated using (true);
grant select on public.ai_runs to authenticated;
