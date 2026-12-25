import { randomBytes, randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { Book, closeDb, ConflictError, db, decryptStream, encryptStream, hashPassword, readObject, putObject, schema, signIn, signUp, userFor, Vault, verifyPassword } from '../src/index'

const collect = async (s: AsyncIterable<unknown>) => { const o: Buffer[] = []; for await (const c of s) o.push(c as Buffer); return Buffer.concat(o) }
const email = `t-${randomUUID()}@example.test`
let userId = ''
beforeAll(async () => { userId = (await userFor(await signUp({ email, name: 'T', password: 'correct horse' })))!.id })
afterAll(async () => { await db().delete(schema.users).where(eq(schema.users.id, userId)); await closeDb() })

it('binds ciphertext to its book and field', () => {
  const a = Vault.create(randomUUID()).vault, b = Vault.create(randomUUID()).vault
  const s = a.seal('message', { t: 'secret' })
  expect(s.toString('utf8')).not.toContain('secret')
  expect(a.open('message', s)).toEqual({ t: 'secret' })
  expect(() => a.open('memory', s)).toThrow()
  expect(() => b.open('message', s)).toThrow()
})
it('streams large files and rejects truncation', async () => {
  const key = randomBytes(32), data = randomBytes(3_500_000)
  const enc = await collect(Readable.from([data.subarray(0, 7), data.subarray(7, 2_000_000), data.subarray(2_000_000)]).pipe(encryptStream(key, 'x')))
  const chunks = (b: Buffer) => Readable.from((function* () { for (let i = 0; i < b.length; i += 65_536) yield b.subarray(i, i + 65_536) })())
  expect((await collect(chunks(enc).pipe(decryptStream(key, 'x')))).equals(data)).toBe(true)
  await expect(collect(chunks(enc.subarray(0, 2_097_152 + 2 * 33)).pipe(decryptStream(key, 'x')))).rejects.toThrow()
})
it('signs in only with the right password', async () => {
  const h = await hashPassword('pw'); expect(await verifyPassword('pw', h)).toBe(true); expect(await verifyPassword('no', h)).toBe(false)
  await expect(signIn(email, 'wrong')).rejects.toThrow()
  expect((await userFor(await signIn(email, 'correct horse')))!.email).toBe(email)
})
it('stores, versions, guards and destroys a book', async () => {
  const book = await Book.create(userId, { consentAi: true, consentImages: false, provider: 'test', retentionDays: null })
  expect(await Book.load(book.id, randomUUID())).toBeNull()
  const key = await putObject(book.vault, 'media/a', Buffer.from('photo'))
  expect((await readObject(book.vault, key)).toString()).toBe('photo')
  const id = randomUUID()
  const body = { title: 'One', brief: '', mood: '', motif: 'letter', epigraphSeq: null, epigraphGloss: '', memoryIds: [], from: null, to: null, summary: '', openingMediaId: null, pictureMode: 'auto' as const, pictures: [], overrides: {}, blocks: [] }
  await book.replaceChapters([{ id, position: 0, status: 'planned', body }])
  await book.snapshot('first', 'manual')
  await book.saveChapter(id, { ...body, title: 'Two' }, { rev: 1 })
  await expect(book.saveChapter(id, { ...body, title: 'Stale' }, { rev: 1 })).rejects.toThrow(ConflictError)
  await book.restore((await book.versions()).find((v) => v.label === 'first')!.id)
  expect((await book.chapters())[0]!.body.title).toBe('One')
  await book.destroy()
  expect(await Book.load(book.id)).toBeNull()
  await expect(readObject(book.vault, key)).rejects.toThrow()
})
