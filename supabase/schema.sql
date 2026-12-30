-- =====================================================================
-- TJ Supply Workshop quiz: database schema + game logic
-- Run ONCE in Supabase -> SQL Editor on a fresh project.
-- All game rules live here (server side) so players cannot cheat:
--   * correct answers are stored in answer_keys, which no client can read
--   * the question timer is measured by the server
--   * every table is locked; the app talks only to the functions below
-- =====================================================================

create table public.rounds (
  id                   text primary key check (id in ('warmup', 'final')),
  title                text not null,
  status               text not null default 'locked' check (status in ('locked', 'open', 'closed')),
  seconds_per_question int  not null default 30,
  lifelines_enabled    boolean not null default true,
  leaderboard_visible  boolean not null default true
);

create table public.questions (
  id          bigint generated always as identity primary key,
  round_id    text not null references public.rounds(id),
  position    int  not null,
  category    text,
  difficulty  text check (difficulty in ('easy', 'medium', 'hard')),
  body        text not null,
  option_a    text not null,
  option_b    text not null,
  option_c    text not null,
  option_d    text not null,
  explanation text,
  points      int  not null,
  unique (round_id, position)
);

create table public.answer_keys (
  question_id bigint primary key references public.questions(id) on delete cascade,
  correct     char(1) not null check (correct in ('a', 'b', 'c', 'd'))
);

create table public.players (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  email        text not null,
  display_name text not null,
  created_at   timestamptz not null default now()
);

create table public.admins (email text primary key);

create table public.lifeline_config (
  kind      text primary key check (kind in ('fifty_fifty', 'audience', 'friend')),
  label     text not null,
  video_url text not null,
  pause_ms  int  not null default 20000   -- set to the length of your video
);

create table public.attempts (
  id                  bigint generated always as identity primary key,
  user_id             uuid not null references auth.users(id) on delete cascade,
  round_id            text not null references public.rounds(id),
  position            int  not null default 1,
  question_started_at timestamptz,          -- null = waiting on the "ready" screen
  pause_ms            int  not null default 0, -- time credited for lifeline videos on this question
  score               int  not null default 0,
  total_ms            bigint not null default 0,
  finished_at         timestamptz,
  created_at          timestamptz not null default now(),
  unique (user_id, round_id)
);

create table public.responses (
  attempt_id  bigint not null references public.attempts(id) on delete cascade,
  question_id bigint not null references public.questions(id),
  choice      char(1),                       -- null = timed out
  correct     boolean not null,
  points      int  not null,
  elapsed_ms  int  not null,
  primary key (attempt_id, question_id)
);

create table public.lifeline_uses (
  attempt_id  bigint not null references public.attempts(id) on delete cascade,
  kind        text   not null references public.lifeline_config(kind),
  question_id bigint not null references public.questions(id),
  result      jsonb  not null,
  primary key (attempt_id, kind)             -- each lifeline once per round
);

-- ---------------------------------------------------------------------
-- Lock everything down. Clients only get what the functions return.
-- ---------------------------------------------------------------------
alter table public.rounds          enable row level security;
alter table public.questions       enable row level security;
alter table public.answer_keys     enable row level security;
alter table public.players         enable row level security;
alter table public.admins          enable row level security;
alter table public.lifeline_config enable row level security;
alter table public.attempts        enable row level security;
alter table public.responses       enable row level security;
alter table public.lifeline_uses   enable row level security;

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- public configuration the app may read directly
grant select on public.rounds, public.lifeline_config to authenticated;
create policy rounds_read   on public.rounds          for select to authenticated using (true);
create policy lifeline_read on public.lifeline_config for select to authenticated using (true);

-- ---------------------------------------------------------------------
-- Helpers (not callable by clients)
-- ---------------------------------------------------------------------
create or replace function public._require_user() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare mail text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if right(mail, 12) <> '@unity3d.com' then raise exception 'Only @unity3d.com accounts can play'; end if;
  return auth.uid();
end $$;

create or replace function public._is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- ---------------------------------------------------------------------
-- Player profile
-- ---------------------------------------------------------------------
create or replace function public.get_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user(); p public.players;
begin
  select * into p from public.players where user_id = uid;
  return jsonb_build_object(
    'email', lower(auth.jwt() ->> 'email'),
    'display_name', p.display_name,
    'is_admin', public._is_admin()
  );
end $$;

create or replace function public.ensure_player(p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user(); nm text := left(trim(coalesce(p_name, '')), 40);
begin
  if length(nm) < 2 then raise exception 'Please enter a display name'; end if;
  insert into public.players (user_id, email, display_name)
  values (uid, lower(auth.jwt() ->> 'email'), nm)
  on conflict (user_id) do update set display_name = excluded.display_name;
  return public.get_me();
end $$;

-- ---------------------------------------------------------------------
-- Game state: everything the client needs to render the current screen.
-- phase: 'none' (no attempt yet) | 'ready' | 'question' | 'finished'
-- ---------------------------------------------------------------------
create or replace function public.get_state(p_round text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public._require_user();
  r public.rounds; a public.attempts; q public.questions;
  total int; rem int; lifes jsonb; qjson jsonb := null; phase text; rank_no int := null;
begin
  select * into r from public.rounds where id = p_round;
  if not found then raise exception 'Unknown round'; end if;
  select count(*) into total from public.questions where round_id = p_round;
  select * into a from public.attempts where user_id = uid and round_id = p_round;

  if not found then
    return jsonb_build_object('round', to_jsonb(r), 'total', total, 'phase', 'none');
  end if;

  select coalesce(jsonb_object_agg(kind, jsonb_build_object('question_id', question_id, 'result', result)), '{}'::jsonb)
    into lifes from public.lifeline_uses where attempt_id = a.id;

  if a.finished_at is not null then
    select rk into rank_no from (
      select user_id, rank() over (order by score desc, total_ms asc) as rk
      from public.attempts where round_id = p_round and finished_at is not null
    ) t where t.user_id = uid;
    return jsonb_build_object('round', to_jsonb(r), 'total', total, 'phase', 'finished',
      'score', a.score, 'total_ms', a.total_ms, 'rank', rank_no, 'lifelines', lifes);
  end if;

  select * into q from public.questions where round_id = p_round and position = a.position;
  phase := case when a.question_started_at is null then 'ready' else 'question' end;
  rem := 0;

  if phase = 'question' then
    rem := greatest(0, r.seconds_per_question * 1000
                       - (extract(epoch from (now() - a.question_started_at)) * 1000)::int
                       + a.pause_ms);
    qjson := jsonb_build_object(
      'id', q.id, 'category', q.category, 'difficulty', q.difficulty, 'body', q.body,
      'options', jsonb_build_object('a', q.option_a, 'b', q.option_b, 'c', q.option_c, 'd', q.option_d));
  end if;

  return jsonb_build_object('round', to_jsonb(r), 'total', total, 'phase', phase,
    'position', a.position, 'points', q.points, 'score', a.score,
    'remaining_ms', rem, 'question', qjson, 'lifelines', lifes);
end $$;

create or replace function public.start_attempt(p_round text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user(); r public.rounds;
begin
  select * into r from public.rounds where id = p_round;
  if not found then raise exception 'Unknown round'; end if;
  if r.status <> 'open' then raise exception 'This round is not open'; end if;
  if not exists (select 1 from public.players where user_id = uid) then raise exception 'Set your display name first'; end if;
  if not exists (select 1 from public.questions where round_id = p_round) then raise exception 'No questions loaded'; end if;
  insert into public.attempts (user_id, round_id) values (uid, p_round) on conflict (user_id, round_id) do nothing;
  return public.get_state(p_round);
end $$;

-- "Show question": starts the server clock. Does nothing if already running.
create or replace function public.begin_question(p_round text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := public._require_user(); r public.rounds;
begin
  select * into r from public.rounds where id = p_round;
  if r.status <> 'open' then raise exception 'This round is not open'; end if;
  update public.attempts set question_started_at = now(), pause_ms = 0
   where user_id = uid and round_id = p_round and finished_at is null and question_started_at is null;
  return public.get_state(p_round);
end $$;

-- Score: base points + up to 50% speed bonus. Wrong/timeout = 0, game continues.
create or replace function public.submit_answer(p_round text, p_choice text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public._require_user();
  r public.rounds; a public.attempts; q public.questions; key char(1);
  limit_ms int; elapsed int; ch char(1) := null; ok boolean := false; pts int := 0; total int; done boolean;
begin
  select * into r from public.rounds where id = p_round;
  if r.status <> 'open' then raise exception 'This round is not open'; end if;
  select * into a from public.attempts where user_id = uid and round_id = p_round for update;
  if not found then raise exception 'No attempt'; end if;
  if a.finished_at is not null then raise exception 'Already finished'; end if;
  if a.question_started_at is null then raise exception 'Question not started'; end if;

  select * into q from public.questions where round_id = p_round and position = a.position;
  select correct into key from public.answer_keys where question_id = q.id;

  limit_ms := r.seconds_per_question * 1000;
  elapsed  := greatest(0, (extract(epoch from (now() - a.question_started_at)) * 1000)::int - a.pause_ms);

  if p_choice is not null and lower(p_choice) in ('a', 'b', 'c', 'd') and elapsed <= limit_ms + 1500 then
    ch := lower(p_choice);
    ok := (ch = key);
  end if;
  elapsed := least(elapsed, limit_ms);
  if ok then
    pts := q.points + round(q.points * 0.5 * (limit_ms - elapsed)::numeric / limit_ms);
  end if;

  insert into public.responses (attempt_id, question_id, choice, correct, points, elapsed_ms)
  values (a.id, q.id, ch, ok, pts, elapsed);

  select count(*) into total from public.questions where round_id = p_round;
  done := a.position >= total;
  update public.attempts set
    score = score + pts, total_ms = total_ms + elapsed, position = position + 1,
    question_started_at = null, pause_ms = 0, finished_at = case when done then now() else null end
  where id = a.id;

  return jsonb_build_object('correct', ok, 'correct_choice', key, 'your_choice', ch, 'points', pts,
    'explanation', q.explanation, 'finished', done, 'score', a.score + pts);
end $$;

-- Lifelines: result is decided on the server. The clock is credited with the
-- video length (lifeline_config.pause_ms) so watching the clip costs no time.
create or replace function public.use_lifeline(p_round text, p_kind text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := public._require_user();
  r public.rounds; a public.attempts; q public.questions; cfg public.lifeline_config;
  key char(1); res jsonb; wrong text[]; rem int; prob numeric; sugg text; pc int;
  w1 numeric; w2 numeric; w3 numeric; ws numeric; rest int; shares int[]; i int := 0; l text;
  conf text;
begin
  select * into r from public.rounds where id = p_round;
  if r.status <> 'open' then raise exception 'This round is not open'; end if;
  if not r.lifelines_enabled then raise exception 'Lifelines are disabled for this round'; end if;
  select * into cfg from public.lifeline_config where kind = p_kind;
  if not found then raise exception 'Unknown lifeline'; end if;
  select * into a from public.attempts where user_id = uid and round_id = p_round for update;
  if not found or a.finished_at is not null or a.question_started_at is null then raise exception 'No active question'; end if;
  if exists (select 1 from public.lifeline_uses where attempt_id = a.id and kind = p_kind) then
    raise exception 'Lifeline already used';
  end if;
  rem := r.seconds_per_question * 1000 - (extract(epoch from (now() - a.question_started_at)) * 1000)::int + a.pause_ms;
  if rem <= 0 then raise exception 'Time is up'; end if;

  select * into q from public.questions where round_id = p_round and position = a.position;
  select correct into key from public.answer_keys where question_id = q.id;
  select array_agg(x) into wrong from unnest(array['a', 'b', 'c', 'd']) x where x <> key;

  if p_kind = 'fifty_fifty' then
    -- keep the right answer plus one random wrong one; hide the other two
    select array_agg(x) into wrong from (select x from unnest(wrong) x order by random() limit 2) s;
    res := jsonb_build_object('hide', to_jsonb(wrong));

  elsif p_kind = 'audience' then
    pc := case q.difficulty
            when 'easy'   then 55 + floor(random() * 26)::int
            when 'hard'   then 30 + floor(random() * 26)::int
            else               45 + floor(random() * 26)::int end;
    rest := 100 - pc;
    w1 := random() + 0.15; w2 := random() + 0.15; w3 := random() + 0.15; ws := w1 + w2 + w3;
    shares := array[floor(rest * w1 / ws)::int, floor(rest * w2 / ws)::int, 0];
    shares[3] := rest - shares[1] - shares[2];
    res := jsonb_build_object(key::text, pc);
    foreach l in array wrong loop
      i := i + 1;
      res := res || jsonb_build_object(l, shares[i]);
    end loop;

  else -- friend
    prob := case q.difficulty when 'easy' then 0.9 when 'hard' then 0.55 else 0.75 end;
    conf := case q.difficulty when 'easy' then 'sure' when 'hard' then 'unsure' else 'fairly' end;
    if random() < prob then sugg := key;
    else select x into sugg from unnest(wrong) x order by random() limit 1; end if;
    res := jsonb_build_object('suggestion', sugg, 'confidence', conf);
  end if;

  insert into public.lifeline_uses (attempt_id, kind, question_id, result) values (a.id, p_kind, q.id, res);
  update public.attempts set pause_ms = pause_ms + cfg.pause_ms where id = a.id;
  return public.get_state(p_round);
end $$;

-- ---------------------------------------------------------------------
-- Leaderboard (ranked by score, then lowest total time)
-- ---------------------------------------------------------------------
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
           coalesce(p.display_name, split_part(p.email, '@', 1)) as name,
           a.score, a.total_ms,
           case when a.finished_at is not null then total else a.position - 1 end as answered,
           (a.finished_at is not null) as finished,
           (a.user_id = uid) as is_me
    from public.attempts a join public.players p on p.user_id = a.user_id
    where a.round_id = p_round
  ) t;
  return jsonb_build_object('status', r.status, 'visible', true, 'total', total, 'rows', rows);
end $$;

-- ---------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------
create or replace function public.admin_set_round(
  p_round text, p_status text default null, p_lifelines boolean default null,
  p_visible boolean default null, p_seconds int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  update public.rounds set
    status = coalesce(p_status, status),
    lifelines_enabled = coalesce(p_lifelines, lifelines_enabled),
    leaderboard_visible = coalesce(p_visible, leaderboard_visible),
    seconds_per_question = coalesce(p_seconds, seconds_per_question)
  where id = p_round;
  return (select to_jsonb(r) from public.rounds r where id = p_round);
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
           p.email, p.display_name as name, a.score, a.total_ms,
           case when a.finished_at is not null then total else a.position - 1 end as answered,
           (a.finished_at is not null) as finished
    from public.attempts a join public.players p on p.user_id = a.user_id
    where a.round_id = p_round) t), '[]'::jsonb);
end $$;

create or replace function public.admin_reset_attempt(p_email text, p_round text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_user();
  if not public._is_admin() then raise exception 'Admins only'; end if;
  delete from public.attempts
   where round_id = p_round and user_id in (select user_id from public.players where lower(email) = lower(p_email));
end $$;

-- ---------------------------------------------------------------------
-- Function permissions: nothing is callable by default; grant the API only.
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.get_me(), public.ensure_player(text), public.get_state(text), public.start_attempt(text),
  public.begin_question(text), public.submit_answer(text, text), public.use_lifeline(text, text),
  public.get_leaderboard(text), public.admin_set_round(text, text, boolean, boolean, int),
  public.admin_results(text), public.admin_reset_attempt(text, text)
to authenticated;
