import { useCallback, useEffect, useState } from 'react'
import { adminAddRoster, adminRelease, adminRemove, adminReset, adminResults, adminRoster, adminSetRound, listRounds } from '../api'
import type { LeaderRow, RosterEntry, Round, RoundId } from '../types'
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

  async function reset(rosterId: number | undefined, name: string) {
    if (rosterId === undefined) return
    if (!window.confirm(`Reset ${name}'s ${round.title}? They will be able to play it again.`)) return
    try { await adminReset(rosterId, round.id); await load() } catch (e) { setError((e as Error).message) }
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
        <p className="winner small">🏆 Winner: <b>{top.name}</b> — {top.score} pts, {fmtTime(top.total_ms)}</p>
      )}

      {error && <p className="error">{error}</p>}
      <table className="lb">
        <thead><tr><th>#</th><th>Player</th><th>Points</th><th>Time</th><th>Progress</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.roster_id ?? r.name}>
              <td>{r.rank}</td><td>{r.name}</td><td><b>{r.score}</b></td>
              <td>{fmtTime(r.total_ms)}</td><td>{r.finished ? '✔ done' : `${r.answered}`}</td>
              <td><button className="link" onClick={() => reset(r.roster_id, r.name)}>reset</button></td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">No players yet.</td></tr>}
        </tbody>
      </table>
      <p className="muted small">Ranking: most points, then lowest total time. Exact ties share a rank.</p>
    </section>
  )
}

function RosterPanel() {
  const [list, setList] = useState<RosterEntry[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try { setList(await adminRoster()); setError(null) } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => {
    void load()
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [load])

  async function add() {
    const names = text.split(/[\n,]+/).map((n) => n.trim()).filter(Boolean)
    if (!names.length) return
    try { await adminAddRoster(names); setText(''); await load() } catch (e) { setError((e as Error).message) }
  }

  async function release(p: RosterEntry) {
    if (!window.confirm(`Release ${p.name}? Their phone is signed out of this name and it becomes free to pick.`)) return
    try { await adminRelease(p.id); await load() } catch (e) { setError((e as Error).message) }
  }

  async function remove(p: RosterEntry) {
    if (!window.confirm(`Remove ${p.name} from the player list? Their scores in all rounds are deleted. This can't be undone.`)) return
    try { await adminRemove(p.id); await load() } catch (e) { setError((e as Error).message) }
  }

  return (
    <section className="card">
      <h2>Players ({list.filter((p) => p.taken).length}/{list.length} joined)</h2>
      <table className="lb">
        <tbody>
          {list.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              <td>{p.taken ? '✓ joined' : <span className="muted">not joined</span>}</td>
              <td>
                {p.taken && <button className="link" onClick={() => release(p)}>release</button>}
                {' '}
                <button className="link danger" onClick={() => remove(p)}>remove</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <label>Add players (one per line or comma separated)</label>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} />
      <button className="btn" onClick={add} disabled={!text.trim()}>Add</button>
      {error && <p className="error">{error}</p>}
      <p className="muted small">A joined name is locked to one phone. If someone picked the wrong name or lost their phone, click release. Remove deletes the name and their scores.</p>
    </section>
  )
}

export default function Admin({ onSignOut }: { onSignOut: () => void }) {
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
      <header className="topbar"><a className="brand" href="#/">← TJ Supply Workshop</a><span className="who">Host <button className="link" onClick={onSignOut}> · Sign out</button></span></header>
      <main className="pad">
        <h1>Host controls</h1>
        {error && <p className="error">{error}</p>}
        <RosterPanel />
        {rounds.map((r) => <RoundPanel key={r.id} round={r} onChange={load} />)}
      </main>
    </div>
  )
}
