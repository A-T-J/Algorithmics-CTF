/*
 * For a database that was set up before 27 December 2026, 10:00: run supabase/migrations/8 and 9 first, then this once.
 * A new database doesn't need it, supabase/migrations/ already says the same. Running it twice does no harm.
 *
 * event_state also tells where the team's AlgoBot is, and each room says who opened it.
 */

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
    left join public.solves s on s.team_id = rooms_json.team_id and s.room = r.number
    left join public.runs u on u.id = s.run_id
    left join public.players p on p.id = u.player_id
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
    'board', private.board_json(v_event.id)
  );
end $$;
