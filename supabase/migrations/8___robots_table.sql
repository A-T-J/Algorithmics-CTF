/*
 * The robots table: where a team's AlgoBot is, and whether he is connected to the lock there. A team has one, and
 * it has no row until somebody sends him out of the office.
 *
 * It also opens the team's private channel, `team:<team id>`: this file announces the robot on it, and teammates'
 * browsers tell each other where they walk (src/lib/team/link.ts).
 */
create table public.robots (
  team_id   uuid primary key,
  event_id  uuid not null,
  room      smallint not null check (room between 1 and 4),
  connected boolean not null,
  version   integer not null,                     -- goes up with every change, so a late message can't undo a newer one
  by_id     uuid references public.players on delete set null,        -- who did it: "sara disconnected AlgoBot"
  foreign key (team_id, event_id) references public.teams (id, event_id) on delete cascade
);
create index on public.robots (by_id);

alter table public.robots enable row level security;
revoke all on public.robots from anon, authenticated;

/* { room, connected, version, by, byId }, or null while he is still in the office. */
create function private.robot_json(team_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('room', r.room, 'connected', r.connected, 'version', r.version, 'by', p.name, 'byId', p.id)
  from public.robots r left join public.players p on p.id = r.by_id
  where r.team_id = robot_json.team_id
$$;

/*
 * My program moved him, connected him or disconnected him. Everyone in the team hears it at once. If the way to that
 * room is shut, the alarm was faster, and nothing happens. Returns where he is.
 */
create function public.robot_did(event_id uuid, room integer, connected boolean) returns jsonb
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

/* Only the players of a team can listen to its channel, and talk on it. */
create function private.can_play(topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.players p where p.user_id = auth.uid() and 'team:' || p.team_id = can_play.topic)
$$;

create policy team_listen on realtime.messages for select to authenticated
  using (extension = 'broadcast' and private.can_play((select realtime.topic())));
create policy team_talk on realtime.messages for insert to authenticated
  with check (extension = 'broadcast' and private.can_play((select realtime.topic())));

revoke execute on all functions in schema private from public;
grant execute on function private.can_play(text) to authenticated;
revoke execute on function public.robot_did(uuid, integer, boolean) from public, anon;
grant execute on function public.robot_did(uuid, integer, boolean) to authenticated;
