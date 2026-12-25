import 'server-only'
import { currentProvider } from '@epistle/ai'
import { ChapterBody, CoverSpec, JOB_KINDS, Matter, StorySettings, type Block, type JobKind } from '@epistle/domain'
import { coverSvg, bookPdf, preflight } from '@epistle/press'
import { Book, db, deletePrefix, enqueue, env, getObject, putObject, rateLimit, schema, type Snapshot } from '@epistle/server'
import { pressInput, Recall, toPassages } from '@epistle/story'
import { and, desc, eq, inArray, max } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { Readable, Transform } from 'node:stream'
import sharp from 'sharp'
import { z } from 'zod'
import { body, HttpError, json } from './http'

type Handler = (book: Book, req: Request, args: string[]) => Promise<Response>
const { jobs, chapters, memories, media, participants, bookExports } = schema
const file = (data: Buffer | Readable, type: string, extra: Record<string, string> = {}) => new Response((data instanceof Readable ? Readable.toWeb(data) : new Uint8Array(data)) as BodyInit, { headers: { 'content-type': type, 'cache-control': 'private, no-store', ...extra } })
const missing = (what: string): never => { throw new HttpError(404, `That ${what} no longer exists.`) }

const Patch = z.object({ settings: StorySettings.partial(), matter: Matter.partial(), cover: CoverSpec.partial(), people: z.array(z.object({ id: z.uuid(), alias: z.string().trim().min(1, 'Every person needs a name.').max(80), isSelf: z.boolean() })).max(200), consent: z.object({ ai: z.boolean(), images: z.boolean() }), retentionDays: z.number().int().min(1).max(3650).nullable() }).partial()

/** Follow a changed name through the narration. Quoted messages are never altered. */
async function renameIn(book: Book, pairs: [string, string][]) {
  const list = await book.chapters()
  if (!list.length || !pairs.length) return
  const map = new Map(pairs), re = new RegExp(`(?<![\\p{L}\\p{N}])(${pairs.map(([a]) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\p{N}])`, 'gu')
  const swap = (t: string) => t.replace(re, (m) => map.get(m)!)
  await book.snapshot('Before changing names', 'auto')
  for (const c of list) await book.saveChapter(c.id, { ...c.body, title: swap(c.body.title), brief: swap(c.body.brief), summary: swap(c.body.summary), blocks: c.body.blocks.map((b) => (b.type === 'prose' ? { ...b, text: swap(b.text) } : b.type === 'photo' || b.type === 'illustration' ? { ...b, caption: swap(b.caption) } : b)) })
  const m = book.matter()
  await book.save({ matter: { ...m, title: swap(m.title), subtitle: swap(m.subtitle), author: swap(m.author), dedication: swap(m.dedication), description: swap(m.description), arc: swap(m.arc), opening: swap(m.opening), calendar: m.calendar.map((x) => ({ ...x, title: swap(x.title) })) }, cover: { ...book.cover(), blurb: swap(book.cover().blurb) } })
}
/** A paragraph the writer has changed is theirs; the old verdict no longer describes it. */
function markEdited(before: Block[], after: Block[]): Block[] {
  const old = new Map(before.map((b) => [b.id, b]))
  return after.map((b) => { if (b.type !== 'prose') return b; const o = old.get(b.id); return o?.type === 'prose' ? (o.text === b.text ? { ...b, check: o.check, sources: o.sources } : { ...b, sources: o.sources, check: { status: 'edited', note: '' } }) : { ...b, sources: [], check: { status: 'edited', note: '' } } })
}
const chapterOf = async (book: Book, id: string) => (await book.chapters()).find((c) => c.id === id) ?? missing('chapter')
const JobInput = z.object({ kind: z.enum(JOB_KINDS), input: z.record(z.string(), z.unknown()).default({}) })
const JOB_SCHEMAS: Partial<Record<JobKind, z.ZodType>> = {
  import: z.object({ dateOrder: z.enum(['DMY', 'MDY', 'YMD']).optional() }), remember: z.object({}),
  plan: z.object({ frontOnly: z.boolean().optional(), note: z.string().max(600).optional() }),
  write: z.object({ chapterIds: z.array(z.uuid()).max(60).optional(), note: z.string().max(1500).optional() }),
  revise: z.object({ chapterId: z.uuid(), mode: z.enum(['blocks', 'ending', 'title']), blockIds: z.array(z.string()).max(80).optional(), instruction: z.string().max(1500).optional(), rev: z.number().int() }),
  illustrate: z.object({ chapterId: z.uuid().optional(), blockId: z.string().optional(), where: z.enum(['opening', 'block', 'cover']), motif: z.string().max(40), mood: z.string().max(200).default(''), ask: z.string().max(300).optional(), rev: z.number().int().optional() }),
  export: z.object({ kinds: z.array(z.enum(['pdf', 'print', 'cover', 'epub'])).min(1).max(4) }),
}
async function uploads(book: Book) { return book.vault.maybe<{ key: string; name: string }[]>('uploads', book.row.uploadName) ?? [] }

export const routes: Record<string, Handler> = {
  async 'PATCH '(book, req) {
    const p = await body(req, Patch)
    if (p.people) {
      const now = await book.people(), renamed: [string, string][] = []
      for (const x of p.people) { const o = now.find((n) => n.id === x.id); if (!o) continue; if (o.alias !== x.alias) renamed.push([o.alias, x.alias]); await db().update(participants).set({ alias: book.vault.seal('person', x.alias), isSelf: x.isSelf }).where(and(eq(participants.id, x.id), eq(participants.projectId, book.id))) }
      await renameIn(book, renamed)
    }
    if (p.consent) await book.patchRow({ consentAi: p.consent.ai, consentImages: p.consent.images, consentProvider: currentProvider().id, consentAt: new Date() })
    if (p.retentionDays !== undefined) await book.patchRow({ retentionDays: p.retentionDays })
    await book.save({ ...(p.settings ? { settings: StorySettings.parse({ ...book.settings(), ...p.settings }) } : {}), ...(p.matter ? { matter: Matter.parse({ ...book.matter(), ...p.matter }) } : {}), ...(p.cover ? { cover: CoverSpec.parse({ ...book.cover(), ...p.cover }) } : {}) })
    return json({ ok: true })
  },
  async 'DELETE '(book) { await book.destroy(); return json({ ok: true }) },
  async 'DELETE conversation'(book) { await book.forgetConversation(); return json({ ok: true }) },

  async 'PUT upload'(book, req) {
    const name = new URL(req.url).searchParams.get('name') ?? 'chat', max = env().MAX_UPLOAD_MB * 1048576
    if (!/\.(txt|zip)$/i.test(name)) throw new HttpError(415, 'Upload the .txt or .zip file that WhatsApp creates.')
    if (!req.body) throw new HttpError(400, 'The file was empty.')
    let n = 0
    const count = new Transform({ transform(c, _e, cb) { n += c.length; cb(n > max ? new HttpError(413, `This file is larger than ${Math.round(max / 1073741824)} GB. Export the chat without media, or split it.`) : null, c) } })
    const key = await putObject(book.vault, `upload/${randomUUID()}`, Readable.fromWeb(req.body as never).on('error', (e) => count.destroy(e)).pipe(count))
    if (!n) throw new HttpError(400, 'The file was empty.')
    await book.patchRow({ uploadKey: `${book.id}/upload/`, uploadName: book.vault.seal('uploads', [...(await uploads(book)), { key, name }]) })
    return json({ ok: true })
  },
  async 'DELETE upload'(book) { await deletePrefix(`${book.id}/upload/`); await book.patchRow({ uploadKey: null, uploadName: null }); return json({ ok: true }) },

  async 'GET status'(book) {
    const [j] = await db().select().from(jobs).where(eq(jobs.projectId, book.id)).orderBy(desc(jobs.createdAt)).limit(1)
    const written = await db().select({ status: chapters.status }).from(chapters).where(eq(chapters.projectId, book.id))
    return json({ stage: book.row.stage, chapters: { total: written.length, written: written.filter((c) => c.status === 'written').length }, job: j ? { id: j.id, kind: j.kind, status: j.status, progress: j.progress, step: j.step, error: j.error, startedAt: j.createdAt, result: j.status === 'done' ? book.vault.maybe('job', j.result) : null } : null })
  },
  async 'POST jobs'(book, req) {
    const { kind, input } = await body(req, JobInput), parsed = JOB_SCHEMAS[kind]!.parse(input)
    if (!(await rateLimit(`jobs:${book.row.userId}`, 120, 3600))) throw new HttpError(429, 'That is a lot of requests in an hour. Take a short break and try again.')
    if (kind === 'import') { const list = await uploads(book); if (!list.length || !book.row.uploadKey) throw new HttpError(400, 'Upload your WhatsApp export first.'); return json({ id: await enqueue(book.vault, kind, { ...(parsed as object), uploads: list }) }, 202) }
    return json({ id: await enqueue(book.vault, kind, parsed) }, 202)
  },
  async 'DELETE jobs'(book) { await db().update(jobs).set({ status: 'cancelled', updatedAt: new Date() }).where(and(eq(jobs.projectId, book.id), inArray(jobs.status, ['queued', 'running']))); return json({ ok: true }) },

  async 'POST memories'(book, req) {
    const m = await body(req, z.object({ title: z.string().trim().min(1, 'Give this memory a title.').max(160), summary: z.string().trim().min(1, 'Describe what happened.').max(2000), date: z.iso.date('Choose a date.') }))
    const [r] = await db().insert(memories).values({ projectId: book.id, kind: 'shared_experience', from: `${m.date}T12:00:00`, to: `${m.date}T12:00:00`, significance: 8, seqs: [], byUser: true, body: book.vault.seal('memory', { title: m.title, summary: m.summary, tone: '', themes: [], people: [] }) }).returning({ id: memories.id })
    return json(r, 201)
  },
  async 'PATCH memories/:id'(book, req, [id]) {
    const p = await body(req, z.object({ excluded: z.boolean(), title: z.string().trim().min(1).max(160), summary: z.string().trim().min(1).max(2000), note: z.string().max(1500) }).partial())
    const m = (await book.memories()).find((x) => x.id === id) ?? missing('memory')
    const { title, summary, tone, themes, people, note } = { ...m, ...p }
    await db().update(memories).set({ ...(p.excluded === undefined ? {} : { excluded: p.excluded }), body: book.vault.seal('memory', { title, summary, tone, themes, people, note }) }).where(and(eq(memories.id, id!), eq(memories.projectId, book.id)))
    return json({ ok: true })
  },
  async 'DELETE memories/:id'(book, _r, [id]) { await db().delete(memories).where(and(eq(memories.id, id!), eq(memories.projectId, book.id), eq(memories.byUser, true))); return json({ ok: true }) },

  /** The original messages behind a passage, with a little of what surrounds them. */
  async 'GET sources'(book, req) {
    const seqs = (new URL(req.url).searchParams.get('seqs') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 0).slice(0, 200)
    const cited = new Set(seqs), near = [...new Set(seqs.flatMap((s) => [s - 2, s - 1, s, s + 1, s + 2]))].filter((s) => s >= 0)
    const names = new Map((await book.people()).map((p) => [p.id, p.alias]))
    return json({ forgotten: !!book.row.conversationDeletedAt, messages: (await book.messages(near)).map((m) => ({ ...m, who: m.personId ? names.get(m.personId) : 'WhatsApp', cited: cited.has(m.seq) })) })
  },
  async 'GET search'(book, req) {
    const q = (new URL(req.url).searchParams.get('q') ?? '').slice(0, 200)
    if (q.trim().length < 2) return json({ messages: [] })
    const names = new Map((await book.people()).map((p) => [p.id, p.alias])), words = q.toLowerCase().match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? []
    const hits = await new Recall(toPassages(await book.messages())).search(q, 12)
    return json({ messages: hits.flatMap((p) => p.messages.filter((m) => m.kind !== 'system' && words.some((w) => m.text.toLowerCase().includes(w)))).slice(0, 60).sort((a, b) => a.seq - b.seq).map((m) => ({ ...m, who: m.personId ? names.get(m.personId) : 'WhatsApp', cited: true })) })
  },

  async 'GET chapters'(book) { return json({ chapters: await book.chapters() }) },
  async 'POST chapters'(book, req) {
    const { title } = await body(req, z.object({ title: z.string().trim().min(1).max(200) }))
    const [m] = await db().select({ p: max(chapters.position) }).from(chapters).where(eq(chapters.projectId, book.id)), id = randomUUID()
    await db().insert(chapters).values({ id, projectId: book.id, position: (m?.p ?? -1) + 1, body: book.vault.seal('chapter', ChapterBody.parse({ title })) })
    // Books made entirely by hand skip the AI stages.
    if (!['planned', 'written'].includes(book.row.stage)) await book.save({ stage: 'planned' })
    return json({ id }, 201)
  },
  async 'PUT chapters/order'(book, req) {
    const { ids } = await body(req, z.object({ ids: z.array(z.uuid()).max(60) })), now = await book.chapters()
    if (ids.length !== now.length || now.some((c) => !ids.includes(c.id))) throw new HttpError(409, 'The chapter list changed. Reload and try again.')
    await book.autoSnapshot()
    await db().transaction(async (tx) => { for (const [i, id] of ids.entries()) await tx.update(chapters).set({ position: i }).where(and(eq(chapters.id, id), eq(chapters.projectId, book.id))) })
    return json({ ok: true })
  },
  async 'PUT chapters/:id'(book, req, [id]) {
    const { rev, body: next, written, confirmed } = await body(req, z.object({ rev: z.number().int(), body: ChapterBody, written: z.boolean().optional(), confirmed: z.array(z.string()).max(50).default([]) })), cur = await chapterOf(book, id!)
    await book.autoSnapshot()
    const blocks = markEdited(cur.body.blocks, next.blocks).map((b) => (b.type === 'prose' && confirmed.includes(b.id) ? { ...b, check: { status: 'edited' as const, note: 'You confirmed that this is true.' } } : b))
    return json({ rev: await book.saveChapter(id!, { ...next, blocks }, { rev, ...(written ? { status: 'written' } : {}) }), checks: Object.fromEntries(blocks.flatMap((b) => (b.type === 'prose' ? [[b.id, b.check]] : []))) })
  },
  async 'DELETE chapters/:id'(book, _r, [id]) { const c = await chapterOf(book, id!); await book.snapshot(`Before removing “${c.body.title}”`, 'auto'); await db().delete(chapters).where(and(eq(chapters.id, id!), eq(chapters.projectId, book.id))); return json({ ok: true }) },

  async 'GET versions'(book) { return json({ versions: await book.versions() }) },
  async 'POST versions'(book, req) { const { label } = await body(req, z.object({ label: z.string().trim().min(1, 'Name this version.').max(120) })); await book.snapshot(label, 'manual'); return json({ ok: true }, 201) },
  async 'GET versions/:id'(book, _r, [id]) { const s: Snapshot = (await book.readVersion(id!)) ?? missing('version'); return json({ title: s.matter.title, chapters: s.chapters.map((c) => ({ title: c.body.title, text: c.body.blocks.flatMap((b) => (b.type === 'prose' ? [b.text] : b.type === 'excerpt' ? [`[${b.seqs.length} messages]`] : [])) })) }) },
  async 'POST versions/:id'(book, _r, [id]) { if (!(await book.restore(id!))) missing('version'); return json({ ok: true }) },

  async 'POST media'(book, req) {
    const buf = Buffer.from(await req.arrayBuffer())
    if (buf.length > 60 * 1048576) throw new HttpError(413, 'This picture is larger than 60 MB.')
    const id = randomUUID()
    try {
      const print = await sharp(buf, { limitInputPixels: 120_000_000 }).rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 88, mozjpeg: true }).toBuffer({ resolveWithObject: true })
      const preview = await sharp(print.data).resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer()
      await db().insert(media).values({ id, projectId: book.id, name: book.vault.seal('media', (new URL(req.url).searchParams.get('name') ?? 'Photograph').slice(0, 200)), origin: 'upload', kind: 'image', mime: 'image/jpeg', status: 'present', bytes: print.data.length, width: print.info.width, height: print.info.height, objectKey: await putObject(book.vault, `media/${id}/print`, print.data), previewKey: await putObject(book.vault, `media/${id}/preview`, preview) })
    } catch (e) { if (e instanceof Error && /unsupported|corrupt|Input|heif/i.test(e.message)) throw new HttpError(415, 'This picture could not be opened. Use a JPEG or PNG.'); throw e }
    return json({ id }, 201)
  },
  async 'GET media/:id'(book, req, [id]) {
    const [m] = /^[0-9a-f-]{36}$/.test(id!) ? await db().select().from(media).where(and(eq(media.id, id!), eq(media.projectId, book.id))) : [], key = new URL(req.url).searchParams.get('size') === 'print' ? m?.objectKey : m?.previewKey
    if (!key) return missing('picture')
    return file(await getObject(book.vault, key), 'image/jpeg', { 'cache-control': 'private, max-age=3600' })
  },
  async 'DELETE media/:id'(book, _r, [id]) {
    const inUse = (await book.chapters()).some((c) => c.body.openingMediaId === id || c.body.pictures.some((q) => q.ref === id) || c.body.blocks.some((b) => (b.type === 'photo' && b.mediaIds.includes(id!)) || (b.type === 'illustration' && b.mediaId === id))) || book.cover().mediaId === id
    if (inUse) throw new HttpError(409, 'This picture is used in the book. Remove it from its chapter first.')
    await db().delete(media).where(and(eq(media.id, id!), eq(media.projectId, book.id))); await deletePrefix(`${book.id}/media/${id}/`)
    return json({ ok: true })
  },

  async 'GET cover.svg'(book) { return file(Buffer.from(coverSvg(await pressInput(book, 'cover'))), 'image/svg+xml') },
  /** Draw a cover that has not been saved yet. */
  async 'POST cover.svg'(book, req) {
    const i = await body(req, z.object({ cover: CoverSpec, title: z.string().max(160), subtitle: z.string().max(240), author: z.string().max(160) }))
    const p = await pressInput(new Proxy(book, { get: (t, k) => (k === 'cover' ? () => i.cover : typeof (t as any)[k] === 'function' ? (t as any)[k].bind(t) : (t as any)[k]) }), 'cover')
    return file(Buffer.from(coverSvg({ ...p, matter: { ...p.matter, title: i.title, subtitle: i.subtitle, author: i.author } })), 'image/svg+xml')
  },
  async 'GET preview.pdf'(book) { return file((await bookPdf(await pressInput(book), 'digital')).pdf, 'application/pdf') },
  async 'GET preflight'(book) { return json({ warnings: preflight(await pressInput(book)) }) },
  async 'GET exports/:id'(book, _r, [id]) {
    const [e] = await db().select().from(bookExports).where(and(eq(bookExports.id, id!), eq(bookExports.projectId, book.id)))
    if (!e) return missing('file')
    const base = (book.matter().title || 'Book').normalize('NFKD').replace(/[^\w -]/g, '').trim().replace(/\s+/g, '-') || 'Book', end = { pdf: '.pdf', print: '-print-interior.pdf', cover: '-print-cover.pdf', epub: '.epub' }[e.kind]!
    return file(await getObject(book.vault, e.objectKey), e.kind === 'epub' ? 'application/epub+zip' : 'application/pdf', { 'content-disposition': `attachment; filename="${base}${end}"`, 'content-length': String(e.bytes) })
  },
  async 'DELETE exports/:id'(book, _r, [id]) { const [e] = await db().delete(bookExports).where(and(eq(bookExports.id, id!), eq(bookExports.projectId, book.id))).returning(); if (e) await deletePrefix(e.objectKey); return json({ ok: true }) },
}
export function match(method: string, path: string[]): [Handler, string[]] {
  const exact = routes[`${method} ${path.join('/')}`]
  if (exact) return [exact, []]
  const h = path.length === 2 ? routes[`${method} ${path[0]}/:id`] : undefined
  if (!h) throw new HttpError(404, 'Not found.')
  return [h, [path[1]!]]
}
