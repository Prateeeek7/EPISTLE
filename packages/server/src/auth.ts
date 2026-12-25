import { and, eq, gt } from 'drizzle-orm'
import { digest, hashPassword, newToken, verifyPassword } from './crypto'
import { db } from './db'
import { sessions, users } from './schema'

export const SESSION_DAYS = 30
export class AuthError extends Error {}

async function openSession(userId: string) {
  const token = newToken()
  await db().insert(sessions).values({ tokenHash: digest(token), userId, expiresAt: new Date(Date.now() + SESSION_DAYS * 864e5) })
  return token
}
export async function signUp(input: { email: string; name: string; password: string }) {
  const [u] = await db().insert(users).values({ email: input.email.trim().toLowerCase(), name: input.name.trim(), passwordHash: await hashPassword(input.password) }).onConflictDoNothing().returning()
  if (!u) throw new AuthError('An account with this email already exists. Sign in instead.')
  return openSession(u.id)
}
let decoy: Promise<string> | undefined
export async function signIn(email: string, password: string) {
  const [u] = await db().select().from(users).where(eq(users.email, email.trim().toLowerCase()))
  // Same work either way, so timing does not reveal which emails exist.
  const ok = await verifyPassword(password, u?.passwordHash ?? (await (decoy ??= hashPassword(newToken()))))
  if (!u || !ok) throw new AuthError('That email and password do not match.')
  return openSession(u.id)
}
export async function userFor(token: string | undefined) {
  if (!token) return null
  const [r] = await db().select({ id: users.id, email: users.email, name: users.name }).from(sessions).innerJoin(users, eq(users.id, sessions.userId)).where(and(eq(sessions.tokenHash, digest(token)), gt(sessions.expiresAt, new Date())))
  return r ?? null
}
export const signOut = (token: string) => db().delete(sessions).where(eq(sessions.tokenHash, digest(token)))
