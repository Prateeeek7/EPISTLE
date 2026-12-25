import { Book, closeDb, db, putObject, readObject, schema, signUp, userFor } from '@epistle/server'
import type { Ctx } from '@epistle/story'
import { eq } from 'drizzle-orm'
import JSZip from 'jszip'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import sharp from 'sharp'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { importChat } from '../src/import'

const chat = readFileSync(new URL('../../../packages/story/test/fixtures/chat.txt', import.meta.url), 'utf8')
const ctx: Ctx = { ai: undefined as never, signal: new AbortController().signal, progress: async () => {}, state: {}, saveState: async () => {} }
let userId = ''
const make = async (files: Record<string, Buffer | string>) => { const z = new JSZip(); for (const [n, b] of Object.entries(files)) z.file(n, b); const book = await Book.create(userId, { consentAi: true, consentImages: false, provider: 'x', retentionDays: null }); return { book, key: await putObject(book.vault, 'upload/0', await z.generateAsync({ type: 'nodebuffer' })) } }
beforeAll(async () => { userId = (await userFor(await signUp({ email: `i-${randomUUID()}@example.test`, name: 'I', password: 'longenough' })))!.id })
afterAll(async () => { for (const p of await db().select().from(schema.projects).where(eq(schema.projects.userId, userId))) await (await Book.load(p.id))!.destroy(); await db().delete(schema.users).where(eq(schema.users.id, userId)); await closeDb() })

it('imports a real ZIP and is honest about gaps', async () => {
  const photo = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#865' } }).withExif({ IFD0: { Copyright: 'x' }, IFD3: { GPSLatitudeRef: 'N' } }).jpeg().toBuffer()
  const { book, key } = await make({ '_chat.txt': chat, '00000012-PHOTO-2023-06-17-17-41-00.jpg': photo, '00000051-PHOTO-2024-01-06-06-45-00.jpg': Buffer.from('not a picture'), 'stray.jpg': photo, 'notes.txt': 'shopping list', '__MACOSX/._chat.txt': 'junk' })
  await importChat(book, ctx, { uploads: [{ key, name: 'chat.zip' }] })
  const r = book.report()!, n = (c: string) => r.issues.filter((i) => i.code === c).reduce((a, i) => a + i.count, 0)
  expect(book.row.stage).toBe('imported'); expect((await book.people()).map((p) => p.alias).sort()).toEqual(['Kabir', 'Meera'])
  expect(n('missing_attachment')).toBe(1); expect(n('unused_files')).toBe(1); expect(n('unsupported_file')).toBe(2); expect(n('deleted_messages')).toBe(1)
  const m = (await book.media()).find((x) => x.status === 'present')!, meta = await sharp(await readObject(book.vault, m.objectKey!)).metadata()
  expect([meta.width, meta.exif]).toEqual([2400, undefined])
  expect((await book.messages([m.messageSeq!]))[0]!.mediaId).toBe(m.id)
  // Names a person chose survive a second import.
  const meera = (await book.people()).find((p) => p.alias === 'Meera')!
  await db().update(schema.participants).set({ alias: book.vault.seal('person', 'Meeru'), isSelf: true }).where(eq(schema.participants.id, meera.id))
  await importChat(book, ctx, { uploads: [{ key, name: 'chat.zip' }], dateOrder: 'DMY' })
  expect((await book.people()).find((p) => p.isSelf)).toMatchObject({ alias: 'Meeru', id: meera.id })
  expect(existsSync('.data/tmp') ? readdirSync('.data/tmp') : []).toEqual([])
})
it('explains uploads it cannot use', async () => {
  const other = '02/06/2023, 19:12 - Zed: hi\n02/06/2023, 19:13 - Yan: hello'
  for (const [files, why] of [[{ 'a.jpg': 'x' }, /no chat text/], [{ 'a.txt': chat, 'b.txt': other }, /different conversations/], [{ 'a.txt': 'hello' }, /No WhatsApp messages/]] as const) { const { book, key } = await make(files); await expect(importChat(book, ctx, { uploads: [{ key, name: 'x' }] })).rejects.toThrow(why) }
})
