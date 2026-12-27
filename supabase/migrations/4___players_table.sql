/*
 * The players table: a student in an event. `user_id` is the browser they play in. It is empty after the host
 * lets them move to another laptop: whoever joins with that name next takes over the player.
 */
create table public.players (
  id        uuid primary key default gen_random_uuid(),
  event_id  uuid not null references public.events on delete cascade,
  team_id   uuid not null,
  user_id   uuid references auth.users on delete set null,     -- clearing out old sign-ins keeps old scoreboards
  name      text not null check (char_length(name) between 2 and 16),
  character text check (char_length(character) <= 40),         -- who they play: an id from src/lib/crew/roster.ts
  joined_at timestamptz not null default now(),
  unique (event_id, user_id),
  foreign key (team_id, event_id) references public.teams (id, event_id) on delete cascade
);
create unique index players_name_key on public.players (event_id, lower(name));   -- the scoreboard must tell them apart
create index on public.players (team_id);
create index on public.players (user_id);

alter table public.players enable row level security;
revoke all on public.players from anon, authenticated;

create trigger players_announce after insert or delete on public.players for each row execute function private.announce();

create function private.drop_empty_team() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.teams t
  where t.id = old.team_id and not exists (select 1 from public.players p where p.team_id = t.id);
  return null;
end $$;
create trigger players_drop_empty_team after delete on public.players for each row execute function private.drop_empty_team();

/* ---------- joining ---------- */

/* Who is already in this team, for the "You're joining omar and lina." hint. Null if the team is new. */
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

/* The join screen's list: every team of the event and who is in each, full ones too. There can be any number. */
create function public.event_teams(code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'name', t.name,
    'players', (select coalesce(jsonb_agg(p.name order by p.joined_at, p.id), '[]') from public.players p where p.team_id = t.id)
  ) order by t.created_at, t.id), '[]')
  from public.events e
  join public.teams t on t.event_id = e.id
  where e.code = private.normalize_code(event_teams.code)
    and (e.ends_at is null or e.ends_at > now())
    and t.name is not null                        -- a solo player's team has no name
$$;

create function public.join_event(code text, name text, team text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_event public.events;
  v_player public.players;
  v_name text := btrim(join_event.name);
  v_team text := btrim(join_event.team);
  v_team_id uuid;
begin
  -- the row lock makes students joining at the same moment take turns, so the checks below hold
  select * into v_event from public.events e where e.code = private.normalize_code(join_event.code)
  for no key update;
  if not found then
    raise exception 'No event with that code.';
  end if;
  if v_event.ends_at <= now() then
    raise exception 'This event has ended.';
  end if;

  -- a refresh, a second tab or a double click: they are in already
  if exists (select 1 from public.players p where p.event_id = v_event.id and p.user_id = auth.uid()) then
    return public.event_state(v_event.id);
  end if;

  if v_name is null or char_length(v_name) not between 2 and 16 then
    raise exception 'Enter your name.';
  end if;
  select * into v_player from public.players p where p.event_id = v_event.id and lower(p.name) = lower(v_name);
  if v_player.user_id is not null then
    raise exception 'That name is taken in this event.';
  elsif v_player.id is not null then              -- back on another laptop, let in by the host
    update public.players p set user_id = auth.uid() where p.id = v_player.id;
    return public.event_state(v_event.id);
  end if;

  if v_event.team_size = 1 then
    insert into public.teams (event_id) values (v_event.id) returning id into v_team_id;
  else
    if v_team is null or char_length(v_team) not between 2 and 18 then
      raise exception 'Enter a team name.';
    end if;
    select t.id into v_team_id from public.teams t where t.event_id = v_event.id and lower(t.name) = lower(v_team);
    if not found then
      insert into public.teams (event_id, name) values (v_event.id, v_team) returning id into v_team_id;
    elsif (select count(*) from public.players p where p.team_id = v_team_id) >= v_event.team_size then
      raise exception 'That team is full.';
    end if;
  end if;

  insert into public.players (event_id, team_id, user_id, name) values (v_event.id, v_team_id, auth.uid(), v_name);
  return public.event_state(v_event.id);
end $$;

/* The crew screen: who I play. */
create function public.set_character(event_id uuid, "character" text) returns void
language sql security definer set search_path = '' as $$
  update public.players p set character = set_character."character"
  where p.event_id = set_character.event_id and p.user_id = auth.uid()
$$;

/* ---------- leaving ---------- */

/* Leave, or be removed by the host. The last one out takes the team and its points along. */
create function public.remove_player(player_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_player public.players;
begin
  select * into v_player from public.players p where p.id = remove_player.player_id;
  if v_player.user_id is distinct from auth.uid() then
    perform private.require_host(v_player.event_id);
  end if;
  perform 1 from public.events e where e.id = v_player.event_id for no key update;   -- take turns with joining
  delete from public.players p where p.id = v_player.id;
end $$;

/* A student's laptop died: the host frees their name, and they join again with it on another one. */
create function public.release_player(player_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_host((select p.event_id from public.players p where p.id = release_player.player_id));
  update public.players p set user_id = null where p.id = release_player.player_id;
end $$;

revoke execute on all functions in schema private from public;
revoke execute on function
  public.team_members(text, text), public.event_teams(text), public.join_event(text, text, text),
  public.set_character(uuid, text), public.remove_player(uuid), public.release_player(uuid)
  from public, anon;
grant execute on function
  public.team_members(text, text), public.event_teams(text), public.join_event(text, text, text),
  public.set_character(uuid, text), public.remove_player(uuid), public.release_player(uuid)
  to authenticated;
