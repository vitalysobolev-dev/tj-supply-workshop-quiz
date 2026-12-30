-- Run after schema.sql and roster_login.sql. Safe to edit before running.

insert into public.rounds (id, title, status, seconds_per_question, lifelines_enabled, leaderboard_visible) values
  ('warmup', 'Round 1: Warm-up', 'open',   30, true, true),
  ('final',  'Round 2: Final',   'locked', 30, true, true)
on conflict (id) do nothing;

-- pause_ms = length of each lifeline video in milliseconds (15s-30s).
-- Put the files in public/videos/ (see README) or point video_url at your own URL.
insert into public.lifeline_config (kind, label, video_url, pause_ms) values
  ('fifty_fifty', '50:50',            'videos/fifty-fifty.mp4', 20000),
  ('audience',    'Ask the Audience', 'videos/audience.mp4',    20000),
  ('friend',      'Phone a Friend',   'videos/friend.mp4',      20000)
on conflict (kind) do nothing;

-- The host passcode and optional join code are NOT stored in this file (the repo is public).
-- Set them in the SQL Editor; see the top of roster_login.sql.
