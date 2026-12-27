/*
 * The solves table: a team opened a room. Only the first time counts; the scoreboard adds these up. The alarm shuts
 * the door again, but takes no points.
 */
create table public.solves (
  team_id   uuid not null,
  room      smallint not null,
  event_id  uuid not null,
  run_id    uuid unique references public.runs on delete set null,   -- the run that earned the points
  points    integer not null,
  solved_at timestamptz not null default now(),
  open      boolean not null default true,        -- the door is open now
  by_id     uuid references public.players on delete set null,        -- who opened it, the last time
  primary key (team_id, room),
  foreign key (team_id, event_id) references public.teams (id, event_id) on delete cascade,
  foreign key (event_id, room) references public.rooms (event_id, number) on delete cascade
);
create index on public.solves (event_id, room);
create index on public.solves (by_id);

alter table public.solves enable row level security;
revoke all on public.solves from anon, authenticated;

create trigger solves_announce after insert on public.solves for each row execute function private.announce();
create trigger solves_announce_again after update of open on public.solves for each row
  when (new.open and not old.open) execute function private.announce();

/* A team can go to this room: it is the first one, or the lock before it is open. */
create function private.way_open(team_id uuid, event_id uuid, room integer) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((
    select exists (select 1 from public.solves s where s.team_id = way_open.team_id and s.room = r.number and s.open)
    from public.rooms r
    where r.event_id = way_open.event_id and r.number < way_open.room
    order by r.number desc limit 1
  ), true)
$$;

/*
 * The scoreboard, best first: most points, then who got there earlier. Before the start it is the list of who
 * is in. A solo player's team goes by the player's name.
 */
create function private.board_json(event_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  with member as (
    select p.team_id, jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.joined_at, p.id) as players
    from public.players p
    where p.event_id = board_json.event_id
    group by p.team_id
  ),
  score as (
    select s.team_id, sum(s.points)::integer as points, jsonb_agg(s.room order by s.room) as rooms, max(s.solved_at) as last_at
    from public.solves s
    where s.event_id = board_json.event_id
    group by s.team_id
  ),
  board as (
    select t.id, t.created_at, coalesce(t.name, m.players #>> '{0,name}') as name, m.players,
           coalesce(s.points, 0) as points, coalesce(s.rooms, '[]') as rooms,
           rank() over (order by coalesce(s.points, 0) desc, s.last_at) as rank
    from public.teams t
    join member m on m.team_id = t.id
    left join score s on s.team_id = t.id
    where t.event_id = board_json.event_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'rank', b.rank, 'teamId', b.id, 'name', b.name, 'players', b.players, 'points', b.points, 'opened', b.rooms
  ) order by b.rank, b.created_at, b.id), '[]')
  from board b
$$;

revoke execute on all functions in schema private from public;
