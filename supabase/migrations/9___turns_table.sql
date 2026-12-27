/*
 * The turns table: the waiting line for a team's AlgoBot. Trying a lock he is connected to needs no turn, everybody
 * does that at the same time. What he does with his body (goto, connecting, disconnecting, walking) does: one
 * program after the other, whoever pressed Run first.
 */
create table public.turns (
  player_id uuid primary key references public.players on delete cascade,
  team_id   uuid not null references public.teams on delete cascade,
  asked_at  timestamptz not null,
  seen_at   timestamptz not null                  -- their browser asks again every few seconds; one that stops is out
);
create index on public.turns (team_id);

alter table public.turns enable row level security;
revoke all on public.turns from anon, authenticated;

/*
 * `want`: I would like him, or I still have him. Otherwise I am done, or don't want him any more.
 * Returns { ahead: [names], robot }: with nobody ahead, it is my turn.
 */
create function public.robot_turn(event_id uuid, want boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_player public.players;
  v_left integer;
  v_ahead jsonb := '[]';
begin
  select * into v_player from public.players p where p.event_id = robot_turn.event_id and p.user_id = auth.uid();
  if not found then
    raise exception 'You are not in this event.';
  end if;
  perform 1 from public.teams t where t.id = v_player.team_id for no key update;      -- one at a time, so nobody ties

  delete from public.turns t
  where t.team_id = v_player.team_id
    and (t.seen_at < clock_timestamp() - interval '15 seconds' or (not robot_turn.want and t.player_id = v_player.id));
  get diagnostics v_left = row_count;

  if robot_turn.want then
    insert into public.turns as t (player_id, team_id, asked_at, seen_at)
    values (v_player.id, v_player.team_id, clock_timestamp(), clock_timestamp())
    on conflict (player_id) do update set seen_at = excluded.seen_at;
    select coalesce(jsonb_agg(p.name order by t.asked_at, t.player_id), '[]') into v_ahead
    from public.turns t join public.players p on p.id = t.player_id
    where t.team_id = v_player.team_id
      and (t.asked_at, t.player_id) < (select m.asked_at, m.player_id from public.turns m where m.player_id = v_player.id);
  end if;
  if v_left > 0 then
    perform realtime.send('{}'::jsonb, 'turn', 'team:' || v_player.team_id, true);     -- the next one can go
  end if;
  return jsonb_build_object('ahead', v_ahead, 'robot', private.robot_json(v_player.team_id));
end $$;

revoke execute on function public.robot_turn(uuid, boolean) from public, anon;
grant execute on function public.robot_turn(uuid, boolean) to authenticated;
