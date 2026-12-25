import type { Insights } from '@epistle/domain'
import { db, getObject, putObject, ROOT, schema, type Book } from '@epistle/server'
import { analyse, type Ctx } from '@epistle/story'
import { combineChats, decodeChat, kindOfFile, parseChat, tally, UnsupportedExportError, type DateOrder, type ImportIssue, type ParsedChat } from '@epistle/whatsapp'
import { and, eq } from 'drizzle-orm'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, open, readFile, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import sharp from 'sharp'
import yauzl, { type Entry, type ZipFile } from 'yauzl'

const run = promisify(execFile)
const MB = 1 << 20
const LIMIT = { entries: 60_000, text: 600 * MB, media: 2048 * MB, total: 20_480 * MB }
sharp.concurrency(2)

export interface Upload { key: string; name: string }
export interface ImportInput { uploads: Upload[]; dateOrder?: DateOrder }

const openZip = (path: string) => new Promise<ZipFile>((ok, no) => yauzl.open(path, { lazyEntries: true, autoClose: false }, (e, z) => (e ? no(new UnsupportedExportError('This ZIP file is damaged or incomplete. Export the chat again and upload the new file.')) : ok(z))))
const stream = (z: ZipFile, e: Entry) => new Promise<Readable>((ok, no) => z.openReadStream(e, (err, s) => (err ? no(err) : ok(s))))
const listing = (z: ZipFile) => new Promise<Entry[]>((ok, no) => { const out: Entry[] = []; z.on('entry', (e: Entry) => { out.push(e); if (out.length > LIMIT.entries) return no(new UnsupportedExportError('This ZIP holds too many files to be a WhatsApp export.')); z.readEntry() }); z.on('end', () => ok(out)); z.on('error', () => no(new UnsupportedExportError('This ZIP file is damaged or incomplete.'))); z.readEntry() })
async function read(s: Readable, max: number) { const out: Buffer[] = []; let n = 0; for await (const c of s) { n += (c as Buffer).length; if (n > max) throw new UnsupportedExportError('A file inside this export is larger than Epistle can read.'); out.push(c as Buffer) } return Buffer.concat(out) }

/** Two photo sizes, turned upright, with camera and location data removed. */
export async function preparePhoto(input: Buffer | string) {
  const base = sharp(input, { limitInputPixels: 120_000_000, failOn: 'error' }).rotate()
  const print = await base.clone().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 88, mozjpeg: true }).toBuffer({ resolveWithObject: true })
  const preview = await sharp(print.data).resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer()
  return { print: print.data, preview, width: print.info.width, height: print.info.height }
}
async function probe(path: string) {
  try { return Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], { timeout: 20_000 })).stdout) || null } catch { return null }
}

export async function importChat(book: Book, ctx: Ctx, input: ImportInput) {
  // Plaintext touches the disk only here, in a private folder that is always removed.
  const dir = join(ROOT, '.data/tmp', randomUUID())
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const zips: ZipFile[] = [], files = new Map<string, () => Promise<Readable>>(), sizes = new Map<string, number>()
  const issues: ImportIssue[] = [], chats: ParsedChat[] = []
  let unreadable = 0, damaged = false
  const tryText = (bytes: Buffer) => { try { const d = decodeChat(bytes); damaged ||= d.damaged; chats.push(parseChat(d.text, { dateOrder: input.dateOrder })) } catch (e) { if (!(e instanceof UnsupportedExportError)) throw e; unreadable++ } }
  try {
    for (const [i, u] of input.uploads.entries()) {
      await ctx.progress(0.02 + 0.08 * (i / input.uploads.length), 'Opening your export')
      const path = join(dir, `upload-${i}`)
      await pipeline(await getObject(book.vault, u.key), createWriteStream(path, { mode: 0o600 }))
      const h = await open(path); const magic = Buffer.alloc(4); await h.read(magic, 0, 4, 0); await h.close()
      if (magic.readUInt32BE(0) !== 0x504b0304) { const b = await readFile(path); if (b.includes(0) && !(b[0] === 0xff || b[0] === 0xfe)) throw new UnsupportedExportError('This is not a WhatsApp export. Upload the .txt or .zip file that WhatsApp creates.'); tryText(b); continue }
      const z = await openZip(path); zips.push(z)
      let total = 0
      for (const e of await listing(z)) {
        const name = basename(e.fileName)
        if (e.fileName.endsWith('/') || e.fileName.startsWith('__MACOSX') || name.startsWith('.')) continue
        if (e.isEncrypted()) throw new UnsupportedExportError('This ZIP is protected by a password. Unlock it and upload it again.')
        total += e.uncompressedSize
        if (total > LIMIT.total) throw new UnsupportedExportError('This export is larger than Epistle can unpack.')
        if (/\.txt$/i.test(name) && e.uncompressedSize < LIMIT.text) tryText(await read(await stream(z, e), LIMIT.text))
        else if (e.uncompressedSize < LIMIT.media) { files.set(name, () => stream(z, e)); sizes.set(name, e.uncompressedSize) }
      }
    }
    if (!chats.length) throw new UnsupportedExportError(files.size ? 'This ZIP has media but no chat text inside. Export the chat again and choose “Attach media”.' : 'No WhatsApp messages were found. Export the chat from WhatsApp and upload the .txt or .zip it creates.')
    const names = chats.map((c) => new Set(c.participants.map((p) => p.name)))
    for (const n of names.slice(1)) if ([...n].filter((x) => names[0]!.has(x)).length < Math.min(2, n.size, names[0]!.size)) throw new UnsupportedExportError('These files come from different conversations. Make one book for each conversation.')
    const chat = combineChats(chats)
    issues.push(...chat.issues)
    if (damaged) issues.push({ code: 'encoding', count: 1, detail: 'A few characters in the file were damaged and could not be read.' })
    if (unreadable) issues.push({ code: 'unsupported_file', count: unreadable, detail: 'These text files are not WhatsApp chats and were ignored.' })

    // --- people and messages
    const people = tally(chat.messages), used = new Set<string>(), ids = new Map<string, string>()
    if (!people.length) throw new UnsupportedExportError('This export has no messages from people, only notices from WhatsApp.')
    const prior = new Map((await book.people()).map((p) => [p.name, p]))
    const rows = people.map((p) => {
      const id = prior.get(p.name)?.id ?? randomUUID(); ids.set(p.name, id)
      const first = /^[+\d]/.test(p.name) ? p.name : p.name.replace(/[^\p{L}\p{M}\p{N} .'’-]/gu, '').trim().split(' ')[0] || p.name
      const alias = prior.get(p.name)?.alias ?? (used.has(first) ? p.name : first); used.add(alias)
      return { id, projectId: book.id, name: book.vault.seal('person', p.name), alias: book.vault.seal('person', alias), count: p.count, isSelf: prior.get(p.name)?.isSelf ?? false }
    })
    const mediaRows: (typeof schema.media.$inferInsert)[] = [], attach = new Map<number, string>()
    let missing = 0, unsupported = 0
    const wanted = chat.messages.flatMap((m, seq) => (m.attachment ? [{ m, seq, name: basename(m.attachment) }] : []))
    const seen = new Set<string>()
    for (const [i, { m, seq, name }] of wanted.entries()) {
      if (i % 5 === 0) { ctx.signal.throwIfAborted(); await ctx.progress(0.15 + 0.6 * (i / wanted.length), `Preparing media, ${i} of ${wanted.length}`) }
      const src = files.get(name), id = randomUUID(), kind = kindOfFile(name)
      if (!src) { missing++; m.omitted = true; continue }
      seen.add(name)
      const row: typeof schema.media.$inferInsert = { id, projectId: book.id, name: book.vault.seal('media', name), origin: 'import', kind, mime: 'application/octet-stream', status: 'described', bytes: sizes.get(name) ?? 0, messageSeq: seq, at: m.at }
      try {
        let still: Buffer | string | undefined
        if (kind === 'image') still = await read(await src(), 80 * MB)
        else if (kind === 'video' || kind === 'audio') {
          const path = join(dir, id); await pipeline(await src(), createWriteStream(path, { mode: 0o600 }))
          row.seconds = await probe(path)
          if (kind === 'video') { await run('ffmpeg', ['-v', 'error', '-ss', String(Math.min(1, (row.seconds ?? 0) / 3)), '-i', path, '-frames:v', '1', '-y', `${path}.png`], { timeout: 40_000 }); still = `${path}.png` }
        }
        if (still) {
          const p = await preparePhoto(still)
          Object.assign(row, { status: 'present', mime: 'image/jpeg', width: p.width, height: p.height, objectKey: await putObject(book.vault, `media/${id}/print`, p.print), previewKey: await putObject(book.vault, `media/${id}/preview`, p.preview) })
        }
      } catch { ctx.signal.throwIfAborted(); if (kind === 'image' || kind === 'video') { row.status = 'unsupported'; unsupported++ } } finally { await rm(join(dir, id), { force: true }); await rm(join(dir, `${id}.png`), { force: true }) }
      mediaRows.push(row); attach.set(seq, id)
    }
    const add = (code: ImportIssue['code'], count: number, detail: string) => { if (count) issues.push({ code, count, detail }) }
    add('missing_attachment', missing, 'The chat mentions these files, but they are not in the upload. WhatsApp leaves out media when an export is large or made “without media”.')
    add('unsupported_file', unsupported, 'These pictures or videos are in a format that could not be opened.')
    add('unused_files', [...files.keys()].filter((n) => !seen.has(n)).length, 'These files are in the ZIP but no message refers to them, so they were not used.')

    await ctx.progress(0.8, 'Encrypting and saving your messages')
    const old = (await book.media()).filter((m) => m.origin === 'import')
    await db().transaction(async (tx) => {
      for (const t of [schema.messages, schema.passages, schema.memories, schema.participants] as const) await tx.delete(t).where(eq(t.projectId, book.id))
      await tx.delete(schema.media).where(and(eq(schema.media.projectId, book.id), eq(schema.media.origin, 'import')))
      await tx.insert(schema.participants).values(rows)
      for (let i = 0; i < mediaRows.length; i += 500) await tx.insert(schema.media).values(mediaRows.slice(i, i + 500))
      for (let i = 0; i < chat.messages.length; i += 2000) await tx.insert(schema.messages).values(chat.messages.slice(i, i + 2000).map((m, j) => ({ projectId: book.id, seq: i + j, at: m.at, participantId: m.sender ? ids.get(m.sender)! : null, kind: m.kind, body: book.vault.seal('message', { t: m.text, ...(m.attachment ? { a: m.attachment } : {}) }), mediaId: attach.get(i + j) ?? null, omitted: m.omitted, edited: m.edited, uncertain: m.uncertainTime })))
    })
    const { deletePrefix } = await import('@epistle/server')
    for (const m of old) await deletePrefix(`${book.id}/media/${m.id}/`)
    await ctx.progress(0.92, 'Counting days, habits and favourite phrases')
    const insights: Insights = analyse(await book.messages(), await book.people())
    await book.save({ insights, stage: 'imported', report: { issues, platform: chat.platform, dateOrder: chat.dateOrder, ambiguous: chat.dateOrderAmbiguous, from: insights.from, to: insights.to, total: insights.total } })
    await book.patchRow({ messageCount: insights.total, dateOrder: chat.dateOrder })
  } finally { zips.forEach((z) => z.close()); await rm(dir, { recursive: true, force: true }) }
}
