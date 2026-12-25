import 'server-only'
import { AiError } from '@epistle/ai'
import { PressError } from '@epistle/press'
import { AuthError, BusyError, ConflictError, env } from '@epistle/server'
import { NextResponse } from 'next/server'
import { z } from 'zod'

export class HttpError extends Error { constructor(readonly status: number, message: string) { super(message) } }
export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'cache-control': 'no-store' } })

/** Cookies alone must not be enough to change anything: writes have to come from our own pages. */
export function sameOrigin(req: Request) {
  if (['GET', 'HEAD'].includes(req.method)) return
  const origin = req.headers.get('origin')
  if (!origin || ![new URL(env().APP_URL).host, req.headers.get('host')].includes(new URL(origin).host)) throw new HttpError(403, 'This request did not come from Epistle.')
}
export async function guard(run: () => Promise<Response>): Promise<Response> {
  try { return await run() } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    if (e instanceof z.ZodError) return json({ error: e.issues[0]?.message ?? 'Check what you entered and try again.' }, 400)
    if (e instanceof AuthError) return json({ error: e.message }, 401)
    if (e instanceof BusyError || e instanceof ConflictError) return json({ error: e.message }, 409)
    if (e instanceof AiError || e instanceof PressError) return json({ error: e.message }, 422)
    console.error('Request failed:', e instanceof Error ? `${e.name} ${e.stack?.split('\n')[1]?.trim()}` : 'unknown')
    return json({ error: 'Something went wrong on our side. Try again.' }, 500)
  }
}
export async function body<S extends z.ZodType>(req: Request, schema: S): Promise<z.output<S>> {
  let raw: unknown
  try { raw = await req.json() } catch { throw new HttpError(400, 'The request could not be read.') }
  return schema.parse(raw)
}
