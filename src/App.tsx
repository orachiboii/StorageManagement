import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, configurationError } from './supabase'
import Inventory from './Inventory'
import './App.css'

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(configurationError)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  useEffect(() => {
    if (!supabase) return

    let active = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) setSession(nextSession)
    })

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return
      if (sessionError) setError(`Could not check your session: ${sessionError.message}`)
      setSession(data.session)
      setLoading(false)
    }).catch(() => {
      if (!active) return
      setError('Could not connect to Supabase. Check your connection and project settings.')
      setLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setBusy(true)
    setError(null)
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
      if (signInError) {
        setError(`Sign-in failed: ${signInError.message}`)
      } else {
        setPassword('')
      }
    } catch {
      setError('Could not connect to Supabase. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function signOut() {
    if (!supabase) return
    setBusy(true)
    setError(null)
    try {
      const { error: signOutError } = await supabase.auth.signOut()
      if (signOutError) setError(`Sign-out failed: ${signOutError.message}`)
    } catch {
      setError('Could not connect to Supabase. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="shell">
      <header className="brand">
        <span className="brand-mark" aria-hidden="true">S</span>
        <span>Storage Inventory</span>
      </header>
      <section className={session ? 'inventory' : 'card'} aria-labelledby="page-title">
        {!session && <p className="eyebrow">YOUR PERSONAL INVENTORY</p>}
        {loading ? (
          <><h1 id="page-title">Checking your session</h1><p>Please wait...</p></>
        ) : session && supabase ? (
          <Inventory client={supabase} session={session} onSignOut={signOut} signingOut={busy} authError={error} />
        ) : (
          <>
            <h1 id="page-title">Everything in its place.</h1>
            <p>Sign in to your private storage inventory.</p>
            {error && <p className="error" role="alert">{error}</p>}
            <form onSubmit={signIn}>
              <label htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="email" value={email}
                onChange={(event) => setEmail(event.target.value)} required disabled={!supabase || busy} />
              <label htmlFor="password">Password</label>
              <input id="password" type="password" autoComplete="current-password" value={password}
                onChange={(event) => setPassword(event.target.value)} required disabled={!supabase || busy} />
              <button type="submit" disabled={!supabase || busy}>
                {busy ? 'Signing in...' : 'Sign in'}
              </button>
            </form>
            <p className="footnote">This app is for the inventory owner only. Accounts are created in Supabase.</p>
          </>
        )}
      </section>
    </main>
  )
}

export default App
