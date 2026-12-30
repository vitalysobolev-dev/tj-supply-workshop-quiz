-- =====================================================================
-- Sign out at any time. Run AFTER roster_login.sql (once).
--
-- Scores now belong to the roster NAME, not to a phone:
--   * signing out BEFORE playing frees the name immediately;
--   * signing out AFTER playing keeps the name locked (nobody else can take it);
--     the host clicks "release" in the Players panel, and when the player picks
--     the name again their attempt and score move to the new session and resume.
-- =====================================================================

alter table public.attempts add column if not exists roster_id bigint references public.roster(id) on delete cascade;
update public.attempts a set roster_id = p.roster_id from public.players p where p.user_id = a.user_id and a.roster_id is null;

create or replace function public.start_attempt(p_round text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user(); r public.rounds; rid bigint;
begin
  select * into r from public.rounds where id = p_round;
  if not found then raise exception 'Unknown round'; end if;
  if r.status <> 'open' then raise exception 'This round is not open'; end if;
  select roster_id into rid from public.players where user_id = uid;
  if rid is null then raise exception 'Pick your name first'; end if;
  if not exists (select 1 from public.questions where round_id = p_round) then raise exception 'No questions loaded'; end if;
  insert into public.attempts (user_id, round_id, roster_id) values (uid, p_round, rid)
    on conflict (user_id, round_id) do nothing;
  return public.get_state(p_round);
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
  if exists (select 1 from public.attempts where user_id = uid and roster_id is distinct from r.id) then
    raise exception 'You have already played as someone else';
  end if;
  update public.roster set claimed_by = null where claimed_by = uid and id <> r.id;
  update public.roster set claimed_by = uid where id = r.id;
  -- resume: bring this name's earlier attempts over to this session
  update public.attempts set user_id = uid where roster_id = r.id and user_id <> uid;
  insert into public.players (user_id, display_name, roster_id) values (uid, r.name, r.id)
  on conflict (user_id) do update set display_name = excluded.display_name, roster_id = excluded.roster_id;
  return public.get_me();
end $$;

-- returns true if the name was freed, false if it stays locked because the player has already played
drop function if exists public.release_me();
create or replace function public.release_me() returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user();
begin
  if exists (select 1 from public.attempts where user_id = uid) then
    return false;
  end if;
  update public.roster set claimed_by = null where claimed_by = uid;
  delete from public.players where user_id = uid;
  return true;
end $$;

-- leaderboard and results follow the roster name, so they survive sign-outs
create or replace function public.get_leaderboard(p_round text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user(); r public.rounds; rows jsonb; total int;
begin
  select * into r from public.rounds where id = p_round;
  if not found then raise exception 'Unknown round'; end if;
  select count(*) into total from public.questions where round_id = p_round;
  if not r.leaderboard_visible and not public._is_admin() then
    return jsonb_build_object('status', r.status, 'visible', false, 'total', total, 'rows', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.rank, t.name), '[]'::jsonb) into rows from (
    select rank() over (order by a.score desc, a.total_ms asc) as rank,
           ro.name,
           a.score, a.total_ms,
           case when a.finished_at is not null then total else a.position - 1 end as answered,
           (a.finished_at is not null) as finished,
           (a.user_id = uid) as is_me
    from public.attempts a join public.roster ro on ro.id = a.roster_id
    where a.round_id = p_round
  ) t;
  return jsonb_build_object('status', r.status, 'visible', true, 'total', total, 'rows', rows);
end $$;

create or replace function public.admin_results(p_round text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare total int;
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  select count(*) into total from public.questions where round_id = p_round;
  return coalesce((select jsonb_agg(to_jsonb(t) order by t.rank, t.name) from (
    select rank() over (order by a.score desc, a.total_ms asc) as rank,
           a.roster_id, ro.name, a.score, a.total_ms,
           case when a.finished_at is not null then total else a.position - 1 end as answered,
           (a.finished_at is not null) as finished
    from public.attempts a join public.roster ro on ro.id = a.roster_id
    where a.round_id = p_round) t), '[]'::jsonb);
end $$;

create or replace function public.admin_reset_attempt(p_roster_id bigint, p_round text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  delete from public.attempts where round_id = p_round and roster_id = p_roster_id;
end $$;

create or replace function public.admin_remove_roster(p_roster_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  delete from public.attempts where roster_id = p_roster_id;
  delete from public.players where roster_id = p_roster_id;
  delete from public.roster where id = p_roster_id;
end $$;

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
