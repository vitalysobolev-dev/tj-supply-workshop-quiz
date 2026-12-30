import { useLeaderboard, fmtTime } from './Leaderboard'
import type { RoundId } from '../types'

// Full-screen projector view: open  #/board/final  on the room screen.
export default function Board({ round }: { round: RoundId }) {
  const { data, error } = useLeaderboard(round, 2500)
  const rows = data?.rows ?? []
  const winners = data?.status === 'closed' ? rows.filter((r) => r.rank === 1 && r.finished) : []

  return (
    <div className="board">
      <h1>{round === 'final' ? 'Final Round' : 'Warm-up Round'} · Leaderboard</h1>
      {error && <p className="error">{error}</p>}
      {winners.length > 0 && (
        <div className="winner">
          🏆 {winners.map((w) => w.name).join(' & ')}
          <small>{winners[0].score} points · {fmtTime(winners[0].total_ms)}</small>
        </div>
      )}
      {data && !data.visible && <p className="muted big">Scores are hidden… until the reveal! 🥁</p>}
      {data?.visible && rows.length === 0 && <p className="muted big">Waiting for players…</p>}
      <ol className="board-list">
        {rows.slice(0, 15).map((r, i) => (
          <li key={i} className={r.rank === 1 ? 'first' : ''}>
            <span className="pos">{r.rank}</span>
            <span className="nm">{r.name}</span>
            <span className="prog">{r.finished ? '✔' : `${r.answered}/${data?.total}`}</span>
            <span className="pts">{r.score}</span>
          </li>
        ))}
      </ol>
      <a className="link tiny" href="#/">← back to app</a>
    </div>
  )
}
