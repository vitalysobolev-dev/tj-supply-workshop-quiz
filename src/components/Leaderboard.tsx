import { useEffect, useState } from 'react'
import { getLeaderboard } from '../api'
import type { Leaderboard as LB, RoundId } from '../types'

export const fmtTime = (ms: number) => `${(ms / 1000).toFixed(1)}s`

export function useLeaderboard(round: RoundId, everyMs = 4000) {
  const [data, setData] = useState<LB | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const d = await getLeaderboard(round)
        if (alive) { setData(d); setError(null) }
      } catch (e) {
        if (alive) setError((e as Error).message)
      }
    }
    void load()
    const t = setInterval(load, everyMs)
    return () => { alive = false; clearInterval(t) }
  }, [round, everyMs])
  return { data, error }
}

export default function Leaderboard({ round }: { round: RoundId }) {
  const { data, error } = useLeaderboard(round)
  if (error) return <p className="error">{error}</p>
  if (!data) return <p className="muted">Loading leaderboard…</p>
  if (!data.visible) return <p className="muted">The leaderboard is hidden until the reveal. 🤫</p>
  if (data.rows.length === 0) return <p className="muted">No scores yet.</p>
  return (
    <table className="lb">
      <thead>
        <tr><th>#</th><th>Player</th><th>Points</th><th>Time</th><th>Progress</th></tr>
      </thead>
      <tbody>
        {data.rows.map((r, i) => (
          <tr key={i} className={r.is_me ? 'me' : ''}>
            <td>{r.rank}</td>
            <td>{r.name}{r.is_me ? ' (you)' : ''}</td>
            <td><b>{r.score}</b></td>
            <td>{fmtTime(r.total_ms)}</td>
            <td>{r.finished ? '✔ done' : `${r.answered}/${data.total}`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
