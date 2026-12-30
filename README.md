# TJ Supply Workshop Quiz

"Who Wants to Be a Millionaire"-style quiz for ~15 people. Mobile-first web app.
Players sign in with a `@unity3d.com` email code, play a **Warm-up** round in advance, then a **Final** round
live in the room. The Final round decides the winner.

- Frontend: React + Vite + TypeScript
- Backend: Supabase (Postgres + email login). All game rules run in the database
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
2. **SQL Editor** → paste all of `supabase/schema.sql` → Run.
3. **SQL Editor** → paste `supabase/seed.sql` → Run. (Edit the admin email in it first if needed.)
4. Generate the question SQL and run it too:
   ```bash
   python3 scripts/csv_to_sql.py
   ```
   Paste `supabase/questions.sql` into the SQL Editor → Run.

### 3. Email login (important)
- **Authentication → Email Templates → Magic Link**: make the body show the code, e.g.
  `Your quiz code is: {{ .Token }}`. (The app asks players to type the code.)
- Supabase's built-in email sender allows only a **few emails per hour**: not enough for 15 people.
  Go to **Authentication → SMTP Settings** and connect a real sender (Resend free tier, or your
  company SMTP). Do this before the workshop and test with 3 colleagues.
- **Authentication → Providers → Email**: keep "Enable email provider" on.

### 4. Run locally
```bash
cp .env.example .env.local     # then fill in URL + anon key (Project Settings → API)
npm install
npm run dev
```
Open the printed address. Sign in with your @unity3d.com email: you are the admin (see `seed.sql`).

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
5. In Supabase → **Authentication → URL Configuration** set the Site URL to that link.

Note: Pages sites are public to anyone with the link on most plans, even for private repos. That's fine here:
only `@unity3d.com` accounts can sign in and no answers are stored in the site.

## Running the event

| When | What |
|---|---|
| Days before | Warm-up is `open` by default. Send the link. Watch results in `#/admin`. |
| Before the training | Admin → Warm-up → **Close**. Final stays **Locked**. |
| After the training, everyone in the room | Optional: untick "Show leaderboard to players" for suspense. Admin → Final → **Open**. Put `#/board/final` on the projector. Everyone taps Play. |
| When all are finished | Admin → Final → **Close**. Re-tick the leaderboard. The projector shows the 🏆 winner. |

Admin page: `#/admin` (only emails in the `admins` table). Projector: `#/board/final`.

## Notes

- Lifeline results are decided server-side but reach the browser when you click, before the video ends; a
  determined player could peek at the network tab. Fine for a friendly contest; tell me if you need it stricter.
- Quiz answers are never sent to the browser before a question is answered.
