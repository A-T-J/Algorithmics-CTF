/*
 * For a database made from the first version of supabase/migrations/ (its runs table has a column `codes`): run this
 * once, before team_play.sql. A new database doesn't need it, supabase/migrations/ already says the same.
 *
 * A room has one lock with rows instead of a list of locks. Rooms and runs of the old kind can't be kept, so this
 * stops, and changes nothing, if there are any.
 */
do $$ begin
  if exists (select 1 from public.runs) or exists (select 1 from public.rooms where spec ? 'locks') then
    raise exception 'There are events of the old kind. Delete them first.';
  end if;
end $$;

alter table public.rooms drop constraint if exists rooms_spec_check;
alter table public.rooms add constraint rooms_spec_check check (jsonb_typeof(spec -> 'lock') = 'object');
alter table public.runs drop column if exists codes;
alter table public.runs add column if not exists code text not null;

/* from 2___rooms_table.sql */
create or replace function private.new_code(lock jsonb) returns text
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

create or replace function private.add_rooms(event_id uuid, rooms jsonb) returns void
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

/* from 5___runs_table.sql */
create or replace function public.start_run(event_id uuid, room integer, program text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_player public.players;
  v_event public.events;
  v_spec jsonb;
  v_before smallint;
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
  select max(r.number) into v_before from public.rooms r where r.event_id = v_event.id and r.number < start_run.room;
  if v_before is not null and not exists (
    select 1 from public.solves s where s.team_id = v_player.team_id and s.room = v_before
  ) then
    raise exception 'Open the room before it first.';
  end if;

  v_code := private.new_code(v_spec -> 'lock');
  insert into public.runs (player_id, room, program, code)
  values (v_player.id, start_run.room, start_run.program, v_code)
  returning id into v_run;

  return jsonb_build_object('id', v_run, 'spec',
    jsonb_set(v_spec, '{lock,secret}', jsonb_build_object('kind', 'pool', 'pool', jsonb_build_array(v_code))));
end $$;

create or replace function private.opened_at(code text, guesses jsonb, sticky boolean) returns integer
language sql immutable set search_path = '' as $$
  with guess as (
    select g.text, g.try from jsonb_array_elements_text(opened_at.guesses) with ordinality g (text, try)
  ),
  character as (
    select min(guess.try) as lit
    from guess, generate_series(1, char_length(opened_at.code)) i
    where opened_at.sticky and substr(guess.text, i, 1) = substr(opened_at.code, i, 1)
    group by i
  )
  select (case
    when not opened_at.sticky then (select min(guess.try) from guess where guess.text = opened_at.code)
    when (select count(*) from character) = char_length(opened_at.code) then (select max(character.lit) from character)
  end)::integer
$$;

create or replace function public.finish_run(run_id uuid, guesses jsonb) returns jsonb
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
      insert into public.solves (team_id, room, event_id, run_id, points)
      values (v_player.team_id, v_run.room, v_player.event_id, v_run.id, v_room.points)
      on conflict (team_id, room) do nothing;
    end if;
  end if;

  return jsonb_build_object('opened', v_run.opened, 'tries', v_run.tries,
    'points', coalesce((select s.points from public.solves s where s.run_id = v_run.id), 0));
end $$;
