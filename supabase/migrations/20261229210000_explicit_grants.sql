-- Say exactly what the website may do, instead of relying on the project's default for new tables.
-- Row level security still decides which rows.
revoke all on public.opportunities, public.profiles, public.interactions, public.ai_runs, public.active_opportunities from anon, authenticated;
grant usage on schema public to authenticated;
grant select on public.opportunities, public.active_opportunities, public.ai_runs to authenticated;
grant select, insert, update, delete on public.profiles, public.interactions to authenticated;
