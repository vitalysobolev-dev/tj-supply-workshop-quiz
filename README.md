# TJ Supply Workshop Quiz

"Who Wants to Be a Millionaire"-style quiz for ~15 people. Mobile-first web app.
Players open the link and tap their name from a roster (no email, no password), play a **Warm-up** round in
advance, then a **Final** round live in the room. The Final round decides the winner.

- Frontend: React + Vite + TypeScript
- Backend: Supabase (Postgres + anonymous sessions). All game rules run in the database
  (`supabase/schema.sql`) so players can't see answers or tamper with scores or timers.

## Game rules (as built)

- 4 options per question, 30 s timer (admin can change), "Final answer" confirm button.
- Points per question follow a ladder (100 → 25 000), plus up to **+50 % speed bonus**.
- Wrong answer or timeout = 0 points, play continues (nobody gets eliminated).
- **Lifelines** (once each per round): 50:50, Ask the Audience, Phone a Friend.
  Clicking one plays your prepared video (15-30 s); the clock is paused during the clip, then the effect appears.
- One attempt per round. A page refresh resumes the same question with the same server clock.
- Ranking: most points, then lowest total time.
- Admin can lock/open/close rounds, hide the leaderboard for a dramatic reveal, reset a player, and open a
  projector view.

## Setup, step by step

### 1. Install Node.js (once)
```bash
brew install node
```

### 2. Create the Supabase project (free)
1. Sign up at supabase.com and create a project (any region).
2. **SQL Editor**: run these files, each pasted into a new query, in this order:
   1. `supabase/schema.sql`
   2. `supabase/roster_login.sql`
   3. `supabase/sign_out_anytime.sql`
   4. `supabase/seed.sql`
   5. `supabase/roster.sql` (edit the names first: this is your player list)
   6. `supabase/questions.sql` (generate it first: `python3 scripts/csv_to_sql.py`)

### 3. Turn on name-picker login
- **Authentication → Sign In / Providers → Allow anonymous sign-ins**: turn **on**.
- Set the host passcode (and optionally a join code) in the SQL Editor. Pick your own values:
  ```sql
  insert into public.settings (key, value) values ('admin_passcode', 'choose-a-long-secret')
    on conflict (key) do update set value = excluded.value;
  insert into public.settings (key, value) values ('join_code', '4271')
    on conflict (key) do update set value = excluded.value;
  ```
  The **join code** is optional. If set, players must type it before picking a name, which stops people outside
  the room from grabbing names on a public link. Show it on the projector at the start.
- Open `#/admin` on the site and enter the host passcode to become the host.

How identity works: each phone gets a hidden anonymous session; tapping a name locks that name to that phone.
If someone picks the wrong name, or switches phones, the host clicks the name in the admin Players panel to
release it. Signing out after playing keeps the name locked until the host releases it; picking it
again then resumes the same score. Without a join code, anyone with the link could claim a name, so use the join code.

### 4. Run locally
```bash
cp .env.example .env.local     # then fill in URL + anon key (Project Settings → API)
npm install
npm run dev
```
Open the printed address. Pick a name, or go to `#/admin` and enter your host passcode.

### 5. Lifeline videos
Drop three files in `public/videos/` named `fifty-fifty.mp4`, `audience.mp4`, `friend.mp4`
(15-30 s, H.264 mp4 for best phone support). Then set the real length of each clip in milliseconds:
```sql
update public.lifeline_config set pause_ms = 22000 where kind = 'friend';
```
Until the files exist, a "video coming soon" countdown of the same length plays instead.

### 6. Your real questions
Edit `questions/questions.csv` (columns: round, position, category, difficulty, question, a, b, c, d, correct,
explanation, points). The sample questions are placeholders: **replace the `final` ones with questions from your
training.** Quote any cell that contains a comma. Then re-run `python3 scripts/csv_to_sql.py` and paste the new
`supabase/questions.sql` into the SQL Editor. Don't change questions after people have started playing.

### 7. Deploy (GitHub Pages)
1. Create a GitHub repo and push this folder to its `main` branch.
2. Repo → **Settings → Pages** → Source: **GitHub Actions**.
3. Repo → **Settings → Secrets and variables → Actions → Variables** → add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` (the anon key is meant to be public; the database is locked by the SQL in step 2).
4. Push to `main` (or run the workflow from the Actions tab). The site appears at
   `https://<owner>.github.io/<repo>/`. Share that link; every later push redeploys automatically.

Pages sites need a public repo on free GitHub plans. Keep real Final questions out of the repo: load them into
Supabase directly instead of committing `questions.csv`.

## Running the event

| When | What |
|---|---|
| Days before | Warm-up is `open` by default. Send the link and the join code. Watch results in `#/admin`. |
| Before the training | Admin → Warm-up → **Close**. Final stays **Locked**. |
| After the training, everyone in the room | Optional: untick "Show leaderboard to players" for suspense. Admin → Final → **Open**. Put `#/board/final` on the projector. Everyone taps Play. |
| When all are finished | Admin → Final → **Close**. Re-tick the leaderboard. The projector shows the 🏆 winner. |

Host page: `#/admin` (host passcode). Projector: `#/board/final`.

## Notes

- Lifeline results are decided server-side but reach the browser when you click, before the video ends; a
  determined player could peek at the network tab. Fine for a friendly contest; tell me if you need it stricter.
- Quiz answers are never sent to the browser before a question is answered.
