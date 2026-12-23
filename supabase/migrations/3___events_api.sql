/*
 * ALGO HEIST: hosting and joining events.
 *
 * Teachers (real accounts) create, start and end events. Students (anonymous sign-ins) look an
 * event up by its code, then join it. Clients never write these tables directly.
 */

/* 's1 7kq4', 'S17KQ4' and 'S1-7KQ4' all become 'S1-7KQ4' */
create function private.normalize_code(code text) returns text
language sql immutable set search_path = '' as $$
  select case
    when char_length(c.s) = 6 then substr(c.s, 1, 2) || '-' || substr(c.s, 3)
    else c.s
  end
  from (select regexp_replace(upper(normalize_code.code), '[[:space:]-]', '', 'g') as s) c
$$;

create function public.create_event(track public.track, team_size integer, minutes integer)
returns public.events
language plpgsql security definer set search_path = '' as $$
declare
  chars constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  prefix text;
  suffix text;
  ev public.events;
begin
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) or auth.uid() is null then
    raise exception 'Sign in with a teacher account to host.';
  end if;
  if create_event.team_size is null or create_event.team_size not between 1 and 4 then
    raise exception 'Players must be solo or teams of 2 to 4.';
  end if;
  if create_event.minutes is null or create_event.minutes not between 5 and 600 then
    raise exception 'Enter a number of minutes, 5 to 600.';
  end if;

  prefix := case create_event.track when 'senior_1' then 'S1' else 'L2' end;

  loop
    suffix := '';
    for i in 1..4 loop
      suffix := suffix || substr(chars, 1 + floor(random() * char_length(chars))::integer, 1);
    end loop;

    begin
      insert into public.events (code, host_id, track, team_size, minutes)
      values (prefix || '-' || suffix, auth.uid(), create_event.track, create_event.team_size, create_event.minutes)
      returning * into ev;
      return ev;
    exception when unique_violation then
      null; -- that code is taken, draw another
    end;
  end loop;
end $$;

create function public.start_event(event_id uuid) returns public.events
language plpgsql security definer set search_path = '' as $$
declare
  ev public.events;
begin
  select * into ev from public.events e
  where e.id = start_event.event_id and e.host_id = auth.uid()
  for update;
  if not found then
    raise exception 'Only the host can do that.';
  end if;

  if ev.started_at is null then
    update public.events e
    set started_at = now(), ends_at = now() + make_interval(mins => ev.minutes)
    where e.id = ev.id
    returning * into ev;
  end if;
  return ev;
end $$;

create function public.end_event(event_id uuid) returns public.events
language plpgsql security definer set search_path = '' as $$
declare
  ev public.events;
begin
  select * into ev from public.events e
  where e.id = end_event.event_id and e.host_id = auth.uid()
  for update;
  if not found then
    raise exception 'Only the host can do that.';
  end if;

  if ev.started_at is null then
    update public.events e
    set started_at = now(), ends_at = now()
    where e.id = ev.id
    returning * into ev;
  elsif ev.ends_at > now() then
    update public.events e
    set ends_at = now()
    where e.id = ev.id
    returning * into ev;
  end if;
  return ev;
end $$;

/* The join screen's lookup: nothing comes back for an unknown or ended event. */
create function public.find_event(code text)
returns table (code text, track public.track, team_size smallint, minutes smallint, started_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.code, e.track, e.team_size, e.minutes, e.started_at, e.ends_at
  from public.events e
  where e.code = private.normalize_code(find_event.code)
    and (e.ends_at is null or e.ends_at > now())
$$;

/* Who is already in this team, for the "You're joining omar and lina." hint. */
create function public.team_members(code text, team text) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_agg(p.name order by p.joined_at, p.id)
  from public.events e
  join public.teams t on t.event_id = e.id
  join public.players p on p.team_id = t.id
  where e.code = private.normalize_code(team_members.code)
    and (e.ends_at is null or e.ends_at > now())
    and lower(t.name) = lower(btrim(team_members.team))
$$;

create function public.join_event(code text, name text, team text default null) returns public.players
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  ev public.events;
  pl public.players;
  v_name text := btrim(join_event.name);
  v_team text := btrim(join_event.team);
  v_team_id uuid;
begin
  select * into ev from public.events e where e.code = private.normalize_code(join_event.code);
  if not found then
    raise exception 'No event with that code.';
  end if;
  if ev.ends_at <= now() then
    raise exception 'This event has ended.';
  end if;

  -- a refresh or a second tab: hand back the same player
  select * into pl from public.players p where p.event_id = ev.id and p.user_id = auth.uid();
  if found then
    return pl;
  end if;

  if v_name is null or char_length(v_name) not between 2 and 16 then
    raise exception 'Enter your name.';
  end if;
  if exists (select 1 from public.players p where p.event_id = ev.id and lower(p.name) = lower(v_name)) then
    raise exception 'That name is taken in this event.';
  end if;

  if ev.team_size = 1 then
    insert into public.teams (event_id) values (ev.id) returning id into v_team_id;
  else
    if v_team is null or char_length(v_team) not between 2 and 18 then
      raise exception 'Enter a team name.';
    end if;

    insert into public.teams (event_id, name) values (ev.id, v_team)
    on conflict (event_id, lower(name)) do nothing;

    -- the row lock makes two students joining the last seat take turns
    select t.id into v_team_id from public.teams t
    where t.event_id = ev.id and lower(t.name) = lower(v_team)
    for update;

    if (select count(*) from public.players p where p.team_id = v_team_id) >= ev.team_size then
      raise exception 'That team is full.';
    end if;
  end if;

  insert into public.players (event_id, team_id, user_id, name)
  values (ev.id, v_team_id, auth.uid(), v_name)
  returning * into pl;
  return pl;
end $$;

revoke execute on function private.normalize_code(text) from public, anon;

revoke execute on function public.create_event(public.track, integer, integer) from public, anon;
revoke execute on function public.start_event(uuid) from public, anon;
revoke execute on function public.end_event(uuid) from public, anon;
revoke execute on function public.find_event(text) from public, anon;
revoke execute on function public.team_members(text, text) from public, anon;
revoke execute on function public.join_event(text, text, text) from public, anon;

grant execute on function public.create_event(public.track, integer, integer) to authenticated;
grant execute on function public.start_event(uuid) to authenticated;
grant execute on function public.end_event(uuid) to authenticated;
grant execute on function public.find_event(text) to authenticated;
grant execute on function public.team_members(text, text) to authenticated;
grant execute on function public.join_event(text, text, text) to authenticated;
