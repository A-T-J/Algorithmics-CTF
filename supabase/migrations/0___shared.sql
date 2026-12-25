/*
 * ALGO HEIST: what more than one table needs. Every other file is one table with its own triggers and
 * functions, numbered so that a table comes after the ones it points to.
 *
 * The browser never touches a table. It calls the functions in the `public` schema (src/lib/api.ts has one
 * for each), and each function checks who is asking. Helpers live in `private`, which the API can't reach.
 *
 * Teachers sign in with a real account and host; students sign in anonymously and join with a code.
 */

create schema if not exists private;
grant usage on schema private to authenticated;   -- only for can_watch, in the policy below

/* 's1 7kq4', 'S17KQ4' and 'S1-7KQ4' all become 'S1-7KQ4' */
create function private.normalize_code(code text) returns text
language sql immutable set search_path = '' as $$
  select case
    when char_length(c.s) = 6 then substr(c.s, 1, 2) || '-' || substr(c.s, 3)
    else c.s
  end
  from (select regexp_replace(upper(normalize_code.code), '[[:space:]-]', '', 'g') as s) c
$$;

create function private.require_host(event_id uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.events e where e.id = require_host.event_id and e.host_id = auth.uid()) then
    raise exception 'Only the host can do that.';
  end if;
end $$;

/*
 * Live updates. When something changes in an event, everyone watching it hears "changed" and asks for
 * event_state again. The message carries no data, so there is nothing in it to protect or get out of date.
 */
create function private.announce() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
begin
  perform realtime.send('{}'::jsonb, 'changed', 'event:' || coalesce(v_row ->> 'event_id', v_row ->> 'id'), true);
  return null;
end $$;

/* Only the host and the players of an event can listen to it. */
create function private.can_watch(topic text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from public.events e where e.host_id = auth.uid() and 'event:' || e.id = can_watch.topic)
      or exists (select 1 from public.players p where p.user_id = auth.uid() and 'event:' || p.event_id = can_watch.topic);
end $$;

revoke execute on all functions in schema private from public;
grant execute on function private.can_watch(text) to authenticated;

create policy event_changes on realtime.messages for select to authenticated
  using (extension = 'broadcast' and private.can_watch((select realtime.topic())));
