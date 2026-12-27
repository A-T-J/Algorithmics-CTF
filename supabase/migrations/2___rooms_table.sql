/*
 * The rooms table: the rooms of one event, in the order they are played. Each event keeps its own copy, so
 * changing the difficulty for the next class never touches a game that is on.
 *
 * `spec` is the engine's RunSpec (src/lib/heist/protocol.ts), as the settings panel builds it:
 *   { file, sticky, words?, lock: { rows, length, alphabet, maxTries, secret } }
 *   secret: { kind: 'random', charset } or { kind: 'pool', pool: [codes, each one row after row] }
 * It holds the sentences, so students only ever get it without them (rooms_json) or for one run (start_run).
 */
create table public.rooms (
  event_id uuid not null references public.events on delete cascade,
  number   smallint not null check (number between 1 and 4),    -- which camera: front door, laser hall, elevator, safe
  name     text not null,
  brief    text not null,                                       -- the lines over the camera picture
  starter  text not null,                                       -- the code in the editor at first
  points   integer not null check (points > 0),
  spec     jsonb not null check (jsonb_typeof(spec -> 'lock') = 'object'),
  primary key (event_id, number)
);

alter table public.rooms enable row level security;
revoke all on public.rooms from anon, authenticated;

/* One fresh code for a lock, row after row: one of its own, or random characters. Null if the lock can't have one. */
create function private.new_code(lock jsonb) returns text
language plpgsql volatile set search_path = '' as $$
declare
  v_chars text := new_code.lock #>> '{secret,charset}';
  v_length integer := (new_code.lock ->> 'rows')::integer * (new_code.lock ->> 'length')::integer;   -- 12 rows of 40 at most
  v_code text;
begin
  if new_code.lock #>> '{secret,kind}' = 'pool' then
    select s into v_code from jsonb_array_elements_text(new_code.lock #> '{secret,pool}') s order by random() limit 1;
  elsif v_length between 1 and 480 then
    select string_agg(substr(v_chars, 1 + floor(random() * char_length(v_chars))::integer, 1), '')
    into v_code from generate_series(1, v_length);
  end if;
  return case when char_length(v_code) = v_length and v_length <= 480 then v_code end;
end $$;

create function private.add_rooms(event_id uuid, rooms jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  v_bad text;
begin
  insert into public.rooms (event_id, number, name, brief, starter, points, spec)
  select add_rooms.event_id, r.number, r.name, r.brief, r.starter, r.points, r.spec
  from jsonb_to_recordset(add_rooms.rooms) r (number smallint, name text, brief text, starter text, points integer, spec jsonb);
  if not found then
    raise exception 'Pick at least one room.';
  end if;

  -- find a broken lock now, not when a student presses Run
  select r.name into v_bad
  from public.rooms r
  where r.event_id = add_rooms.event_id and private.new_code(r.spec -> 'lock') is null
  limit 1;
  if found then
    raise exception 'The room "%" has a lock without a code.', v_bad;
  end if;
end $$;

/* The rooms as a team sees them: the rules, whether (and who of them) opened it, and never the sentences. */
create function private.rooms_json(event_id uuid, team_id uuid) returns jsonb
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

revoke execute on all functions in schema private from public;
