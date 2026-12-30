-- Run once in the SQL Editor (already included in roster_login.sql for new installs).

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

revoke execute on function public.admin_remove_roster(bigint) from public, anon;
grant execute on function public.admin_remove_roster(bigint) to authenticated;
