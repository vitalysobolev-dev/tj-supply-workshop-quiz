import { useState } from 'react'
import { ALLOWED_DOMAIN, supabase } from '../supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const clean = email.trim().toLowerCase()

  async function sendCode(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!clean.endsWith(ALLOWED_DOMAIN)) {
      setError(`Please use your ${ALLOWED_DOMAIN} email address.`)
      return
    }
    setBusy(true)
    const { error } = await supabase.auth.signInWithOtp({ email: clean, options: { shouldCreateUser: true } })
    setBusy(false)
    if (error) setError(error.message)
    else setSent(true)
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const { error } = await supabase.auth.verifyOtp({ email: clean, token: code.trim(), type: 'email' })
    setBusy(false)
    if (error) setError(error.message)
  }

  return (
    <div className="screen center">
      <div className="card login">
        <div className="logo">?</div>
        <h1>TJ Supply Workshop Quiz</h1>
        <p className="muted">Who wants to be a Supply Champion?</p>
        {!sent ? (
          <form onSubmit={sendCode}>
            <label>Your work email</label>
            <input
              type="email" inputMode="email" autoComplete="email" required autoFocus
              placeholder={`name${ALLOWED_DOMAIN}`} value={email} onChange={(e) => setEmail(e.target.value)}
            />
            <button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Email me a code'}</button>
          </form>
        ) : (
          <form onSubmit={verify}>
            <label>Enter the code we emailed to {clean}</label>
            <input
              inputMode="numeric" autoComplete="one-time-code" required autoFocus maxLength={8}
              placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
            <button className="btn primary" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Sign in'}</button>
            <button type="button" className="link" onClick={() => { setSent(false); setCode('') }}>Use a different email</button>
          </form>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  )
}
