import { useCallback, useEffect, useState } from 'react'
import { adminReset, adminResults, adminSetRound, listRounds } from '../api'
import type { LeaderRow, Round, RoundId } from '../types'
import { fmtTime } from './Leaderboard'

function RoundPanel({ round, onChange }: { round: Round; onChange: () => void }) {
  const [rows, setRows] = useState<LeaderRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [seconds, setSeconds] = useState(round.seconds_per_question)

  const load = useCallback(async () => {
    try { setRows(await adminResults(round.id)); setError(null) } catch (e) { setError((e as Error).message) }
  }, [round.id])

  useEffect(() => {
    void load()
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [load])

  async function patch(p: Parameters<typeof adminSetRound>[1]) {
    try { await adminSetRound(round.id, p); onChange() } catch (e) { setError((e as Error).message) }
  }

  async function reset(email: string) {
    if (!window.confirm(`Reset ${email}'s ${round.title}? They will be able to play it again.`)) return
    try { await adminReset(email, round.id); await load() } catch (e) { setError((e as Error).message) }
  }

  const finished = rows.filter((r) => r.finished)
  const top = finished.length ? finished[0] : null

  return (
    <section className="card">
      <div className="row between">
        <h2>{round.title}</h2>
        <span className={`pill ${round.status}`}>{round.status}</span>
      </div>

      <div className="row wrap">
        <button className="btn" disabled={round.status === 'locked'} onClick={() => patch({ status: 'locked' })}>🔒 Lock</button>
        <button className="btn primary" disabled={round.status === 'open'} onClick={() => patch({ status: 'open' })}>▶ Open</button>
        <button className="btn" disabled={round.status === 'closed'} onClick={() => patch({ status: 'closed' })}>⏹ Close</button>
        <a className="btn" href={`#/board/${round.id}`} target="_blank" rel="noreferrer">📺 Projector view</a>
      </div>

      <div className="row wrap settings">
        <label><input type="checkbox" checked={round.lifelines_enabled} onChange={(e) => patch({ lifelines: e.target.checked })} /> Lifelines</label>
        <label><input type="checkbox" checked={round.leaderboard_visible} onChange={(e) => patch({ visible: e.target.checked })} /> Show leaderboard to players</label>
        <label>
          Seconds/question{' '}
          <input type="number" min={5} max={120} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} />
          <button className="link" onClick={() => patch({ seconds })}> save</button>
        </label>
      </div>

      {top && round.status === 'closed' && (
        <p className="winner small">🏆 Winner: <b>{top.name}</b> ({top.email}) — {top.score} pts, {fmtTime(top.total_ms)}</p>
      )}

      {error && <p className="error">{error}</p>}
      <table className="lb">
        <thead><tr><th>#</th><th>Player</th><th>Email</th><th>Points</th><th>Time</th><th>Progress</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.email}>
              <td>{r.rank}</td><td>{r.name}</td><td>{r.email}</td><td><b>{r.score}</b></td>
              <td>{fmtTime(r.total_ms)}</td><td>{r.finished ? '✔ done' : `${r.answered}`}</td>
              <td><button className="link" onClick={() => reset(r.email!)}>reset</button></td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={7} className="muted">No players yet.</td></tr>}
        </tbody>
      </table>
      <p className="muted small">Ranking: most points, then lowest total time. Exact ties share a rank.</p>
    </section>
  )
}

export default function Admin() {
  const [rounds, setRounds] = useState<Round[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const list = await listRounds()
      const order: RoundId[] = ['warmup', 'final']
      setRounds(list.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)))
    } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { void load() }, [load])

  return (
    <div className="screen">
      <header className="topbar"><a className="brand" href="#/">← TJ Supply Workshop</a><span className="who">Admin</span></header>
      <main className="pad">
        <h1>Host controls</h1>
        {error && <p className="error">{error}</p>}
        {rounds.map((r) => <RoundPanel key={r.id} round={r} onChange={load} />)}
      </main>
    </div>
  )
}
