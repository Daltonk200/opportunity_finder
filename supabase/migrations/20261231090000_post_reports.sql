-- "This is wrong" on a post: a ticket of kind 'match', private to its author and the team.
-- It keeps what the app said and the answers of the profile at that moment, because both can change later.

alter table public.tickets drop constraint tickets_kind_check;
alter table public.tickets
  add constraint tickets_kind_check check (kind in ('bug', 'idea', 'question', 'match')),
  add column profile_id uuid references public.profiles(id) on delete set null,
  add column opportunity_id bigint references public.opportunities(id) on delete set null,
  add column reason text check (reason in ('cannot', 'can', 'deadline', 'link', 'junk', 'other')),
  add column about jsonb,
  -- only report_post() fills these, so create_ticket() cannot make a half report
  add constraint tickets_match_check check ((kind = 'match') = (reason is not null and about is not null));
-- One report per post and profile: telling us again changes it.
create unique index tickets_report_idx on public.tickets (profile_id, opportunity_id) where kind = 'match';
create index tickets_opportunity_idx on public.tickets (opportunity_id);

create function public.report_post(p_profile uuid, p_opportunity bigint, p_reason text, p_note text, p_verdict text, p_why text[])
returns bigint language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); p public.profiles; o public.opportunities; new_id bigint; seen jsonb;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  select * into p from public.profiles where id = p_profile and owner = me;
  if p.id is null then raise exception 'not_allowed'; end if;
  select * into o from public.opportunities where id = p_opportunity;
  if o.id is null then raise exception 'post_gone'; end if;
  if p_verdict is null or p_verdict not in ('yes', 'check', 'no') then raise exception 'not_allowed'; end if;
  perform pg_advisory_xact_lock(hashtext('ticket' || me::text));
  if not exists (select 1 from public.tickets where profile_id = p.id and opportunity_id = o.id and kind = 'match')
     and (select count(*) from public.tickets where owner = me and kind = 'match' and created_at > now() - interval '1 day') >= 30 then
    raise exception 'too_many_reports';
  end if;
  seen := jsonb_build_object(
    'url', o.url, 'verdict', p_verdict,
    'why', (select coalesce(jsonb_agg(left(w, 200)), '[]') from unnest(p_why[1:8]) w),
    'profile', to_jsonb(p) - array['id', 'owner', 'name', 'created_at']);
  insert into public.tickets (owner, author_name, kind, title, body, profile_id, opportunity_id, reason, about)
  values (me, coalesce(nullif(left(trim(p.name), 40), ''), 'A member'), 'match', case when length(trim(o.title)) >= 3 then left(trim(o.title), 120) else 'Untitled post' end, left(trim(coalesce(p_note, '')), 1000), p.id, o.id, p_reason, seen)
  on conflict (profile_id, opportunity_id) where kind = 'match'
  do update set reason = excluded.reason, body = excluded.body, about = excluded.about, status = 'open', unread_team = true, updated_at = now()
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.report_post(uuid, bigint, text, text, text, text[]) from public, anon;
grant execute on function public.report_post(uuid, bigint, text, text, text, text[]) to authenticated;

-- Reports have their own daily limit, so they never use up the ten tickets. Nothing else changes here.
create or replace function public.create_ticket(p_kind text, p_title text, p_body text, p_name text, p_page text, p_device text, p_shots text[])
returns bigint language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); new_id bigint; bug boolean := p_kind = 'bug';
begin
  if me is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('ticket' || me::text));  -- two quick sends cannot pass the limit together
  if (select count(*) from public.tickets where owner = me and kind <> 'match' and created_at > now() - interval '1 day') >= 10 then
    raise exception 'too_many_tickets';
  end if;
  if coalesce(cardinality(p_shots), 0) > 3 then raise exception 'too_many_shots'; end if;
  insert into public.tickets (owner, author_name, kind, title, body, page, device, votes)
  values (me, trim(p_name), p_kind, trim(p_title), trim(coalesce(p_body, '')),
          case when bug then left(p_page, 200) end, case when bug then left(p_device, 300) end, case when p_kind = 'idea' then 1 else 0 end)
  returning id into new_id;
  if p_kind = 'idea' then insert into public.ticket_votes values (new_id, me); end if;
  insert into public.ticket_shots (ticket_id, position, data)
  select new_id, n, decode(s, 'base64') from unnest(coalesce(p_shots, '{}')) with ordinality as x(s, n);
  return new_id;
end $$;
