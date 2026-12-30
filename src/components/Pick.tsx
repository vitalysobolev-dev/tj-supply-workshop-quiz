import { useEffect, useState } from 'react'
import { claimPlayer, listRoster } from '../api'
import type { Me, RosterList } from '../types'

export default function Pick({ onClaimed }: { onClaimed: (m: Me) => void }) {
  const [roster, setRoster] = useState<RosterList | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function load() {
    try { setRoster(await listRoster()); setError(null) } catch (e) { setError((e as Error).message) }
  }

  useEffect(() => {
    void load()
    const t = setInterval(load, 6000) // names disappear as others pick them
    return () => clearInterval(t)
  }, [])

  async function pick(id: number, name: string) {
    if (!window.confirm(`Play as ${name}? You can't change this later without the host.`)) return
    setBusy(true)
    setError(null)
    try {
      onClaimed(await claimPlayer(id, code))
    } catch (e) {
      setError((e as Error).message)
      void load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen center">
      <div className="card pick">
        <div className="logo">?</div>
        <h1>Who are you?</h1>
        <p className="muted">Tap your name to join the quiz.</p>

        {roster?.needs_code && (
          <>
            <label>Join code (shown by the host)</label>
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="off" />
          </>
        )}

        {!roster && !error && <p className="muted">Loading…</p>}
        {roster && roster.players.length === 0 && <p className="muted">No players yet. Ask the host to add the list.</p>}

        <div className="names">
          {roster?.players.map((p) => (
            <button key={p.id} className="btn" disabled={p.taken || busy || (roster.needs_code && !code.trim())}
              onClick={() => pick(p.id, p.name)}>
              {p.name}{p.taken ? ' ✓' : ''}
            </button>
          ))}
        </div>

        {error && <p className="error">{error}</p>}
        <p className="muted tiny">Your name is greyed out? Someone is signed in as it. Ask the host to release it.</p>
        <p className="tiny"><a className="link" href="#/admin">Host login</a></p>
      </div>
    </div>
  )
}
