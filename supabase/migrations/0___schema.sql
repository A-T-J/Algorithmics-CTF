/*
 * ALGO HEIST: events, teams, players, the four locks, and scores.
 *
 * Clients only READ these tables, under row-level security (see ..._security.sql). Every write goes
 * through the functions in ..._events_api.sql and ..._locks_api.sql, so nobody can hand themselves
 * points. Lock combinations live in the `private` schema, which the API never exposes.
 *
 * Teachers sign in with a real account and host; students sign in anonymously and join with a code.
 */

create schema if not exists private;

create type public.track as enum ('senior_1', 'level_2');

/* One class playing together. Students join while it waits; the host starts it and the clock runs. */
create table public.events (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^(S1|L2)-[A-HJKMNP-Z2-9]{4}$'),   -- what the teacher projects
  host_id    uuid not null references auth.users on delete cascade,
  track      public.track not null,
  team_size  smallint not null default 1 check (team_size between 1 and 4),          -- 1 = solo
  minutes    smallint not null check (minutes between 5 and 600),
  created_at timestamptz not null default now(),
  started_at timestamptz,                         -- null while students are joining
  ends_at    timestamptz,                         -- started_at + minutes, or when the host ended it
  check ((started_at is null) = (ends_at is null))
);
create index on public.events (host_id);

/* Who plays together. In a solo event every player gets a team of one with no name. */
create table public.teams (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events on delete cascade,
  name       text check (char_length(name) between 2 and 18),
  created_at timestamptz not null default now(),
  unique (id, event_id)                           -- lets players and solves prove they're in the same event
);
create unique index teams_name_key on public.teams (event_id, lower(name));   -- names ignore case; nulls never clash

create table public.players (
  id        uuid primary key default gen_random_uuid(),
  event_id  uuid not null references public.events on delete cascade,
  team_id   uuid not null,
  user_id   uuid not null references auth.users on delete cascade,
  name      text not null check (char_length(name) between 2 and 16),
  joined_at timestamptz not null default now(),
  unique (event_id, user_id),
  foreign key (team_id, event_id) references public.teams (id, event_id) on delete cascade
);
create unique index players_name_key on public.players (event_id, lower(name));   -- the scoreboard must tell them apart
create index on public.players (team_id);
create index on public.players (user_id);

/*
 * The four rooms per track. The numbers are placeholders until the real difficulty is set
 * (they mirror src/lib/game/tasks.ts). The alphabet is public: students need it to loop over.
 */
create table public.tasks (
  track     public.track not null,
  number    smallint not null check (number between 1 and 4),
  room      text not null,
  length    smallint not null check (length between 1 and 64),    -- characters per combination
  locks     smallint not null default 1 check (locks between 1 and 20),
  max_tries integer check (max_tries > 0),                        -- the alarm goes off after this many checks
  seconds   integer check (seconds > 0),                          -- time limit per run
  alphabet  text not null check (char_length(alphabet) >= 2),     -- every character a combination can use
  points    integer not null check (points > 0),
  primary key (track, number)
);

/* Rooms whose combination is a sentence (the safe) pick one of these instead of random characters. */
create table private.phrases (
  track  public.track not null,
  number smallint not null,
  phrase text not null,
  foreign key (track, number) references public.tasks on delete cascade
);

/*
 * One run of a student's program against one room. Each run gets fresh combinations, so the
 * tries and time limits can't be dodged by remembering the last run.
 */
create table public.runs (
  id         uuid primary key default gen_random_uuid(),
  player_id  uuid not null references public.players on delete cascade,
  task       smallint not null check (task between 1 and 4),
  started_at timestamptz not null default now(),
  deadline   timestamptz,                         -- started_at + the room's time limit, if it has one
  tries      integer not null default 0,
  ended_at   timestamptz,
  result     text check (result in ('solved', 'alarm', 'timeout', 'stopped')),
  check ((ended_at is null) = (result is null))
);
create index on public.runs (player_id, task);

/* The secret side of a run: one combination per lock (the elevator has one per floor). */
create table private.run_locks (
  run_id      uuid not null references public.runs on delete cascade,
  lock        smallint not null,
  combination text not null,
  opened_at   timestamptz,
  primary key (run_id, lock)
);

/* A team cracked a room. Only the first solve counts; the scoreboard adds these up. */
create table public.solves (
  team_id   uuid not null,
  event_id  uuid not null references public.events on delete cascade,   -- for row-level security and realtime filters
  task      smallint not null check (task between 1 and 4),
  run_id    uuid references public.runs on delete set null,             -- the run that cracked it
  points    integer not null,
  solved_at timestamptz not null default now(),
  primary key (team_id, task),
  foreign key (team_id, event_id) references public.teams (id, event_id) on delete cascade
);
create index on public.solves (event_id);

/* Each student's code per room, so a refresh or another computer in the lab never loses work. */
create table public.drafts (
  player_id  uuid not null references public.players on delete cascade,
  task       smallint not null check (task between 1 and 4),
  code       text not null check (char_length(code) <= 20000),
  updated_at timestamptz not null default now(),
  primary key (player_id, task)
);

create function private.touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger drafts_touch before update on public.drafts for each row execute function private.touch();

-- secure by default: with RLS on and no policy yet, clients see nothing
alter table public.events  enable row level security;
alter table public.teams   enable row level security;
alter table public.players enable row level security;
alter table public.tasks   enable row level security;
alter table public.runs    enable row level security;
alter table public.solves  enable row level security;
alter table public.drafts  enable row level security;
