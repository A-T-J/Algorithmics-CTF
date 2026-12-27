/*
 * Team events: teams of up to 6 players, any number of teams per event, any size up to the limit.
 * The host's choices are solo (1) or team (6); students pick a team from the event's list when they join.
 */

alter table public.events drop constraint if exists events_team_size_check;
update public.events set team_size = 6 where team_size > 1;   -- events made as "teams of 2 to 4" become teams of up to 6
alter table public.events add constraint events_team_size_check check (team_size in (1, 6));

/* create_event: the host picks solo (1) or team (6). */
create or replace function public.create_event(team_size integer, minutes integer, rooms jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  chars constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   -- no look-alikes 0/O/1/I/L
  v_event public.events;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in with a teacher account to host.';
  end if;
  if create_event.team_size is null or create_event.team_size not in (1, 6) then
    raise exception 'Players must be solo or teams of up to 6.';
  end if;
  if create_event.minutes is null or create_event.minutes not between 5 and 600 then
    raise exception 'Enter a number of minutes, 5 to 600.';
  end if;

  while v_event.id is null loop                   -- until a code is free
    insert into public.events (code, host_id, team_size, minutes)
    select string_agg(substr(chars, 1 + floor(random() * char_length(chars))::integer, 1), ''),
           auth.uid(), create_event.team_size, create_event.minutes
    from generate_series(1, 4)
    on conflict (code) do nothing
    returning * into v_event;
  end loop;

  perform private.add_rooms(v_event.id, create_event.rooms);
  return private.event_json(v_event);
end $$;

/*
 * The teams a student can join in an event: those with room for one more, and who is already in each.
 * There is no cap on how many teams an event has.
 */
create function public.event_teams(code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'name', t.name,
    'players', (
      select coalesce(jsonb_agg(p.name order by p.joined_at, p.id), '[]')
      from public.players p where p.team_id = t.id
    )
  ) order by t.created_at, t.id), '[]')
  from public.events e
  join public.teams t on t.event_id = e.id
  where e.code = private.normalize_code(event_teams.code)
    and (e.ends_at is null or e.ends_at > now())
    and e.team_size > 1
    and t.name is not null
    and (select count(*) from public.players p where p.team_id = t.id) < e.team_size
$$;

revoke execute on function public.event_teams(text) from public, anon;
grant execute on function public.event_teams(text) to authenticated;
