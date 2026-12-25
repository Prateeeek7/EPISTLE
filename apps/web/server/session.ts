import 'server-only'
import { Book, env, SESSION_DAYS, userFor } from '@epistle/server'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'

const NAME = 'epistle_session'
export const currentUser = cache(async () => userFor((await cookies()).get(NAME)?.value))
export async function requireUser() { return (await currentUser()) ?? redirect('/enter') }
export const requireBook = cache(async (id: string) => (await Book.load(id, (await requireUser()).id)) ?? notFound())
export async function setSession(token: string) { (await cookies()).set(NAME, token, { httpOnly: true, sameSite: 'lax', secure: env().APP_URL.startsWith('https'), path: '/', maxAge: SESSION_DAYS * 86400 }) }
export async function readSession() { return (await cookies()).get(NAME)?.value }
export async function clearSession() { (await cookies()).delete(NAME) }
