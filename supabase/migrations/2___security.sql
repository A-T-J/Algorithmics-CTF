/*
 * Who can read what. Clients only ever SELECT (drafts also write); everything else goes through the
 * security definer functions in the API files.
 */

-- These run as their owner so a policy can look at players/events without re-entering RLS.
create function private.is_host(event_id uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.events e where e.id = is_host.event_id and e.host_id = (select auth.uid())
  )
$$;

create function private.is_member(event_id uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.players p where p.event_id = is_member.event_id and p.user_id = (select auth.uid())
  )
$$;

revoke execute on function private.is_host(uuid), private.is_member(uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_host(uuid), private.is_member(uuid) to authenticated;

create policy events_select on public.events for select to authenticated
  using (host_id = (select auth.uid()) or private.is_member(id));

create policy teams_select on public.teams for select to authenticated
  using (private.is_host(event_id) or private.is_member(event_id));

create policy players_select on public.players for select to authenticated
  using (private.is_host(event_id) or private.is_member(event_id));

create policy solves_select on public.solves for select to authenticated
  using (private.is_host(event_id) or private.is_member(event_id));

create policy tasks_select on public.tasks for select to authenticated
  using (true);

create policy runs_select on public.runs for select to authenticated
  using (exists (
    select 1 from public.players p
    where p.id = runs.player_id
      and (p.user_id = (select auth.uid()) or private.is_host(p.event_id))
  ));

create policy drafts_select on public.drafts for select to authenticated
  using (exists (
    select 1 from public.players p
    where p.id = drafts.player_id
      and (p.user_id = (select auth.uid()) or private.is_host(p.event_id))
  ));

create policy drafts_insert on public.drafts for insert to authenticated
  with check (exists (
    select 1 from public.players p where p.id = drafts.player_id and p.user_id = (select auth.uid())
  ));

create policy drafts_update on public.drafts for update to authenticated
  using (exists (
    select 1 from public.players p where p.id = drafts.player_id and p.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.players p where p.id = drafts.player_id and p.user_id = (select auth.uid())
  ));

-- Table privileges: clients read, and only drafts are writable. RLS still decides which rows.
revoke all on public.events, public.teams, public.players, public.tasks, public.runs, public.solves, public.drafts
  from anon, authenticated;
grant select on public.events, public.teams, public.players, public.tasks, public.runs, public.solves
  to authenticated;
grant select, insert, update on public.drafts to authenticated;

-- belt and braces: the private schema is not exposed by the API, but nothing there is client-readable either
revoke all on all tables in schema private from anon, authenticated;
