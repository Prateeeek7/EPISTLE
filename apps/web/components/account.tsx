'use client'
import { useState } from 'react'
import { api, useAction } from '@/lib/client'
export function Enter() {
  const [mode, setMode] = useState<'in' | 'up'>('up'), { error, pending, run, setError } = useAction()
  return <form className="stack" style={{ gap: 20 }} onSubmit={(e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)); void run(async () => { await api('/auth', 'POST', { mode, ...f }); location.href = '/library' }) }}>
    <h1>{mode === 'up' ? 'Open an account' : 'Welcome back'}</h1>
    {mode === 'up' && <label className="field"><span>Your name</span><input type="text" name="name" autoComplete="name" required /></label>}
    <label className="field"><span>Email</span><input type="email" name="email" autoComplete="email" required /></label>
    <label className="field"><span>Password</span><input type="password" name="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} minLength={mode === 'up' ? 10 : 1} required />{mode === 'up' && <small>At least 10 characters.</small>}</label>
    {error && <p className="error" role="alert">{error}</p>}
    <button className="btn" disabled={pending}>{mode === 'up' ? 'Create account' : 'Sign in'}</button>
    <button type="button" className="link" onClick={() => { setMode(mode === 'up' ? 'in' : 'up'); setError('') }}>{mode === 'up' ? 'I already have an account' : 'I need an account'}</button>
  </form>
}
export const SignOut = () => <button className="link" onClick={async () => { await api('/auth', 'DELETE'); location.href = '/' }}>Sign out</button>
