-- What each reading run cost, as reported by the provider. The monthly cap adds these up.
alter table public.ai_runs add column if not exists cost_usd numeric(10,6) not null default 0;
