-- Pigeon Post replaces the earlier dilemma-voting idea.
-- Pin a kind note on a pixel New York, a pigeon carries it off, and one comes back from a stranger.

drop function if exists public.cast_flag(uuid, uuid, text, text);
drop function if exists public.toggle_been_there(uuid, uuid);
drop function if exists public.report_dilemma(uuid, uuid);
drop function if exists public.my_votes(uuid);
drop function if exists public.save_profile(uuid, text, text, text);
drop function if exists public.my_matches(uuid);
drop function if exists public.wave(uuid, uuid);
drop function if exists public.my_type(uuid);
drop function if exists public.room_stats();
drop function if exists public.recount(uuid);
drop table if exists public.archetype_answers, public.archetypes, public.waves, public.profiles,
  public.advice, public.votes, public.dilemmas cascade;

-- Public part of a note: where it sits on the pixel map and how far it has travelled.
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  gx smallint not null check (gx between 0 and 159),
  gy smallint not null check (gy between 0 and 159),
  place text not null check (char_length(place) between 1 and 40),
  tag text not null check (tag in ('new', 'heartbroken', 'grinding', 'lonely', 'falling', 'starting-over')),
  delivered int not null default 0,
  thanks int not null default 0,
  reports int not null default 0,
  starter boolean not null default false,
  created_at timestamptz not null default now()
);

-- The words themselves are private: you only get them from a pigeon.
create table public.note_bodies (
  note_id uuid primary key references public.notes on delete cascade,
  body text not null check (char_length(body) between 4 and 160)
);
create table public.note_owners (
  note_id uuid primary key references public.notes on delete cascade,
  device_id uuid not null
);
create index on public.note_owners (device_id);
create table public.deliveries (
  note_id uuid not null references public.notes on delete cascade,
  device_id uuid not null,
  thanked boolean not null default false,
  reported boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (note_id, device_id)
);

alter table public.notes enable row level security;
alter table public.note_bodies enable row level security;
alter table public.note_owners enable row level security;
alter table public.deliveries enable row level security;
create policy "see the lights" on public.notes for select using (reports < 3);

create or replace function public.send_note(p_device uuid, p_gx int, p_gy int, p_place text, p_body text, p_tag text)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if (select count(*) from note_owners where device_id = p_device) >= 25 then
    raise exception 'your pigeon is tired';
  end if;
  insert into notes (gx, gy, place, tag) values (p_gx, p_gy, left(trim(p_place), 40), p_tag) returning id into nid;
  insert into note_bodies (note_id, body) values (nid, trim(p_body));
  insert into note_owners (note_id, device_id) values (nid, p_device);
  return nid;
end $$;

-- A pigeon brings back one note you have not read, written for someone like you. You must have sent one first.
create or replace function public.fetch_note(p_device uuid, p_tag text)
returns table (id uuid, gx smallint, gy smallint, place text, tag text, body text, starter boolean, thanks int)
language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not exists (select 1 from note_owners o where o.device_id = p_device) then
    raise exception 'send a note first';
  end if;
  select n.id into nid
  from notes n
  where n.reports < 3
    and not exists (select 1 from note_owners o where o.note_id = n.id and o.device_id = p_device)
    and not exists (select 1 from deliveries d where d.note_id = n.id and d.device_id = p_device)
  order by (n.tag = p_tag) desc, n.starter asc, n.delivered asc, random()
  limit 1;
  if nid is null then return; end if;
  insert into deliveries (note_id, device_id) values (nid, p_device) on conflict do nothing;
  update notes set delivered = delivered + 1 where notes.id = nid;
  return query select n.id, n.gx, n.gy, n.place, n.tag, b.body, n.starter, n.thanks
               from notes n join note_bodies b on b.note_id = n.id where n.id = nid;
end $$;

-- Tap a lit window to read it. Also only after you have sent one.
create or replace function public.open_note(p_device uuid, p_note uuid)
returns table (id uuid, gx smallint, gy smallint, place text, tag text, body text, starter boolean, thanks int, mine boolean)
language plpgsql security definer set search_path = public as $$
declare is_mine boolean;
begin
  if not exists (select 1 from note_owners o where o.device_id = p_device) then
    raise exception 'send a note first';
  end if;
  is_mine := exists (select 1 from note_owners o where o.note_id = p_note and o.device_id = p_device);
  if not is_mine then
    insert into deliveries (note_id, device_id) values (p_note, p_device) on conflict do nothing;
    if found then update notes set delivered = delivered + 1 where notes.id = p_note; end if;
  end if;
  return query select n.id, n.gx, n.gy, n.place, n.tag, b.body, n.starter, n.thanks, is_mine
               from notes n join note_bodies b on b.note_id = n.id where n.id = p_note and n.reports < 3;
end $$;

create or replace function public.thank_note(p_device uuid, p_note uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update deliveries set thanked = true where note_id = p_note and device_id = p_device and not thanked;
  if found then update notes set thanks = thanks + 1 where id = p_note; end if;
end $$;

create or replace function public.report_note(p_device uuid, p_note uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update deliveries set reported = true where note_id = p_note and device_id = p_device and not reported;
  if found then update notes set reports = reports + 1 where id = p_note; end if;
end $$;

create or replace function public.my_mail(p_device uuid) returns json
language sql security definer set search_path = public as $$
  select json_build_object(
    'mine', coalesce((select json_agg(json_build_object('id', n.id, 'place', n.place, 'delivered', n.delivered, 'thanks', n.thanks, 'body', b.body) order by n.created_at desc)
                      from note_owners o join notes n on n.id = o.note_id join note_bodies b on b.note_id = n.id
                      where o.device_id = p_device), '[]'::json),
    'opened', coalesce((select json_agg(d.note_id) from deliveries d where d.device_id = p_device), '[]'::json),
    'thanked', coalesce((select json_agg(d.note_id) from deliveries d where d.device_id = p_device and d.thanked), '[]'::json));
$$;

create or replace function public.city_stats() returns json
language sql security definer set search_path = public as $$
  select json_build_object(
    'notes', (select count(*) from notes where reports < 3 and not starter),
    'flights', (select coalesce(sum(delivered), 0) from notes),
    'thanks', (select coalesce(sum(thanks), 0) from notes));
$$;

alter publication supabase_realtime add table public.notes;
