'use client'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'

export async function api<T = any>(path: string, method = 'GET', data?: unknown): Promise<T> {
  let r: Response
  try { r = await fetch(`/api${path}`, { method, ...(data instanceof Blob ? { body: data } : data === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }) }) } catch { throw new Error('Epistle could not be reached. Check that it is still running.') }
  if (r.headers.get('content-type')?.includes('svg')) return (await r.blob()) as T
  const j = await r.json().catch(() => ({}))
  if (r.status === 401 && path !== '/auth') location.href = '/enter'
  if (!r.ok) throw new Error(j.error ?? 'Something went wrong. Try again.')
  return j
}
export interface JobState { id: string; kind: string; status: string; progress: number; step: string; error: string | null; startedAt: string; result: any }
export interface Status { stage: string; chapters: { total: number; written: number }; job: JobState | null }
export const active = (j?: JobState | null) => !!j && (j.status === 'queued' || j.status === 'running')

/** Follow this book's background work; `onEnd` fires once when it stops. */
export function useWork(id: string, onEnd?: (j: JobState) => void) {
  const [status, set] = useState<Status | null>(null), was = useRef<string | null>(null), router = useRouter(), end = useRef(onEnd)
  end.current = onEnd
  const poll = useCallback(async () => {
    try {
      const s = await api<Status>(`/books/${id}/status`); set(s)
      if (active(s.job)) was.current = s.job!.id
      else if (was.current && s.job?.id === was.current) { was.current = null; router.refresh(); end.current?.(s.job) }
    } catch { /* The next poll tries again. */ }
  }, [id, router])
  const busy = active(status?.job)
  useEffect(() => { void poll(); const t = setInterval(poll, busy ? 1300 : 8000); return () => clearInterval(t) }, [poll, busy])
  const start = useCallback(async (kind: string, input: object = {}) => { const { id: job } = await api<{ id: string }>(`/books/${id}/jobs`, 'POST', { kind, input }); was.current = job; await poll() }, [id, poll])
  const stop = useCallback(async () => { await api(`/books/${id}/jobs`, 'DELETE'); was.current = null; await poll(); router.refresh() }, [id, poll, router])
  return { status, job: status?.job ?? null, busy, start, stop }
}
export function useAction() {
  const [error, setError] = useState(''), [pending, setPending] = useState(false)
  const run = useCallback(async (f: () => Promise<unknown>) => { setError(''); setPending(true); try { await f() } catch (e) { setError((e as Error).message) } finally { setPending(false) } }, [])
  return { error, pending, run, setError }
}
