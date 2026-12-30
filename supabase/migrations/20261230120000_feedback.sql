-- Tickets: bugs and questions are between their author and the team; ideas are open to everybody, who can vote.
-- The website only reads these tables. Every change goes through a function below, which checks who is asking.

create table public.admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.admins enable row level security;

create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

create table public.tickets (
  id bigint generated always as identity primary key,
  owner uuid not null references auth.users(id) on delete cascade,
  author_name text not null check (length(author_name) between 1 and 40),
  kind text not null check (kind in ('bug', 'idea', 'question')),
  title text not null check (length(title) between 3 and 120),
  body text not null default '' check (length(body) <= 4000),
  page text check (length(page) <= 200),        -- bugs only: where it happened
  device text check (length(device) <= 300),    -- bugs only: browser and screen size
  status text not null default 'open' check (status in ('open', 'planned', 'doing', 'done', 'declined')),
  votes integer not null default 0,
  unread_team boolean not null default true,
  unread_author boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tickets_owner_idx on public.tickets (owner);

create table public.ticket_replies (
  id bigint generated always as identity primary key,
  ticket_id bigint not null references public.tickets(id) on delete cascade,
  author uuid references auth.users(id) on delete set null,
  author_name text not null,
  from_team boolean not null,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index ticket_replies_ticket_idx on public.ticket_replies (ticket_id);

create table public.ticket_votes (
  ticket_id bigint not null references public.tickets(id) on delete cascade,
  voter uuid not null references auth.users(id) on delete cascade,
  primary key (ticket_id, voter)
);

-- Screenshots, already shrunk to a JPEG of a few hundred KB in the browser.
create table public.ticket_shots (
  id uuid primary key default gen_random_uuid(),
  ticket_id bigint not null references public.tickets(id) on delete cascade,
  position smallint not null,
  data bytea not null check (octet_length(data) <= 520000 and substring(data from 1 for 3) = '\xffd8ff'::bytea)
);
create index ticket_shots_ticket_idx on public.ticket_shots (ticket_id);

alter table public.tickets enable row level security;
alter table public.ticket_replies enable row level security;
alter table public.ticket_votes enable row level security;
alter table public.ticket_shots enable row level security;

create policy "ideas, own tickets, or team" on public.tickets for select to authenticated
  using (kind = 'idea' or owner = (select auth.uid()) or (select public.is_admin()));
-- These follow the ticket: the inner select is filtered by the policy above.
create policy "with the ticket" on public.ticket_replies for select to authenticated
  using (exists (select 1 from public.tickets t where t.id = ticket_id));
create policy "with the ticket" on public.ticket_shots for select to authenticated
  using (exists (select 1 from public.tickets t where t.id = ticket_id));
create policy "own votes" on public.ticket_votes for select to authenticated using (voter = (select auth.uid()));

revoke all on public.admins, public.tickets, public.ticket_replies, public.ticket_votes, public.ticket_shots from anon, authenticated;
grant select on public.tickets, public.ticket_replies, public.ticket_votes, public.ticket_shots to authenticated;

create function public.create_ticket(p_kind text, p_title text, p_body text, p_name text, p_page text, p_device text, p_shots text[])
returns bigint language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); new_id bigint; bug boolean := p_kind = 'bug';
begin
  if me is null then raise exception 'not_signed_in'; end if;
  perform pg_advisory_xact_lock(hashtext('ticket' || me::text));  -- two quick sends cannot pass the limit together
  if (select count(*) from public.tickets where owner = me and created_at > now() - interval '1 day') >= 10 then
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

-- The author and the team write in a ticket. A reply marks it unread for the other side.
create function public.reply_ticket(p_ticket bigint, p_body text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); t public.tickets; team boolean := public.is_admin(); mine boolean;
begin
  select * into t from public.tickets where id = p_ticket for update;
  mine := t.owner = me;
  if t.id is null or me is null or not (mine or team) then raise exception 'not_allowed'; end if;
  if (select count(*) from public.ticket_replies where author = me and created_at > now() - interval '1 day') >= 100 then
    raise exception 'too_many_replies';
  end if;
  insert into public.ticket_replies (ticket_id, author, author_name, from_team, body)
  values (p_ticket, me, case when mine then t.author_name else 'Team' end, not mine, trim(p_body));
  update public.tickets set updated_at = now(), unread_team = mine, unread_author = not mine where id = p_ticket;
end $$;

create function public.vote_ticket(p_ticket bigint, p_on boolean) returns integer language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); total integer;
begin
  perform 1 from public.tickets where id = p_ticket and kind = 'idea' for update;
  if not found or me is null then raise exception 'not_allowed'; end if;
  if p_on then insert into public.ticket_votes values (p_ticket, me) on conflict do nothing;
  else delete from public.ticket_votes where ticket_id = p_ticket and voter = me; end if;
  update public.tickets set votes = (select count(*) from public.ticket_votes where ticket_id = p_ticket) where id = p_ticket returning votes into total;
  return total;
end $$;

create function public.set_ticket_status(p_ticket bigint, p_status text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_allowed'; end if;
  update public.tickets set status = p_status, updated_at = now(), unread_team = false, unread_author = (owner <> auth.uid())
  where id = p_ticket and status <> p_status;
end $$;

create function public.delete_ticket(p_ticket bigint) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.tickets where id = p_ticket and (owner = auth.uid() or public.is_admin());
  return found;
end $$;

create function public.seen_ticket(p_ticket bigint) returns void language sql security definer set search_path = '' as $$
  update public.tickets set unread_author = unread_author and owner <> auth.uid(), unread_team = unread_team and not public.is_admin()
  where id = p_ticket and (owner = auth.uid() or public.is_admin())
$$;

create function public.unread_tickets() returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.tickets where (owner = auth.uid() and unread_author) or (unread_team and owner <> auth.uid() and public.is_admin())
$$;

revoke all on function public.is_admin(), public.create_ticket(text, text, text, text, text, text, text[]), public.reply_ticket(bigint, text),
  public.vote_ticket(bigint, boolean), public.set_ticket_status(bigint, text), public.delete_ticket(bigint), public.seen_ticket(bigint), public.unread_tickets() from public, anon;
grant execute on function public.is_admin(), public.create_ticket(text, text, text, text, text, text, text[]), public.reply_ticket(bigint, text),
  public.vote_ticket(bigint, boolean), public.set_ticket_status(bigint, text), public.delete_ticket(bigint), public.seen_ticket(bigint), public.unread_tickets() to authenticated;
