import { useState } from 'react'
import { becomeAdmin } from '../api'
import type { Me } from '../types'

export default function AdminLogin({ onDone }: { onDone: (m: Me) => void }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try { onDone(await becomeAdmin(code)) } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="screen center">
      <form className="card" onSubmit={submit}>
        <h1>Host login</h1>
        <label>Host passcode</label>
        <input type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
        <button className="btn primary" disabled={busy || !code}>Enter</button>
        {error && <p className="error">{error}</p>}
        <p className="tiny"><a className="link" href="#/">← Back</a></p>
      </form>
    </div>
  )
}
