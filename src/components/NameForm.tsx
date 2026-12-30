import { useState } from 'react'
import { ensurePlayer } from '../api'
import type { Me } from '../types'

function guessName(email: string): string {
  return email
    .split('@')[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join(' ')
}

export default function NameForm({ email, onSaved }: { email: string; onSaved: (m: Me) => void }) {
  const [name, setName] = useState(guessName(email))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onSaved(await ensurePlayer(name))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen center">
      <form className="card" onSubmit={save}>
        <h1>Welcome!</h1>
        <p className="muted">This name appears on the leaderboard.</p>
        <label>Display name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoFocus />
        <button className="btn primary" disabled={busy}>Continue</button>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  )
}
