/*
 * For a database that was set up before 27 December 2026, 11:00 (after team_play.sql, if it needs that one): run this
 * once. A new database doesn't need it, supabase/migrations/ already says the same. Running it twice does no harm, and
 * a game that is still on the old version of the page goes on working.
 *
 * The alarm shuts the team's locks and puts AlgoBot back in the first room.
 */
begin;

alter table public.teams add column if not exists alarms integer not null default 0;
alter table public.teams add column if not exists alarm_by text;
alter table public.solves add column if not exists open boolean not null default true;
alter table public.solves add column if not exists by_id uuid references public.players on delete set null;
create index if not exists solves_by_id_idx on public.solves (by_id);
update public.solves s set by_id = r.player_id from public.runs r where r.id = s.run_id and s.by_id is null;

create or replace trigger solves_announce_again after update of open on public.solves for each row
  when (new.open and not old.open) execute function private.announce();

/* from 6___solves_table.sql */
create or replace function private.way_open(team_id uuid, event_id uuid, room integer) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((
    select exists (select 1 from public.solves s where s.team_id = way_open.team_id and s.room = r.number and s.open)
    from public.rooms r
    where r.event_id = way_open.event_id and r.number < way_open.room
    order by r.number desc limit 1
  ), true)
$$;

/* from 3___teams_table.sql */
create or replace function private.alarm_json(team_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (select jsonb_build_object('count', t.alarms, 'by', t.alarm_by) from public.teams t where t.id = alarm_json.team_id);
end $$;

create or replace function private.set_off_alarm(team_id uuid, player_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_first smallint;
begin
  select min(r.number) into v_first
  from public.rooms r join public.teams t on t.event_id = r.event_id
  where t.id = set_off_alarm.team_id;
  if not exists (select 1 from public.solves s where s.team_id = set_off_alarm.team_id and s.open)
     and not exists (select 1 from public.robots r where r.team_id = set_off_alarm.team_id and r.room <> v_first) then
    return;
  end if;

  update public.teams t
  set alarms = t.alarms + 1, alarm_by = (select p.name from public.players p where p.id = set_off_alarm.player_id)
  where t.id = set_off_alarm.team_id;
  update public.solves s set open = false where s.team_id = set_off_alarm.team_id and s.open;
  update public.robots r set room = v_first, connected = false, version = r.version + 1, by_id = set_off_alarm.player_id
  where r.team_id = set_off_alarm.team_id and r.room <> v_first;
  perform realtime.send(
    private.alarm_json(set_off_alarm.team_id) || jsonb_build_object('robot', private.robot_json(set_off_alarm.team_id)),
    'alarm', 'team:' || set_off_alarm.team_id, true);
end $$;

/* from 2___rooms_table.sql */
create or replace function private.rooms_json(event_id uuid, team_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (
    select jsonb_agg(jsonb_build_object(
      'number', r.number, 'name', r.name, 'brief', r.brief, 'starter', r.starter, 'points', r.points,
      'file', r.spec -> 'file',
      'lock', (r.spec -> 'lock') - 'secret',
      'sticky', coalesce((r.spec ->> 'sticky')::boolean, false),
      'words', r.spec -> 'words',
      'opened', s.room is not null,
      'openedBy', p.name
    ) order by r.number)
    from public.rooms r
    left join public.solves s on s.team_id = rooms_json.team_id and s.room = r.number and s.open
    left join public.players p on p.id = s.by_id
    where r.event_id = rooms_json.event_id
  );
end $$;

/* from 1___events_table.sql */
create or replace function public.event_state(event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_event public.events;
  v_host boolean;
  v_team uuid;
  v_me jsonb;
begin
  select * into v_event from public.events e where e.id = event_state.event_id;
  v_host := coalesce(v_event.host_id = auth.uid(), false);

  select p.team_id, jsonb_build_object('id', p.id, 'name', p.name, 'character', p.character, 'teamId', t.id, 'team', t.name)
  into v_team, v_me
  from public.players p join public.teams t on t.id = p.team_id
  where p.event_id = v_event.id and p.user_id = auth.uid();

  if not v_host and v_me is null then
    raise exception 'You are not in this event.';
  end if;
  return jsonb_build_object(
    'event', private.event_json(v_event),
    'host', v_host,
    'me', v_me,
    'rooms', private.rooms_json(v_event.id, v_team),
    'robot', private.robot_json(v_team),
    'alarm', private.alarm_json(v_team),
    'board', private.board_json(v_event.id)
  );
end $$;

/* from 5___runs_table.sql */
create or replace function public.start_run(event_id uuid, room integer, program text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_player public.players;
  v_event public.events;
  v_spec jsonb;
  v_code text;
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
  if not private.way_open(v_player.team_id, v_event.id, start_run.room) then
    raise exception 'Open the room before it first.';
  end if;

  v_code := private.new_code(v_spec -> 'lock');
  insert into public.runs (player_id, room, program, code)
  values (v_player.id, start_run.room, start_run.program, v_code)
  returning id into v_run;

  return jsonb_build_object('id', v_run, 'spec',
    jsonb_set(v_spec, '{lock,secret}', jsonb_build_object('kind', 'pool', 'pool', jsonb_build_array(v_code))));
end $$;

drop function if exists public.finish_run(uuid, jsonb);
create or replace function public.finish_run(run_id uuid, guesses jsonb, alarm boolean default false) returns jsonb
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

    -- open = opened within its tries
    v_opened := coalesce(private.opened_at(v_run.code, finish_run.guesses, (v_room.spec ->> 'sticky')::boolean)
                         <= coalesce((v_room.spec #>> '{lock,maxTries}')::integer, 2147483647), false);
    v_tries := jsonb_array_length(finish_run.guesses);

    update public.runs r set finished_at = now(), opened = v_opened, tries = v_tries where r.id = v_run.id
    returning * into v_run;
    if v_opened then
      insert into public.solves as s (team_id, room, event_id, run_id, points, by_id, open)
      values (v_player.team_id, v_run.room, v_player.event_id, v_run.id, v_room.points, v_player.id,
              private.way_open(v_player.team_id, v_player.event_id, v_run.room))      -- not if the alarm went off meanwhile
      on conflict (team_id, room) do update set open = true, by_id = excluded.by_id   -- the alarm had shut it
      where excluded.open and not s.open;
    elsif finish_run.alarm then
      perform private.set_off_alarm(v_player.team_id, v_player.id);
    end if;
  end if;

  return jsonb_build_object('opened', v_run.opened, 'tries', v_run.tries,
    'points', coalesce((select s.points from public.solves s where s.run_id = v_run.id), 0),
    'alarm', (select private.alarm_json(p.team_id) from public.players p where p.id = v_run.player_id));
end $$;

/* from 8___robots_table.sql */
create or replace function public.robot_did(event_id uuid, room integer, connected boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_player public.players;
  v_robot jsonb;
begin
  select * into v_player from public.players p where p.event_id = robot_did.event_id and p.user_id = auth.uid();
  if not found then
    raise exception 'You are not in this event.';
  end if;
  if not private.way_open(v_player.team_id, v_player.event_id, robot_did.room) then
    return private.robot_json(v_player.team_id);
  end if;
  insert into public.robots as r (team_id, event_id, room, connected, version, by_id)
  values (v_player.team_id, v_player.event_id, robot_did.room, robot_did.connected, 1, v_player.id)
  on conflict (team_id) do update
  set room = excluded.room, connected = excluded.connected, version = r.version + 1, by_id = excluded.by_id;

  v_robot := private.robot_json(v_player.team_id);
  perform realtime.send(v_robot, 'robot', 'team:' || v_player.team_id, true);
  return v_robot;
end $$;

revoke execute on all functions in schema private from public;
grant execute on function private.can_watch(text), private.can_play(text) to authenticated;
revoke execute on function public.finish_run(uuid, jsonb, boolean) from public, anon;
grant execute on function public.finish_run(uuid, jsonb, boolean) to authenticated;

commit;
