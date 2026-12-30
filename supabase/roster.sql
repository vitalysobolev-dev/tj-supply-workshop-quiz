-- Player list shown on the "Who are you?" screen. Edit the names, then run in the SQL Editor.
-- You can run it again later to add people (existing names are skipped).
insert into public.roster (name) values
  ('Alex Example'),
  ('Sam Example'),
  ('Jordan Example')
on conflict (name) do nothing;
