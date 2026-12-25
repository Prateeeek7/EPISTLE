import { rateLimit, signIn, signOut, signUp } from '@epistle/server'
import { z } from 'zod'
import { body, guard, HttpError, json, sameOrigin } from '@/server/http'
import { clearSession, readSession, setSession } from '@/server/session'

const Input = z.object({ mode: z.enum(['in', 'up']), email: z.email('Enter a valid email address.').max(254), password: z.string().min(1, 'Enter your password.').max(200), name: z.string().trim().max(80).default('') })
export const POST = (req: Request) => guard(async () => {
  sameOrigin(req)
  const i = await body(req, Input)
  if (!(await rateLimit(`auth:${i.email.toLowerCase()}`, 10, 900))) throw new HttpError(429, 'Too many attempts. Wait fifteen minutes and try again.')
  if (i.mode === 'up' && i.password.length < 10) throw new HttpError(400, 'Choose a password with at least 10 characters.')
  if (i.mode === 'up' && !i.name) throw new HttpError(400, 'Enter your name.')
  await setSession(i.mode === 'up' ? await signUp(i) : await signIn(i.email, i.password))
  return json({ ok: true })
})
export const DELETE = (req: Request) => guard(async () => { sameOrigin(req); const t = await readSession(); if (t) await signOut(t); await clearSession(); return json({ ok: true }) })
