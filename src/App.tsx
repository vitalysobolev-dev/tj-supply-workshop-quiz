import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase } from './supabase'
import { getMe } from './api'
import type { Me, RoundId } from './types'
import Login from './components/Login'
import NameForm from './components/NameForm'
import Home from './components/Home'
import Game from './components/Game'
import Board from './components/Board'
import Admin from './components/Admin'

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

export default function App() {
  const hash = useHash()
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [me, setMe] = useState<Me | null>(null)
  const [meError, setMeError] = useState<string | null>(null)

  useEffect(() => {
    if (!configured) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const loadMe = useCallback(async () => {
    try {
      setMeError(null)
      setMe(await getMe())
    } catch (e) {
      setMeError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    if (session) void loadMe()
    else setMe(null)
  }, [session, loadMe])

  if (!configured) {
    return (
      <div className="screen center">
        <div className="card">
          <h1>Setup needed</h1>
          <p>
            Copy <code>.env.example</code> to <code>.env.local</code> and fill in your Supabase URL and anon key,
            then restart <code>npm run dev</code>.
          </p>
        </div>
      </div>
    )
  }

  if (session === undefined) return <div className="screen center">Loading…</div>
  if (!session) return <Login />

  if (meError) {
    return (
      <div className="screen center">
        <div className="card">
          <h1>Can't sign you in</h1>
          <p className="error">{meError}</p>
          <button className="btn" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </div>
    )
  }
  if (!me) return <div className="screen center">Loading…</div>
  if (!me.display_name) return <NameForm email={me.email} onSaved={setMe} />

  const [page, arg] = hash.split('/')

  if (page === 'board' && isRound(arg)) return <Board round={arg} />
  if (page === 'admin' && me.is_admin) return <Admin />

  return (
    <div className="screen">
      <header className="topbar">
        <a className="brand" href="#/">TJ Supply Workshop</a>
        <span className="who">
          {me.display_name}
          {me.is_admin && <a className="link" href="#/admin"> · Admin</a>}
          <button className="link" onClick={() => supabase.auth.signOut()}> · Sign out</button>
        </span>
      </header>
      {page === 'play' && isRound(arg) ? <Game round={arg} /> : <Home />}
    </div>
  )
}
