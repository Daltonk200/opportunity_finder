-- A hard condition no other column covers ("Must be a practising STEM teacher").
alter table public.opportunities add column if not exists special text;

create or replace view public.active_opportunities with (security_invoker = true) as
select id, source, url, title, posted_at, categories, summary, type, deadline, deadline_status, deadlines,
       min_age, max_age, nationality, residence, min_degree, enrolled_in, fields, applicant_type, women_only,
       min_experience, languages, funding, paid, app_fee, ielts_required, mode, host_country, title_years,
       also_on, ai_status, special
from public.opportunities o
where o.duplicate_of is null
  and coalesce(o.type, '') <> 'guide'
  and (
        -- latest known deadline still ahead (Cameroon time)
        (select max(d) from unnest(o.deadlines || o.deadline) d) >= (now() at time zone 'Africa/Douala')::date
     or (o.deadline is null and o.deadline_status = 'rolling' and o.posted_at > now() - interval '120 days')
     or (o.deadline is null and o.deadline_status = 'unknown' and o.posted_at > now() - interval '45 days')
  );
