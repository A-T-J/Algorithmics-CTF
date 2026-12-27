/*
 * The setups table: the room settings a teacher saved under a name ("week 3, hard"), kept with their account so
 * they are there on any laptop. `rooms` is RoomSettings[] (src/lib/heist/settings.ts); only the browser reads it.
 */
create table public.setups (
  teacher_id uuid not null references auth.users on delete cascade,
  name       text not null check (char_length(name) between 1 and 24),
  rooms      jsonb not null check (jsonb_typeof(rooms) = 'array' and char_length(rooms::text) <= 20000),
  saved_at   timestamptz not null default now(),
  primary key (teacher_id, name)
);

alter table public.setups enable row level security;
revoke all on public.setups from anon, authenticated;

create function private.require_teacher() returns void
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Log in with a teacher account first.';
  end if;
end $$;

create function public.my_setups() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  return (
    select coalesce(jsonb_agg(jsonb_build_object('name', s.name, 'rooms', s.rooms) order by s.name), '[]')
    from public.setups s
    where s.teacher_id = auth.uid()
  );
end $$;

/* Replaces the one with the same name. */
create function public.save_setup(name text, rooms jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  if (select count(*) from public.setups s where s.teacher_id = auth.uid() and s.name <> save_setup.name) >= 100 then
    raise exception 'You have 100 setups: delete one first.';
  end if;
  insert into public.setups (teacher_id, name, rooms) values (auth.uid(), save_setup.name, save_setup.rooms)
  on conflict on constraint setups_pkey do update set rooms = excluded.rooms, saved_at = now();
end $$;

create function public.delete_setup(name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_teacher();
  delete from public.setups s where s.teacher_id = auth.uid() and s.name = delete_setup.name;
end $$;

revoke execute on all functions in schema private from public;
revoke execute on function public.my_setups(), public.save_setup(text, jsonb), public.delete_setup(text) from public, anon;
grant execute on function public.my_setups(), public.save_setup(text, jsonb), public.delete_setup(text) to authenticated;
