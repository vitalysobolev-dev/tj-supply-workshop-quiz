import { useEffect, useState } from 'react'
import { getState, listRounds } from '../api'
import type { GameState, Round } from '../types'

interface Entry { round: Round; state: GameState | null }

const STATUS_LABEL: Record<Round['status'], string> = {
  locked: 'Not open yet',
  open: 'Open',
  closed: 'Closed',
}

export default function Home() {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const rounds = await listRounds()
        const list = await Promise.all(
          rounds.map(async (round) => ({ round, state: await getState(round.id).catch(() => null) })),
        )
        if (alive) setEntries(list.sort((a, b) => (a.round.id === 'warmup' ? -1 : 1) - (b.round.id === 'warmup' ? -1 : 1)))
      } catch (e) {
        if (alive) setError((e as Error).message)
      }
    }
    void load()
    const t = setInterval(load, 8000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  if (error) return <p className="error pad">{error}</p>
  if (!entries) return <p className="pad muted">Loading…</p>

  return (
    <main className="pad">
      <h1>Pick your round</h1>
      <div className="grid">
        {entries.map(({ round, state }) => {
          const phase = state?.phase ?? 'none'
          const finished = phase === 'finished'
          const inProgress = phase === 'ready' || phase === 'question'
          const canPlay = round.status === 'open' && !finished
          return (
            <div className="card round" key={round.id}>
              <span className={`pill ${round.status}`}>{STATUS_LABEL[round.status]}</span>
              <h2>{round.title}</h2>
              <p className="muted">
                {state?.total ?? '?'} questions · {round.seconds_per_question}s each
                {round.lifelines_enabled ? ' · 3 lifelines' : ''}
              </p>
              {finished && <p className="score">Your score: <b>{state?.score}</b> pts{state?.rank ? ` · rank #${state.rank}` : ''}</p>}
              {inProgress && <p className="muted">In progress: question {state?.position} of {state?.total}</p>}
              <div className="row">
                {canPlay && (
                  <a className="btn primary" href={`#/play/${round.id}`}>{inProgress ? 'Continue' : 'Play'}</a>
                )}
                {(finished || round.status === 'closed') && (
                  <a className="btn" href={`#/play/${round.id}`}>{finished ? 'Results & leaderboard' : 'Leaderboard'}</a>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </main>
  )
}
