import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { beginQuestion, getState, listLifelines, playLifeline, startAttempt, submitAnswer } from '../api'
import { CHOICES } from '../types'
import type { AnswerResult, Choice, GameState, LifelineConfig, LifelineKind, RoundId } from '../types'
import Leaderboard, { fmtTime } from './Leaderboard'
import VideoModal from './VideoModal'

const FRIEND_LINE = { sure: "I'm sure it's", fairly: 'I think it is', unsure: "Hmm, I'm not sure… maybe" } as const
const LIFELINE_ICON: Record<LifelineKind, string> = { fifty_fifty: '½', audience: '👥', friend: '📞' }
const LIFELINE_ORDER: LifelineKind[] = ['fifty_fifty', 'audience', 'friend']

export default function Game({ round }: { round: RoundId }) {
  const [gs, setGs] = useState<GameState | null>(null)
  const [cfgs, setCfgs] = useState<LifelineConfig[]>([])
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Choice | null>(null)
  const [result, setResult] = useState<AnswerResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [video, setVideo] = useState<{ cfg: LifelineConfig; frozen: number } | null>(null)
  const [, setTick] = useState(0)
  const submitting = useRef(false)

  const refresh = useCallback(async () => {
    try {
      setGs(await getState(round))
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [round])

  useEffect(() => {
    void refresh()
    listLifelines().then(setCfgs).catch(() => undefined)
  }, [refresh])

  // Server tells us how much time is left; we count down locally from that.
  const deadline = useMemo(() => Date.now() + (gs?.remaining_ms ?? 0), [gs])
  const inQuestion = gs?.phase === 'question' && !result
  const remaining = video ? video.frozen : Math.max(0, deadline - Date.now())

  useEffect(() => {
    if (!inQuestion) return
    const t = setInterval(() => setTick((n) => n + 1), 200)
    return () => clearInterval(t)
  }, [inQuestion])

  const doSubmit = useCallback(async (choice: Choice | null) => {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    try {
      setResult(await submitAnswer(round, choice))
    } catch (e) {
      setError((e as Error).message)
      await refresh()
      setTimeout(() => { submitting.current = false }, 2000)
    } finally {
      setBusy(false)
    }
  }, [round, refresh])

  // Time ran out: record a timeout (no points) and show the reveal.
  useEffect(() => {
    if (inQuestion && !video && remaining <= 0) void doSubmit(null)
  })

  async function start() {
    setBusy(true)
    try { setGs(await startAttempt(round)); setError(null) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  async function begin() {
    setBusy(true)
    try { setGs(await beginQuestion(round)); setError(null) } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  async function next() {
    setBusy(true)
    try {
      if (result?.finished) {
        setResult(null); setSelected(null); submitting.current = false
        await refresh()
      } else {
        const s = await beginQuestion(round)
        setResult(null); setSelected(null); submitting.current = false
        setGs(s)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function lifeline(kind: LifelineKind) {
    const cfg = cfgs.find((c) => c.kind === kind)
    if (!cfg || busy || video) return
    setBusy(true)
    const frozen = remaining
    try {
      await playLifeline(round, kind) // result is stored on the server...
      setVideo({ cfg, frozen })       // ...and revealed once the clip finishes
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function videoDone() {
    setVideo(null)
    await refresh()
  }

  if (!gs) return <p className="pad muted">{error ?? 'Loading…'}</p>

  const r = gs.round
  const q = gs.question
  const secs = r.seconds_per_question
  const effect = (k: LifelineKind) => {
    const u = gs.lifelines?.[k]
    return u && q && u.question_id === q.id ? u.result : null
  }
  const hidden = effect('fifty_fifty')?.hide ?? []
  const audience = effect('audience')
  const friend = effect('friend')

  // ---- no attempt yet / finished ----
  if (gs.phase === 'none') {
    return (
      <main className="pad narrow">
        <h1>{r.title}</h1>
        {r.status === 'open' ? (
          <div className="card">
            <h2>How it works</h2>
            <ul>
              <li>{gs.total} questions, four answers each, {secs} seconds per question.</li>
              <li>Points go up with every question. Answer fast for a speed bonus (up to +50%).</li>
              <li>A wrong answer scores 0 — but you keep playing.</li>
              {r.lifelines_enabled && <li>Three lifelines, each usable once: 50:50, Ask the Audience, Phone a Friend.</li>}
              <li>You get <b>one attempt</b>. If you refresh, you resume where you left off.</li>
            </ul>
            <button className="btn primary big" onClick={start} disabled={busy}>Start</button>
          </div>
        ) : r.status === 'locked' ? (
          <div className="card"><p>This round isn't open yet. Hang tight! ⏳</p></div>
        ) : (
          <div className="card"><h2>Final standings</h2><Leaderboard round={round} /></div>
        )}
        {error && <p className="error">{error}</p>}
        <p><a className="link" href="#/">← Back</a></p>
      </main>
    )
  }

  if (gs.phase === 'finished') {
    return (
      <main className="pad narrow">
        <h1>{r.title}</h1>
        <div className="card center-text">
          <p className="muted">You scored</p>
          <p className="bigscore">{gs.score}</p>
          <p>{gs.rank ? `Rank #${gs.rank} · ` : ''}total time {fmtTime(gs.total_ms ?? 0)}</p>
        </div>
        <div className="card"><h2>Leaderboard</h2><Leaderboard round={round} /></div>
        <p><a className="link" href="#/">← Back</a></p>
      </main>
    )
  }

  // ---- in progress ----
  const closedMidGame = r.status !== 'open' && !result

  return (
    <main className="pad narrow">
      {video && <VideoModal cfg={video.cfg} onDone={videoDone} />}

      <div className="statusbar">
        <span>Question <b>{gs.position}</b>/{gs.total}</span>
        <span className="gold">{gs.points} pts</span>
        <span>Score <b>{result ? result.score : gs.score}</b></span>
      </div>
      <div className="dots">
        {Array.from({ length: gs.total }, (_, i) => (
          <i key={i} className={i + 1 < (gs.position ?? 0) ? 'done' : i + 1 === gs.position ? 'cur' : ''} />
        ))}
      </div>

      {closedMidGame && <div className="card"><p>This round has been closed by the host.</p></div>}

      {!closedMidGame && gs.phase === 'ready' && (
        <div className="card center-text">
          <h2>Question {gs.position} is worth {gs.points} points</h2>
          <p className="muted">The clock starts when you tap the button.</p>
          <button className="btn primary big" onClick={begin} disabled={busy}>Show question</button>
        </div>
      )}

      {!closedMidGame && q && (
        <>
          <div className={`timer ${remaining <= 8000 && !result ? 'warn' : ''}`}>
            <div className="bar" style={{ width: `${result ? 0 : Math.min(100, (remaining / (secs * 1000)) * 100)}%` }} />
            <span>{result ? '—' : Math.ceil(remaining / 1000)}</span>
          </div>

          <div className="question">
            {q.category && <small className="muted">{q.category}</small>}
            <h2>{q.body}</h2>
          </div>

          {friend?.suggestion && !result && (
            <div className="bubble">
              📞 {FRIEND_LINE[friend.confidence ?? 'fairly']} <b>{friend.suggestion.toUpperCase()}</b>
            </div>
          )}

          <div className="options">
            {CHOICES.map((c) => {
              const isHidden = hidden.includes(c)
              let cls = 'opt'
              if (result) {
                if (c === result.correct_choice) cls += ' correct'
                else if (c === result.your_choice) cls += ' wrong'
              } else if (selected === c) cls += ' selected'
              if (isHidden) cls += ' hidden'
              const pct = audience?.[c]
              return (
                <button
                  key={c} className={cls}
                  disabled={isHidden || !!result || busy || !!video || remaining <= 0}
                  onClick={() => setSelected(c)}
                >
                  <span className="letter">{c.toUpperCase()}:</span>
                  <span className="text">{isHidden ? '' : q.options[c]}</span>
                  {typeof pct === 'number' && !result && !isHidden && (
                    <span className="aud"><i style={{ width: `${pct}%` }} /><em>{pct}%</em></span>
                  )}
                </button>
              )
            })}
          </div>

          {!result && (
            <>
              <button
                className="btn primary big" disabled={!selected || busy || !!video || remaining <= 0}
                onClick={() => selected && doSubmit(selected)}
              >
                {selected ? `Final answer: ${selected.toUpperCase()}` : 'Pick an answer'}
              </button>

              {r.lifelines_enabled && (
                <div className="lifelines">
                  {LIFELINE_ORDER.map((k) => {
                    const cfg = cfgs.find((c) => c.kind === k)
                    const used = Boolean(gs.lifelines?.[k])
                    return (
                      <button key={k} className="lifeline" disabled={used || busy || !!video || !cfg || remaining <= 0}
                        onClick={() => lifeline(k)} title={cfg?.label}>
                        <span className="ico">{LIFELINE_ICON[k]}</span>
                        <small>{cfg?.label ?? k}</small>
                        {used && <span className="x">✕</span>}
                      </button>
                    )
                  })}
                </div>
              )}
            </>
          )}

          {result && (
            <div className={`card reveal ${result.correct ? 'good' : 'bad'}`}>
              <h2>
                {result.your_choice === null ? "⏰ Time's up!" : result.correct ? '✅ Correct!' : '❌ Not quite'}
                {result.correct && <span className="gold"> +{result.points}</span>}
              </h2>
              {result.explanation && <p>{result.explanation}</p>}
              <button className="btn primary big" onClick={next} disabled={busy}>
                {result.finished ? 'See my results' : 'Next question'}
              </button>
            </div>
          )}
        </>
      )}

      {error && <p className="error">{error}</p>}
    </main>
  )
}
