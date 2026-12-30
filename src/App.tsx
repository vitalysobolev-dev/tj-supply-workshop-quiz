import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase } from './supabase'
import { getMe, releaseMe } from './api'
import type { Me, RoundId } from './types'
import Pick from './components/Pick'
import Home from './components/Home'
import Game from './components/Game'
import Board from './components/Board'
import Admin from './components/Admin'
import AdminLogin from './components/AdminLogin'

function useHash(): string {
  const [hash, setHash] = useState(window.location.hash.replace(/^#\/?/, ''))
  useEffect(() => {
    const onChange = () => setHash(window.location.hash.replace(/^#\/?/, ''))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return hash
}

const isRound = (v: string | undefined): v is RoundId => v === 'warmup' || v === 'final'

function Message({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="screen center">
      <div className="card">
        <h1>{title}</h1>
        <p className="error">{text}</p>
        {children}
      </div>
    </div>
  )
}

export default function App() {
  const hash = useHash()
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Everyone gets an anonymous session automatically; identity comes from picking a name.
  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) return setSession(data.session)
      const { data: anon, error: e } = await supabase.auth.signInAnonymously()
      if (e) setError(e.message)
      setSession(anon?.session ?? null)
    })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => { if (s) setSession(s) })
    return () => data.subscription.unsubscribe()
  }, [])

  const loadMe = useCallback(async () => {
    try {
      setError(null)
      setMe(await getMe())
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    if (session) void loadMe()
  }, [session, loadMe])

  async function signOut() {
    let freed = true
    try { freed = await releaseMe() } catch (e) { window.alert((e as Error).message); return }
    await supabase.auth.signOut()
    const { data } = await supabase.auth.signInAnonymously()
    setMe(null)
    setSession(data.session)
    window.location.hash = '#/'
    if (!freed) {
      window.alert('Signed out. Your name stays locked to your score. To sign back in, ask the host to release your name.')
    }
  }

  if (!configured) {
    return (
      <Message title="Setup needed"
        text="Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (see README) and rebuild." />
    )
  }
  if (session === undefined) return <div className="screen center">Loading…</div>
  if (!session) {
    return (
      <Message title="Can't start" text={error ?? 'Could not create a session.'}>
        <p className="muted">If this says anonymous sign-ins are disabled, enable them in Supabase (see README).</p>
      </Message>
    )
  }
  if (error && !me) return <Message title="Something went wrong" text={error} />
  if (!me) return <div className="screen center">Loading…</div>

  const [page, arg] = hash.split('/')

  // projector and host pages don't need a player name
  if (page === 'board' && isRound(arg)) return <Board round={arg} />
  if (page === 'admin') return me.is_admin ? <Admin onSignOut={signOut} /> : <AdminLogin onDone={setMe} />

  if (!me.display_name) return <Pick onClaimed={setMe} />

  return (
    <div className="screen">
      <header className="topbar">
        <a className="brand" href="#/">TJ Supply Workshop</a>
        <span className="who">
          {me.display_name}
          {me.is_admin && <a className="link" href="#/admin"> · Host</a>}
          <button className="link" onClick={signOut}> · Sign out</button>
        </span>
      </header>
      {page === 'play' && isRound(arg) ? <Game round={arg} /> : <Home />}
    </div>
  )
}
