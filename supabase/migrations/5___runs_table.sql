/*
 * The runs table: every press of Run.
 *   start_run   makes fresh codes and hands them to the browser, which runs the program at once
 *   finish_run  gets every guess the program made, replays them against the codes and decides
 * So a run costs two requests however many guesses it makes, and wifi can't make a good program fail. The
 * browser does hold the codes while the program runs, but they are new on every Run, so seeing them is no help
 * next time.
 */
create table public.runs (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references public.players on delete cascade,
  room        smallint not null,
  program     text not null check (char_length(program) <= 20000),   -- also the student's saved work
  codes       text[] not null,                    -- one per lock
  started_at  timestamptz not null default now(),
  finished_at timestamptz,                        -- null if the browser never reported back (stopped, closed)
  tries       integer,
  opened      boolean,
  check ((finished_at is null) = (opened is null) and (finished_at is null) = (tries is null))
);
create index on public.runs (player_id, room, started_at desc);

alter table public.runs enable row level security;
revoke all on public.runs from anon, authenticated;

/* Returns { id, spec }: the room's RunSpec with this run's codes in it, ready for the engine. */
create function public.start_run(event_id uuid, room integer, program text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_player public.players;
  v_event public.events;
  v_spec jsonb;
  v_before smallint;
  v_codes text[];
  v_run uuid;
begin
  select * into v_event from public.events e where e.id = start_run.event_id;
  select * into v_player from public.players p where p.event_id = start_run.event_id and p.user_id = auth.uid();
  if not found then
    raise exception 'You are not in this event.';
  end if;
  if v_event.started_at is null then
    raise exception 'The event hasn''t started yet.';
  end if;
  if v_event.ends_at <= now() then
    raise exception 'This event has ended.';
  end if;
  if char_length(start_run.program) > 20000 then
    raise exception 'Your program is too long.';
  end if;

  select r.spec into v_spec from public.rooms r where r.event_id = v_event.id and r.number = start_run.room;
  if not found then
    raise exception 'No such room.';
  end if;
  select max(r.number) into v_before from public.rooms r where r.event_id = v_event.id and r.number < start_run.room;
  if v_before is not null and not exists (
    select 1 from public.solves s where s.team_id = v_player.team_id and s.room = v_before
  ) then
    raise exception 'Open the room before it first.';
  end if;

  select array_agg(private.new_code(l.lock) order by l.n) into v_codes
  from jsonb_array_elements(v_spec -> 'locks') with ordinality l (lock, n);
  insert into public.runs (player_id, room, program, codes)
  values (v_player.id, start_run.room, start_run.program, v_codes)
  returning id into v_run;

  return jsonb_build_object('id', v_run, 'spec', jsonb_set(v_spec, '{locks}', (
    select jsonb_agg(
      l.lock || jsonb_build_object('secret', jsonb_build_object('kind', 'pool', 'pool', jsonb_build_array(v_codes[l.n])))
      order by l.n)
    from jsonb_array_elements(v_spec -> 'locks') with ordinality l (lock, n)
  )));
end $$;

/*
 * Which try opened the lock (from 1), or null. The same rule as the engine (src/lib/heist/prelude.ts):
 * one guess with every place right, or, when places stay lit (sticky), every place right at some point.
 */
create function private.opened_at(code text, guesses jsonb, sticky boolean) returns integer
language sql immutable set search_path = '' as $$
  with guess as (
    select g.text, g.try from jsonb_array_elements_text(opened_at.guesses) with ordinality g (text, try)
  ),
  place as (
    select min(guess.try) as lit
    from guess, generate_series(1, char_length(opened_at.code)) i
    where opened_at.sticky and substr(guess.text, i, 1) = substr(opened_at.code, i, 1)
    group by i
  )
  select (case
    when not opened_at.sticky then (select min(guess.try) from guess where guess.text = opened_at.code)
    when (select count(*) from place) = char_length(opened_at.code) then (select max(place.lit) from place)
  end)::integer
$$;

/*
 * `guesses`: one list per lock, each guess in the order it was made. Returns { opened, tries, points }, where
 * points is what this run earned the team (0 if a teammate was first). Asking again gives the same answer, so
 * the browser can resend after a lost connection.
 */
create function public.finish_run(run_id uuid, guesses jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_run public.runs;
  v_player public.players;
  v_room public.rooms;
  v_opened boolean;
  v_tries integer;
begin
  select r.* into v_run
  from public.runs r join public.players p on p.id = r.player_id
  where r.id = finish_run.run_id and p.user_id = auth.uid()
  for update of r;
  if not found then
    raise exception 'No such run.';
  end if;

  if v_run.finished_at is null then
    select * into v_player from public.players p where p.id = v_run.player_id;
    -- a run started in time still counts if its result arrives a moment late
    if (select e.ends_at from public.events e where e.id = v_player.event_id) < now() - interval '30 seconds' then
      raise exception 'This event has ended.';
    end if;
    select * into v_room from public.rooms r where r.event_id = v_player.event_id and r.number = v_run.room;

    -- open = every lock opened, within its tries
    select bool_and(coalesce(o.try <= coalesce((l.lock ->> 'maxTries')::integer, o.try), false)),
           coalesce(sum(jsonb_array_length(finish_run.guesses -> (l.n::integer - 1))), 0)
    into v_opened, v_tries
    from jsonb_array_elements(v_room.spec -> 'locks') with ordinality l (lock, n),
         private.opened_at(v_run.codes[l.n], finish_run.guesses -> (l.n::integer - 1), (v_room.spec ->> 'sticky')::boolean) o (try);

    update public.runs r set finished_at = now(), opened = v_opened, tries = v_tries where r.id = v_run.id
    returning * into v_run;
    if v_opened then
      insert into public.solves (team_id, room, event_id, run_id, points)
      values (v_player.team_id, v_run.room, v_player.event_id, v_run.id, v_room.points)
      on conflict (team_id, room) do nothing;
    end if;
  end if;

  return jsonb_build_object('opened', v_run.opened, 'tries', v_run.tries,
    'points', coalesce((select s.points from public.solves s where s.run_id = v_run.id), 0));
end $$;

/* A player's last program in each room: for the host to look at, and for the student after changing laptops. */
create function public.player_programs(player_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_player public.players;
begin
  select * into v_player from public.players p where p.id = player_programs.player_id;
  if v_player.user_id is distinct from auth.uid() then
    perform private.require_host(v_player.event_id);
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'room', r.room, 'program', r.program, 'at', r.started_at, 'opened', coalesce(r.opened, false), 'tries', r.tries, 'runs', r.runs
    ) order by r.room), '[]')
    from (
      select distinct on (r.room) r.*, count(*) over (partition by r.room) as runs
      from public.runs r
      where r.player_id = v_player.id
      order by r.room, r.started_at desc
    ) r
  );
end $$;

revoke execute on all functions in schema private from public;
revoke execute on function
  public.start_run(uuid, integer, text), public.finish_run(uuid, jsonb), public.player_programs(uuid)
  from public, anon;
grant execute on function
  public.start_run(uuid, integer, text), public.finish_run(uuid, jsonb), public.player_programs(uuid)
  to authenticated;
