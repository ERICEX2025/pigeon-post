-- Matching: find the person in the room who judges dilemmas the way you do.

create table public.profiles (
  device_id uuid primary key,
  public_id uuid not null unique default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 24),
  contact text check (char_length(contact) <= 60),
  created_at timestamptz not null default now()
);

create table public.waves (
  from_device uuid not null references public.profiles (device_id) on delete cascade,
  to_device uuid not null references public.profiles (device_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_device, to_device)
);

-- Dating types: fixed answer sheets for the starter dilemmas, so you get a result even alone.
create table public.archetypes (
  id int primary key,
  name text not null,
  blurb text not null
);
create table public.archetype_answers (
  archetype_id int not null references public.archetypes on delete cascade,
  dilemma_id uuid not null references public.dilemmas on delete cascade,
  flag text not null check (flag in ('red', 'green')),
  primary key (archetype_id, dilemma_id)
);

alter table public.profiles enable row level security;
alter table public.waves enable row level security;
alter table public.archetypes enable row level security;
alter table public.archetype_answers enable row level security;
-- No policies: device ids and contacts stay private, only the functions below read them.

create or replace function public.save_profile(p_device uuid, p_name text, p_contact text) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  insert into profiles (device_id, name, contact) values (p_device, trim(p_name), nullif(trim(p_contact), ''))
  on conflict (device_id) do update set name = excluded.name, contact = excluded.contact
  returning public_id into pid;
  return pid;
end $$;

create or replace function public.my_matches(p_device uuid)
returns table (public_id uuid, name text, overlap int, pct int, i_waved boolean, mutual boolean, contact text)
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
  )
  select p.public_id, p.name, s.overlap, s.pct,
         exists (select 1 from waves w where w.from_device = p_device and w.to_device = p.device_id) as i_waved,
         (exists (select 1 from waves w where w.from_device = p_device and w.to_device = p.device_id)
          and exists (select 1 from waves w where w.from_device = p.device_id and w.to_device = p_device)) as mutual,
         case when exists (select 1 from waves w where w.from_device = p_device and w.to_device = p.device_id)
               and exists (select 1 from waves w where w.from_device = p.device_id and w.to_device = p_device)
              then p.contact end as contact
  from scored s join profiles p on p.device_id = s.device_id
  order by s.pct desc, s.overlap desc
  limit 5;
$$;

create or replace function public.wave(p_device uuid, p_target uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare target uuid;
begin
  select device_id into target from profiles where public_id = p_target;
  if target is null or target = p_device then return false; end if;
  if not exists (select 1 from profiles where device_id = p_device) then
    raise exception 'add your name first';
  end if;
  insert into waves (from_device, to_device) values (p_device, target) on conflict do nothing;
  return exists (select 1 from waves where from_device = target and to_device = p_device);
end $$;

create or replace function public.my_type(p_device uuid)
returns table (name text, blurb text, pct int, overlap int)
language sql security definer set search_path = public as $$
  select t.name, t.blurb,
         round(100.0 * count(*) filter (where v.flag = a.flag) / count(*))::int as pct,
         count(*)::int as overlap
  from votes v
  join archetype_answers a on a.dilemma_id = v.dilemma_id
  join archetypes t on t.id = a.archetype_id
  where v.device_id = p_device and v.flag is not null
  group by t.id, t.name, t.blurb
  having count(*) >= 4
  order by 3 desc, t.id
  limit 1;
$$;

create or replace function public.room_stats() returns json
language sql security definer set search_path = public as $$
  select json_build_object(
    'voters', (select count(distinct device_id) from votes where flag is not null),
    'votes', (select count(*) from votes where flag is not null),
    'matches', (select count(*) from waves a join waves b
                on a.from_device = b.to_device and a.to_device = b.from_device
                where a.from_device < b.from_device));
$$;

insert into public.archetypes (id, name, blurb) values
  (1, 'The Hopeless Romantic', 'You see effort where others see alarm bells.'),
  (2, 'The Skeptic', 'Everything is a red flag until proven otherwise.'),
  (3, 'The Chill One', 'Low drama, low demands, do not make it weird.'),
  (4, 'The Planner', 'Intentions, logistics and a shared calendar by date two.');

insert into public.archetype_answers (archetype_id, dilemma_id, flag)
select t.id, d.id, case substr(t.sheet, k.pos, 1) when 'g' then 'green' else 'red' end
from (values (1, 'rggrggrrgg'), (2, 'rrrrrrrgrr'), (3, 'rrggrggggg'), (4, 'rgrrggrgrr')) as t (id, sheet)
cross join (values
  (1, '%soft-launched%'), (2, '%lease%'), (3, '%Netflix%'), (4, '%Jersey City%'), (5, '%Google Calendar%'),
  (6, '%landlord%'), (7, '%bad at texting%'), (8, '%Venmo%'), (9, '%from the app%'), (10, '%runway%')
) as k (pos, pat)
join public.dilemmas d on d.starter and d.body like k.pat;
