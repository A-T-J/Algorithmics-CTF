/* The events table: one class playing together. Students join while it waits; the host starts it and the clock runs. */
create table public.events (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^(S1|L2)-[A-HJKMNP-Z2-9]{4}$'),   -- what the teacher projects
  host_id    uuid not null references auth.users on delete cascade,
  track      text not null check (track in ('S1', 'L2')),                            -- Senior 1 or Level 2
  team_size  smallint not null check (team_size between 1 and 4),                    -- 1 = solo
  minutes    smallint not null check (minutes between 5 and 600),
  created_at timestamptz not null default now(),
  started_at timestamptz,                         -- null while students are joining
  ends_at    timestamptz,                         -- started_at + minutes, or when the host ended it
  check ((started_at is null) = (ends_at is null))
);
create index on public.events (host_id);

alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;

create trigger events_announce after update on public.events for each row execute function private.announce();

/* An event as the browser sees it. */
create function private.event_json(e public.events) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', e.id, 'code', e.code, 'track', e.track, 'teamSize', e.team_size, 'minutes', e.minutes,
    'createdAt', e.created_at, 'startedAt', e.started_at, 'endsAt', e.ends_at,
    'secondsLeft', case when e.ends_at is not null then greatest(0, ceil(extract(epoch from e.ends_at - now())))::integer end
  )
$$;

/* ---------- the host ---------- */

/* `rooms`: [{ number, name, brief, starter, points, spec }], see 2___rooms_table.sql. */
create function public.create_event(track text, team_size integer, minutes integer, rooms jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  chars constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   -- no look-alikes 0/O/1/I/L
  v_event public.events;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in with a teacher account to host.';
  end if;
  if create_event.track is null or create_event.track not in ('S1', 'L2') then
    raise exception 'Pick a group.';
  end if;
  if create_event.team_size is null or create_event.team_size not between 1 and 4 then
    raise exception 'Players must be solo or teams of 2 to 4.';
  end if;
  if create_event.minutes is null or create_event.minutes not between 5 and 600 then
    raise exception 'Enter a number of minutes, 5 to 600.';
  end if;

  while v_event.id is null loop                   -- until a code is free
    insert into public.events (code, host_id, track, team_size, minutes)
    select create_event.track || '-' || string_agg(substr(chars, 1 + floor(random() * char_length(chars))::integer, 1), ''),
           auth.uid(), create_event.track, create_event.team_size, create_event.minutes
    from generate_series(1, 4)
    on conflict (code) do nothing
    returning * into v_event;
  end loop;

  perform private.add_rooms(v_event.id, create_event.rooms);
  return private.event_json(v_event);
end $$;

create function public.start_event(event_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_host(start_event.event_id);
  update public.events e
  set started_at = now(), ends_at = now() + make_interval(mins => e.minutes)
  where e.id = start_event.event_id and e.started_at is null;          -- pressing it twice keeps the first clock
  return (select private.event_json(e) from public.events e where e.id = start_event.event_id);
end $$;

create function public.end_event(event_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_host(end_event.event_id);
  update public.events e
  set started_at = coalesce(e.started_at, now()), ends_at = now()
  where e.id = end_event.event_id and (e.ends_at is null or e.ends_at > now());
  return (select private.event_json(e) from public.events e where e.id = end_event.event_id);
end $$;

/* The events I host, newest first, each with its number of players. */
create function public.hosted_events() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return (
    select coalesce(jsonb_agg(
      private.event_json(e) || jsonb_build_object('players', (select count(*) from public.players p where p.event_id = e.id))
      order by e.created_at desc), '[]')
    from public.events e
    where e.host_id = auth.uid()
  );
end $$;

/* ---------- everyone ---------- */

/* The join screen's lookup: null for an unknown or ended event. */
create function public.find_event(code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.event_json(e)
  from public.events e
  where e.code = private.normalize_code(find_event.code) and (e.ends_at is null or e.ends_at > now())
$$;

/* Everything a screen shows about an event, in one go: the event, me, the rooms and the scoreboard. */
create function public.event_state(event_id uuid) returns jsonb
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
    'board', private.board_json(v_event.id)
  );
end $$;

revoke execute on all functions in schema private from public;
revoke execute on function
  public.create_event(text, integer, integer, jsonb), public.start_event(uuid), public.end_event(uuid),
  public.hosted_events(), public.find_event(text), public.event_state(uuid)
  from public, anon;
grant execute on function
  public.create_event(text, integer, integer, jsonb), public.start_event(uuid), public.end_event(uuid),
  public.hosted_events(), public.find_event(text), public.event_state(uuid)
  to authenticated;
