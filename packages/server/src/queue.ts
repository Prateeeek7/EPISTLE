import type { JobKind } from '@epistle/domain'
import { Queue } from 'bullmq'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { Redis } from 'ioredis'
import type { Vault } from './crypto'
import { db } from './db'
import { env } from './env'
import { jobs } from './schema'

export const QUEUE = 'epistle'
const g = globalThis as unknown as { __epistleRedis?: Redis; __epistleQueue?: Queue }
export const redis = () => (g.__epistleRedis ??= new Redis(env().REDIS_URL, { maxRetriesPerRequest: null }))
export const queue = () => (g.__epistleQueue ??= new Queue(QUEUE, { connection: redis() }))

export class BusyError extends Error { constructor() { super('Epistle is already working on this book. Wait for it to finish, or stop it first.') } }

/** Only ids travel through Redis. Inputs are sealed in Postgres, so the queue never holds private text. */
export async function enqueue(vault: Vault, kind: JobKind, input: unknown = {}) {
  const id = randomUUID()
  await db().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${vault.projectId}))`)
    const busy = await tx.select({ id: jobs.id }).from(jobs).where(and(eq(jobs.projectId, vault.projectId), inArray(jobs.status, ['queued', 'running']), ...(kind === 'export' ? [eq(jobs.kind, 'export')] : [sql`${jobs.kind} <> 'export'`]))).limit(1)
    if (busy.length) throw new BusyError()
    await tx.insert(jobs).values({ id, projectId: vault.projectId, kind, input: vault.seal('job', input) })
  })
  await queue().add(kind, { id, projectId: vault.projectId }, { jobId: id, attempts: 1, removeOnComplete: 200, removeOnFail: 200 })
  return id
}

export async function rateLimit(bucket: string, max: number, seconds: number) {
  const key = `rl:${bucket}`
  const n = await redis().incr(key)
  if (n === 1) await redis().expire(key, seconds)
  return n <= max
}
