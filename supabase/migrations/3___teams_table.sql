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
  alarms     integer not null default 0,          -- how often their alarm went off; only goes up, so late news can't undo newer
  alarm_by   text,                                -- the name of the player who set it off last
  unique (id, event_id)                           -- lets players and solves prove they're in the same event
);
create unique index teams_name_key on public.teams (event_id, lower(name));   -- names ignore case; nulls never clash

alter table public.teams enable row level security;
revoke all on public.teams from anon, authenticated;

/* { count, by }: how often the team's alarm went off, and who set it off last. */
create function private.alarm_json(team_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  return (select jsonb_build_object('count', t.alarms, 'by', t.alarm_by) from public.teams t where t.id = alarm_json.team_id);
end $$;

/*
 * The alarm: every lock of the team shuts (the points stay), and AlgoBot is back in the first room, not connected.
 * If he is there already, he stays as he is. Everyone in the team hears it at once, unless it changed nothing.
 */
create function private.set_off_alarm(team_id uuid, player_id uuid) returns void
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
