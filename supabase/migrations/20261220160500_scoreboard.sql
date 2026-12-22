/*
 * One row per team, ranked within its event. Players and solves are aggregated separately and then
 * joined one-to-one with the team, so neither multiplies the other's rows.
 */
create view public.scoreboard with (security_invoker = true) as
with member as (
  select p.team_id, array_agg(p.name order by p.joined_at) as members
  from public.players p
  group by p.team_id
),
score as (
  select s.team_id,
         sum(s.points)::integer as points,
         count(*)::integer      as solved,
         max(s.solved_at)       as last_solved_at
  from public.solves s
  group by s.team_id
),
board as (
  select t.event_id,
         t.id as team_id,
         coalesce(t.name, m.members[1]) as name,
         coalesce(m.members, '{}'::text[]) as members,
         coalesce(sc.points, 0) as points,
         coalesce(sc.solved, 0) as solved,
         sc.last_solved_at
  from public.teams t
  left join member m on m.team_id = t.id
  left join score sc on sc.team_id = t.id
)
select b.event_id, b.team_id, b.name, b.members, b.points, b.solved, b.last_solved_at,
       (rank() over (partition by b.event_id order by b.points desc, b.last_solved_at asc nulls last))::integer as rank
from board b;

revoke all on public.scoreboard from anon;
grant select on public.scoreboard to authenticated;

alter publication supabase_realtime add table public.events, public.players, public.solves;
