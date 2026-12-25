import { AiError } from '@epistle/ai'
import { uid, type Block, type JobKind } from '@epistle/domain'
import { bookPdf, coverWrapPdf, makeEpub, PressError } from '@epistle/press'
import { Book, closeDb, ConflictError, db, env, putObject, queue, QUEUE, redis, ROOT, schema } from '@epistle/server'
import { aiFor, drawFor, planBook, pressInput, remember, revise, suggestFront, writeBook, type Ctx, type Revision } from '@epistle/story'
import { UnsupportedExportError } from '@epistle/whatsapp'
import { Worker, type Job } from 'bullmq'
import { and, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { importChat, preparePhoto, type ImportInput } from './import'

env()
const { jobs, projects, sessions } = schema
/** Work that can pick up where it stopped, because each step is saved as it finishes. */
const RESUMABLE: JobKind[] = ['import', 'remember', 'write']

const handlers: Record<JobKind, (b: Book, c: Ctx, input: any) => Promise<unknown>> = {
  import: (b, c, i: ImportInput) => importChat(b, c, i),
  remember, plan: (b, c, i: { frontOnly?: boolean; note?: string }) => (i.frontOnly ? suggestFront(b, c, i.note ?? '') : planBook(b, c)),
  write: (b, c, i) => writeBook(b, c, i), revise: (b, c, i: Revision) => revise(b, c, i),
  async illustrate(b, c, i: { chapterId?: string; blockId?: string; where: 'opening' | 'block' | 'cover'; motif: string; mood: string; ask?: string; rev?: number }) {
    await c.progress(0.2, 'Drawing the illustration')
    const p = await preparePhoto((await drawFor(b, c, i)).bytes), id = randomUUID()
    await db().insert(schema.media).values({ id, projectId: b.id, name: b.vault.seal('media', 'Illustration'), origin: 'ai', kind: 'image', mime: 'image/jpeg', status: 'present', bytes: p.print.length, width: p.width, height: p.height, objectKey: await putObject(b.vault, `media/${id}/print`, p.print), previewKey: await putObject(b.vault, `media/${id}/preview`, p.preview) })
    if (i.where === 'cover') await b.save({ cover: { ...b.cover(), mediaId: id, ...(b.cover().layout === 'photograph' ? {} : { layout: 'plate' as const }) } })
    const ch = i.where === 'cover' ? undefined : (await b.chapters()).find((x) => x.id === i.chapterId)
    if (ch) {
      const block: Block = { id: i.blockId ?? uid(), type: 'illustration', motif: i.motif, mediaId: id, caption: '' }
      await b.saveChapter(ch.id, i.where === 'opening' ? { ...ch.body, openingMediaId: id } : { ...ch.body, blocks: ch.body.blocks.map((x) => (x.id === i.blockId && x.type === 'illustration' ? { ...block, caption: x.caption } : x)) }, { rev: i.rev })
    }
    return { mediaId: id }
  },
  async export(b, c, i: { kinds: ('pdf' | 'print' | 'cover' | 'epub')[] }) {
    await c.progress(0.05, 'Gathering the manuscript')
    const p = await pressInput(b); let pages: number | undefined
    const print = async () => { const r = await bookPdf(p, 'print'); pages = r.pages; return r }
    for (const [n, kind] of i.kinds.entries()) {
      await c.progress(0.1 + 0.85 * (n / i.kinds.length), { pdf: 'Typesetting the book', print: 'Preparing the print edition', cover: 'Fitting the cover to the spine', epub: 'Building the e-book' }[kind])
      const out = kind === 'pdf' ? await bookPdf(p, 'digital') : kind === 'print' ? await print() : kind === 'cover' ? { pdf: await coverWrapPdf(p, pages ?? (await print()).pages), pages } : { pdf: await makeEpub(p, b.id), pages: undefined }
      const id = randomUUID(), objectKey = await putObject(b.vault, `exports/${id}`, out.pdf)
      await db().insert(schema.bookExports).values({ id, projectId: b.id, kind, objectKey, bytes: out.pdf.length, pages: out.pages })
    }
  },
}
/** Only messages written for readers are stored; anything else stays in the server log, without private text. */
function explain(e: unknown) {
  if (e instanceof AiError || e instanceof UnsupportedExportError || e instanceof PressError || e instanceof ConflictError) return e.message
  if (e instanceof Error && e.constructor === Error && e.message.length < 240 && !/[{}\n]|ECONN|failed query/i.test(e.message)) return e.message
  return 'Something went wrong on our side. Your work so far is saved. Try again.'
}
async function handle(job: Job<{ id: string; projectId: string }>) {
  const { id, projectId } = job.data
  const [row] = await db().update(jobs).set({ status: 'running', updatedAt: new Date() }).where(and(eq(jobs.id, id), inArray(jobs.status, ['queued', 'running']))).returning()
  const book = row && (await Book.load(projectId))
  if (!row || !book) return
  const stop = new AbortController()
  const watch = setInterval(async () => { const [s] = await db().select({ status: jobs.status }).from(jobs).where(eq(jobs.id, id)).catch(() => [{ status: 'running' }]); if (!s || s.status === 'cancelled') stop.abort(new Error('stopped')) }, 1500)
  const kind = row.kind as JobKind, state = (row.state as Record<string, unknown>) ?? {}
  const update = (set: Partial<typeof jobs.$inferInsert>) => db().update(jobs).set({ ...set, updatedAt: new Date() }).where(and(eq(jobs.id, id), eq(jobs.status, 'running')))
  try {
    let step = ''
    const paused = (until: Date | null) => update({ step: until ? `Waiting for the free allowance to refill. Continues ${until.toDateString() === new Date().toDateString() ? 'today' : 'tomorrow'} at about ${until.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : step }).then(() => {})
    const needsAi = !['import', 'export'].includes(kind)
    const ctx: Ctx = { ai: needsAi ? aiFor(book, stop.signal, paused) : (undefined as never), signal: stop.signal, state, saveState: async () => { await update({ state }) }, progress: async (progress, now) => { stop.signal.throwIfAborted(); step = now; await update({ progress, step }) } }
    const result = await handlers[kind](book, ctx, book.vault.open('job', row.input!))
    await update({ status: 'done', progress: 1, step: '', result: result ? book.vault.seal('job', result) : null })
  } catch (e) {
    if (stop.signal.aborted) return
    console.error(`[${kind}] ${id} failed: ${e instanceof Error ? e.name : 'error'}`, e instanceof Error ? e.stack?.split('\n').slice(1, 4).join('\n') : '')
    await update({ status: 'failed', error: explain(e) })
  } finally { clearInterval(watch) }
}

/** The computer slept, or the app was closed, in the middle of something. */
async function recover() {
  await rm(join(ROOT, '.data/tmp'), { recursive: true, force: true })
  for (const j of await db().select().from(jobs).where(inArray(jobs.status, ['running', 'queued']))) {
    if (j.status === 'queued' && (await queue().getJob(j.id))) continue
    if (RESUMABLE.includes(j.kind as JobKind) || j.status === 'queued') { await db().update(jobs).set({ status: 'queued' }).where(eq(jobs.id, j.id)); await queue().add(j.kind, { id: j.id, projectId: j.projectId }, { jobId: `${j.id}-${Date.now()}`, attempts: 1, removeOnComplete: true, removeOnFail: true }) }
    else await db().update(jobs).set({ status: 'failed', error: 'Epistle was closed before this finished. Nothing was lost. Start it again when you are ready.' }).where(eq(jobs.id, j.id))
  }
}
async function sweep() {
  await db().delete(sessions).where(lt(sessions.expiresAt, new Date()))
  const due = await db().select({ id: projects.id }).from(projects).where(and(isNotNull(projects.retentionDays), isNull(projects.conversationDeletedAt), sql`${projects.createdAt} + make_interval(days => ${projects.retentionDays}) < now()`))
  for (const { id } of due) { const b = await Book.load(id); if (b) { await b.forgetConversation(); console.log(`Deleted the conversation behind ${id}, as its owner asked.`) } }
}

await recover()
const worker = new Worker(QUEUE, handle, { connection: redis().duplicate(), concurrency: 2, lockDuration: 120_000, maxStalledCount: 0 })
worker.on('error', (e) => console.error('Worker:', e.name))
await sweep().catch((e) => console.error('Sweep failed:', e.name))
const timer = setInterval(() => sweep().catch((e) => console.error('Sweep failed:', e.name)), 3_600_000)
console.log('Epistle worker is ready.')
for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, async () => { clearInterval(timer); await Promise.race([worker.close(), new Promise((r) => setTimeout(r, 4000))]); await closeDb()
  // Let the process end by itself: a hard exit aborts the search model's threads. The timer is only a safety net.
  process.exitCode = 0; setTimeout(() => process.exit(0), 5000).unref() })
