/*
 * ALGO HEIST: starting a run and checking a guess against its locks.
 *
 * The combinations stay in private.run_locks. A check only ever says which positions were right.
 * Game endings (alarm, timeout, stopped) are returned, never raised, so they are committed.
 */

/* One fresh combination for a room: a random phrase if the room has any, else random characters. */
create function private.new_combination(track public.track, number integer) returns text
language plpgsql volatile set search_path = '' as $$
declare
  v_phrase text;
  v_task public.tasks;
begin
  select p.phrase into v_phrase
  from private.phrases p
  where p.track = new_combination.track and p.number = new_combination.number
  order by random()
  limit 1;
  if v_phrase is not null then
    return v_phrase;
  end if;

  select * into v_task
  from public.tasks t
  where t.track = new_combination.track and t.number = new_combination.number;

  return (
    select string_agg(substr(v_task.alphabet, 1 + floor(random() * char_length(v_task.alphabet))::integer, 1), '')
    from generate_series(1, v_task.length)
  );
end $$;
revoke execute on function private.new_combination(public.track, integer) from public, anon, authenticated;

create function public.start_run(event_id uuid, task integer) returns public.runs
language plpgsql security definer set search_path = '' as $$
declare
  v_player public.players;
  v_event public.events;
  v_task public.tasks;
  v_run public.runs;
begin
  select p.* into v_player
  from public.players p
  where p.event_id = start_run.event_id and p.user_id = (select auth.uid());
  if not found then
    raise exception 'Join the event first.';
  end if;

  select e.* into v_event from public.events e where e.id = start_run.event_id;
  if v_event.started_at is null or v_event.started_at > now() or v_event.ends_at <= now() then
    raise exception 'The event is not running.';
  end if;

  if start_run.task is null or start_run.task not between 1 and 4 then
    raise exception 'No such room.';
  end if;

  select t.* into v_task
  from public.tasks t
  where t.track = v_event.track and t.number = start_run.task;
  if not found then
    raise exception 'No such room.';
  end if;

  if start_run.task > 1 and not exists (
    select 1 from public.solves s
    where s.team_id = v_player.team_id and s.task = start_run.task - 1
  ) then
    raise exception 'Crack the previous room first.';
  end if;

  update public.runs r
  set ended_at = now(), result = 'stopped'
  where r.player_id = v_player.id and r.ended_at is null;

  insert into public.runs (player_id, task, deadline)
  values (
    v_player.id,
    start_run.task,
    case when v_task.seconds is not null then now() + make_interval(secs => v_task.seconds) end
  )
  returning * into v_run;

  insert into private.run_locks (run_id, lock, combination)
  select v_run.id, n, private.new_combination(v_event.track, start_run.task)
  from generate_series(1, v_task.locks) n;

  return v_run;
end $$;
revoke execute on function public.start_run(uuid, integer) from public, anon;
grant execute on function public.start_run(uuid, integer) to authenticated;

create function public.check_guess(run_id uuid, guess text, lock integer default 1)
returns table (correct boolean[], tries integer, opened boolean, solved boolean, result text)
language plpgsql security definer set search_path = '' as $$
declare
  v_run public.runs;
  v_player public.players;
  v_event public.events;
  v_task public.tasks;
  v_combination text;
  v_correct boolean[];
  v_opened boolean;
  v_solved boolean := false;
  v_end text;
begin
  -- lock the run row so two checks at once can't lose a try
  select r.* into v_run
  from public.runs r
  join public.players p on p.id = r.player_id
  where r.id = check_guess.run_id and p.user_id = (select auth.uid())
  for update of r;
  if not found then
    raise exception 'No such run.';
  end if;

  if v_run.ended_at is not null then
    return query select null::boolean[], v_run.tries, false, v_run.result = 'solved', v_run.result;
    return;
  end if;

  select p.* into v_player from public.players p where p.id = v_run.player_id;
  select e.* into v_event from public.events e where e.id = v_player.event_id;
  select t.* into v_task
  from public.tasks t
  where t.track = v_event.track and t.number = v_run.task;

  if v_event.started_at is null or v_event.started_at > now() or v_event.ends_at <= now() then
    v_end := 'stopped';
  elsif v_run.deadline is not null and v_run.deadline <= now() then
    v_end := 'timeout';
  elsif v_task.max_tries is not null and v_run.tries >= v_task.max_tries then
    v_end := 'alarm';
  end if;

  if v_end is not null then
    update public.runs r set ended_at = now(), result = v_end where r.id = v_run.id;
    return query select null::boolean[], v_run.tries, false, false, v_end;
    return;
  end if;

  select l.combination into v_combination
  from private.run_locks l
  where l.run_id = v_run.id and l.lock = check_guess.lock;
  if not found then
    raise exception 'No such lock.';
  end if;

  if check_guess.guess is null or char_length(check_guess.guess) <> v_task.length then
    raise exception 'The guess must be % characters.', v_task.length;
  end if;

  update public.runs r set tries = r.tries + 1 where r.id = v_run.id
  returning r.tries into v_run.tries;

  select array_agg(substr(check_guess.guess, i, 1) = substr(v_combination, i, 1) order by i)
  into v_correct
  from generate_series(1, v_task.length) i;
  v_opened := not (false = any (v_correct));

  if v_opened then
    update private.run_locks l
    set opened_at = coalesce(l.opened_at, now())
    where l.run_id = v_run.id and l.lock = check_guess.lock;

    if not exists (
      select 1 from private.run_locks l where l.run_id = v_run.id and l.opened_at is null
    ) then
      v_solved := true;
      update public.runs r set ended_at = now(), result = 'solved' where r.id = v_run.id;
      insert into public.solves (team_id, event_id, task, run_id, points)
      values (v_player.team_id, v_player.event_id, v_run.task, v_run.id, v_task.points)
      on conflict do nothing;
    end if;
  end if;

  return query select v_correct, v_run.tries, v_opened, v_solved, case when v_solved then 'solved' end;
end $$;
revoke execute on function public.check_guess(uuid, text, integer) from public, anon;
grant execute on function public.check_guess(uuid, text, integer) to authenticated;
