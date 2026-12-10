-- Chapters: everyone in New York is at a different stage. Votes and posts carry one.

alter table public.dilemmas add column chapter text;
alter table public.dilemmas add column by_chapter jsonb not null default '{}'::jsonb;
alter table public.votes add column chapter text;
alter table public.profiles add column chapter text;

drop policy "post dilemma" on public.dilemmas;
create policy "post dilemma" on public.dilemmas for insert
  with check (red = 0 and green = 0 and been_there = 0 and reports = 0 and starter = false and by_chapter = '{}'::jsonb);

create or replace function public.recount(p_dilemma uuid) returns void
language sql security definer set search_path = public as $$
  update dilemmas d set
    red = (select count(*) from votes v where v.dilemma_id = d.id and v.flag = 'red'),
    green = (select count(*) from votes v where v.dilemma_id = d.id and v.flag = 'green'),
    been_there = (select count(*) from votes v where v.dilemma_id = d.id and v.been_there),
    reports = (select count(*) from votes v where v.dilemma_id = d.id and v.reported),
    by_chapter = (
      select coalesce(jsonb_object_agg(x.chapter, jsonb_build_object('red', x.r, 'green', x.g)), '{}'::jsonb)
      from (
        select v.chapter,
               count(*) filter (where v.flag = 'red') as r,
               count(*) filter (where v.flag = 'green') as g
        from votes v
        where v.dilemma_id = d.id and v.flag is not null and v.chapter is not null
        group by v.chapter
      ) x)
  where d.id = p_dilemma;
$$;

drop function public.cast_flag(uuid, uuid, text);
create or replace function public.cast_flag(p_dilemma uuid, p_device uuid, p_flag text, p_chapter text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_flag not in ('red', 'green') then raise exception 'bad flag'; end if;
  insert into votes (dilemma_id, device_id, flag, chapter) values (p_dilemma, p_device, p_flag, p_chapter)
  on conflict (dilemma_id, device_id) do update set flag = excluded.flag, chapter = excluded.chapter;
  perform recount(p_dilemma);
end $$;


drop function if exists public.save_profile(uuid, text, text);
create or replace function public.save_profile(p_device uuid, p_name text, p_contact text, p_chapter text) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  insert into profiles (device_id, name, contact, chapter)
  values (p_device, trim(p_name), nullif(trim(p_contact), ''), p_chapter)
  on conflict (device_id) do update set name = excluded.name, contact = excluded.contact, chapter = excluded.chapter
  returning public_id into pid;
  return pid;
end $$;

drop function public.my_matches(uuid);
create or replace function public.my_matches(p_device uuid)
returns table (public_id uuid, name text, chapter text, overlap int, pct int, i_waved boolean, mutual boolean, contact text)
language sql security definer set search_path = public as $$
  with scored as (
    select b.device_id,
           count(*)::int as overlap,
           round(100.0 * count(*) filter (where a.flag = b.flag) / count(*))::int as pct
    from votes a
    join votes b on b.dilemma_id = a.dilemma_id and b.device_id <> a.device_id and b.flag is not null
    where a.device_id = p_device and a.flag is not null
    group by b.device_id
    having count(*) >= 4
  ), w as (
    select s.*,
      exists (select 1 from waves x where x.from_device = p_device and x.to_device = s.device_id) as i_waved,
      exists (select 1 from waves x where x.from_device = s.device_id and x.to_device = p_device) as they_waved
    from scored s
  )
  select p.public_id, p.name, p.chapter, w.overlap, w.pct, w.i_waved,
         (w.i_waved and w.they_waved) as mutual,
         case when w.i_waved and w.they_waved then p.contact end as contact
  from w join profiles p on p.device_id = w.device_id
  order by w.pct desc, w.overlap desc
  limit 5;
$$;

update public.dilemmas set chapter = case
  when body like '%soft-launched%' then 'heartbroken'
  when body like '%lease%' then 'new'
  when body like '%Netflix%' then 'falling'
  when body like '%Jersey City%' then 'falling'
  when body like '%Google Calendar%' then 'starting-over'
  when body like '%landlord%' then 'falling'
  when body like '%bad at texting%' then 'heartbroken'
  when body like '%Venmo%' then 'grinding'
  when body like '%from the app%' then 'falling'
  when body like '%runway%' then 'grinding' end
where starter;

insert into public.dilemmas (body, starter, chapter, created_at) values
  ('My roommate wants to renew. I want to live alone but I can''t afford it without her.', true, 'settled', now() - interval '1 minute'),
  ('Moved here for him. We broke up in month two. I''m staying anyway.', true, 'starting-over', now() - interval '2 minutes'),
  ('I''ve been here four months and my only friends are my coworkers.', true, 'new', now() - interval '3 minutes'),
  ('She wants to move to the suburbs in two years. I just got here.', true, 'new', now() - interval '4 minutes');
