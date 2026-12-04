-- Records when a user's one-time first-trip TomTom route fetch was claimed
-- (docs/api-contract.md, POST /api/schedule). Lets first-time users see road
-- traffic on their first weekly trip immediately after sign-up instead of
-- waiting for the scheduled ingestRoutes job; every trip after that waits for
-- the scheduled job.
--
-- Migration history on the live project is empty, so run this in the Supabase
-- SQL Editor rather than `supabase db push`.
--
-- Undo:
--   drop trigger if exists profiles_guard_initial_route_fetched_at on public.profiles;
--   drop function if exists public.guard_initial_route_fetched_at();
--   alter table public.profiles drop column if exists initial_route_fetched_at;

alter table public.profiles
  add column initial_route_fetched_at timestamptz;

-- Existing users who already have trips or a saved commute wait for the
-- scheduled ingestRoutes job like everyone else after their first trip.
update public.profiles p
set initial_route_fetched_at = now()
where p.commute_origin_location_id is not null
   or p.commute_destination_location_id is not null
   or exists (
     select 1 from public.schedule_entries s
     where s.user_id = p.id
   );

-- Only the backend (service role) may set or clear initial_route_fetched_at,
-- so a signed-in browser client cannot reset the one-time flag.
create or replace function public.guard_initial_route_fetched_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.initial_route_fetched_at is distinct from old.initial_route_fetched_at
     and current_user in ('anon', 'authenticated') then
    raise exception 'initial_route_fetched_at can only be changed by the server';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_initial_route_fetched_at
before update on public.profiles
for each row execute procedure public.guard_initial_route_fetched_at();
