-- Red Flag? : anonymous dating dilemmas, the room votes live.

create table public.dilemmas (
  id uuid primary key default gen_random_uuid(),
  body text not null check (char_length(body) between 10 and 200),
  red int not null default 0,
  green int not null default 0,
  been_there int not null default 0,
  reports int not null default 0,
  starter boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.votes (
  dilemma_id uuid not null references public.dilemmas on delete cascade,
  device_id uuid not null,
  flag text check (flag in ('red', 'green')),
  been_there boolean not null default false,
  reported boolean not null default false,
  primary key (dilemma_id, device_id)
);

create table public.advice (
  id uuid primary key default gen_random_uuid(),
  dilemma_id uuid not null references public.dilemmas on delete cascade,
  body text not null check (char_length(body) between 2 and 160),
  created_at timestamptz not null default now()
);

alter table public.dilemmas enable row level security;
alter table public.votes enable row level security;
alter table public.advice enable row level security;

-- Anyone can read dilemmas (unless the room reported them) and advice.
create policy "read dilemmas" on public.dilemmas for select using (reports < 3);
create policy "read advice" on public.advice for select using (true);
-- Anyone can post a dilemma or a line of advice. Counters can only start at zero.
create policy "post dilemma" on public.dilemmas for insert
  with check (red = 0 and green = 0 and been_there = 0 and reports = 0 and starter = false);
create policy "post advice" on public.advice for insert with check (true);
-- Votes are private: only the functions below touch them.

create or replace function public.recount(p_dilemma uuid) returns void
language sql security definer set search_path = public as $$
  update dilemmas d set
    red = (select count(*) from votes v where v.dilemma_id = d.id and v.flag = 'red'),
    green = (select count(*) from votes v where v.dilemma_id = d.id and v.flag = 'green'),
    been_there = (select count(*) from votes v where v.dilemma_id = d.id and v.been_there),
    reports = (select count(*) from votes v where v.dilemma_id = d.id and v.reported)
  where d.id = p_dilemma;
$$;
revoke execute on function public.recount(uuid) from public, anon, authenticated;

create or replace function public.cast_flag(p_dilemma uuid, p_device uuid, p_flag text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_flag not in ('red', 'green') then raise exception 'bad flag'; end if;
  insert into votes (dilemma_id, device_id, flag) values (p_dilemma, p_device, p_flag)
  on conflict (dilemma_id, device_id) do update set flag = excluded.flag;
  perform recount(p_dilemma);
end $$;

create or replace function public.toggle_been_there(p_dilemma uuid, p_device uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into votes (dilemma_id, device_id, been_there) values (p_dilemma, p_device, true)
  on conflict (dilemma_id, device_id) do update set been_there = not votes.been_there;
  perform recount(p_dilemma);
end $$;

create or replace function public.report_dilemma(p_dilemma uuid, p_device uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into votes (dilemma_id, device_id, reported) values (p_dilemma, p_device, true)
  on conflict (dilemma_id, device_id) do update set reported = true;
  perform recount(p_dilemma);
end $$;

create or replace function public.my_votes(p_device uuid)
returns table (dilemma_id uuid, flag text, been_there boolean)
language sql security definer set search_path = public as $$
  select dilemma_id, flag, been_there from votes where device_id = p_device;
$$;

alter publication supabase_realtime add table public.dilemmas;
alter publication supabase_realtime add table public.advice;

insert into public.dilemmas (body, starter) values
  ('He said he''s "not ready to date right now", then soft-launched someone on Instagram a week later.', true),
  ('Third date. She asked to see my lease to check how long I''m staying in the city.', true),
  ('They still share a Netflix profile with their ex. It''s been two years.', true),
  ('He lives in Jersey City and has never once offered to come to Brooklyn.', true),
  ('She made a shared Google Calendar for us after the second date.', true),
  ('He remembered my coffee order, my sister''s name and my landlord''s name after one date.', true),
  ('They said "I''m bad at texting" but they post stories every two hours.', true),
  ('He Venmo-requested me $7.50 for my half of the appetizer.', true),
  ('She introduced me to her friends as "my friend from the app".', true),
  ('He cried on the first date talking about his startup''s runway.', true);
