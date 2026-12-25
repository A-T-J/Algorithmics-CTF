/*
 * The teams table: who plays together. In a solo event every player gets a team of one with no name.
 * Teams come and go with their players: join_event makes them, and the last one to leave takes the team along
 * (4___players_table.sql).
 */
create table public.teams (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events on delete cascade,
  name       text check (char_length(name) between 2 and 18),
  created_at timestamptz not null default now(),
  unique (id, event_id)                           -- lets players and solves prove they're in the same event
);
create unique index teams_name_key on public.teams (event_id, lower(name));   -- names ignore case; nulls never clash

alter table public.teams enable row level security;
revoke all on public.teams from anon, authenticated;
