-- =====================================================================
-- Name-picker login (replaces email codes). Run AFTER schema.sql.
-- Safe to run once on an existing project.
--
-- Players are anonymous Supabase sessions that "claim" one name from the
-- roster table. A claimed name is locked to that browser. The host can
-- release a claim. Optional join code stops outsiders from claiming names.
--
-- BEFORE THE EVENT, set the host passcode (and optionally a join code):
--   insert into public.settings (key, value) values ('admin_passcode', 'a-long-secret')
--     on conflict (key) do update set value = excluded.value;
--   insert into public.settings (key, value) values ('join_code', '4271')
--     on conflict (key) do update set value = excluded.value;
-- =====================================================================

create table if not exists public.roster (
  id         bigint generated always as identity primary key,
  name       text not null unique,
  claimed_by uuid unique references auth.users(id) on delete set null
);

create table if not exists public.settings (key text primary key, value text not null);
create table if not exists public.admin_users (user_id uuid primary key references auth.users(id) on delete cascade);

alter table public.roster      enable row level security;
alter table public.settings    enable row level security;
alter table public.admin_users enable row level security;
revoke all on public.roster, public.settings, public.admin_users from anon, authenticated;

alter table public.players alter column email drop not null;
alter table public.players add column if not exists roster_id bigint references public.roster(id) on delete set null;

-- Any signed-in session (anonymous included) is a valid user now.
create or replace function public._require_user() returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  return auth.uid();
end $$;

create or replace function public._is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admin_users where user_id = auth.uid());
$$;

create or replace function public.get_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user(); p public.players;
begin
  select * into p from public.players where user_id = uid;
  return jsonb_build_object('display_name', p.display_name, 'roster_id', p.roster_id, 'is_admin', public._is_admin());
end $$;

-- The roster for the picker. needs_code = a join code is configured.
create or replace function public.list_roster() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user();
begin
  return jsonb_build_object(
    'needs_code', exists (select 1 from public.settings where key = 'join_code' and value <> ''),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name,
               'taken', r.claimed_by is not null and r.claimed_by <> uid) order by r.name)
      from public.roster r), '[]'::jsonb));
end $$;

create or replace function public.claim_player(p_roster_id bigint, p_code text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user(); r public.roster; need text;
begin
  select value into need from public.settings where key = 'join_code';
  if need is not null and need <> '' and coalesce(trim(p_code), '') <> need then
    raise exception 'Wrong join code';
  end if;
  select * into r from public.roster where id = p_roster_id for update;
  if not found then raise exception 'Unknown player'; end if;
  if r.claimed_by is not null and r.claimed_by <> uid then
    raise exception 'That name is already taken. Ask the host if it is yours.';
  end if;
  if exists (select 1 from public.attempts where user_id = uid)
     and not exists (select 1 from public.players where user_id = uid and roster_id = r.id) then
    raise exception 'You have already played as someone else';
  end if;
  -- one name per session: free any previous claim
  update public.roster set claimed_by = null where claimed_by = uid and id <> r.id;
  update public.roster set claimed_by = uid where id = r.id;
  insert into public.players (user_id, display_name, roster_id) values (uid, r.name, r.id)
  on conflict (user_id) do update set display_name = excluded.display_name, roster_id = excluded.roster_id;
  return public.get_me();
end $$;

-- "Not me": give the name back (only possible before playing anything).
create or replace function public.release_me() returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user();
begin
  if exists (select 1 from public.attempts where user_id = uid) then
    raise exception 'You have already played, so ask the host to release your name before you sign out';
  end if;
  update public.roster set claimed_by = null where claimed_by = uid;
  delete from public.players where user_id = uid;
end $$;

create or replace function public.become_admin(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user(); need text;
begin
  select value into need from public.settings where key = 'admin_passcode';
  if need is null or need = '' or coalesce(p_code, '') <> need then
    perform pg_sleep(1);
    raise exception 'Wrong passcode';
  end if;
  insert into public.admin_users (user_id) values (uid) on conflict do nothing;
  return public.get_me();
end $$;

-- Admin: roster management
create or replace function public.admin_roster() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'taken', claimed_by is not null) order by name)
                   from public.roster), '[]'::jsonb);
end $$;

create or replace function public.admin_add_roster(p_names text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  insert into public.roster (name)
  select distinct left(trim(n), 40) from unnest(p_names) n where length(trim(n)) >= 2
  on conflict (name) do nothing;
end $$;

create or replace function public.admin_release(p_roster_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  delete from public.players where roster_id = p_roster_id;
  update public.roster set claimed_by = null where id = p_roster_id;
end $$;

-- Admin: remove a player from the roster entirely (also deletes their scores in every round).
create or replace function public.admin_remove_roster(p_roster_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  delete from public.attempts where user_id in (select user_id from public.players where roster_id = p_roster_id);
  delete from public.players where roster_id = p_roster_id;
  delete from public.roster where id = p_roster_id;
end $$;

-- results / reset now keyed by roster id instead of email
drop function if exists public.admin_results(text);
create or replace function public.admin_results(p_round text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare total int;
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  select count(*) into total from public.questions where round_id = p_round;
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.rank, t.name) from (
    select rank() over (order by a.score desc, a.total_ms asc) as rank,
           p.roster_id, p.display_name as name, a.score, a.total_ms,
           case when a.finished_at is not null then total else a.position - 1 end as answered,
           (a.finished_at is not null) as finished
    from public.attempts a join public.players p on p.user_id = a.user_id
    where a.round_id = p_round) t), '[]'::jsonb);
end $$;

drop function if exists public.admin_reset_attempt(text, text);
create or replace function public.admin_reset_attempt(p_roster_id bigint, p_round text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  delete from public.attempts
   where round_id = p_round and user_id in (select user_id from public.players where roster_id = p_roster_id);
end $$;

drop function if exists public.ensure_player(text);

-- Permissions for the new functions
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.get_me(), public.list_roster(), public.claim_player(bigint, text), public.release_me(),
  public.become_admin(text), public.get_state(text), public.start_attempt(text),
  public.begin_question(text), public.submit_answer(text, text), public.use_lifeline(text, text),
  public.get_leaderboard(text), public.admin_set_round(text, text, boolean, boolean, int),
  public.admin_results(text), public.admin_reset_attempt(bigint, text),
  public.admin_roster(), public.admin_add_roster(text[]), public.admin_release(bigint),
  public.admin_remove_roster(bigint)
to authenticated;
