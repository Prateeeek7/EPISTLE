// Runs the real pipeline on the fictional fixture with whatever provider .env selects.
import { currentProvider, Ai } from '@epistle/ai'
import { Book, closeDb, db, env, schema, signUp, userFor } from '@epistle/server'
import { planBook, remember, writeBook, type Ctx } from '@epistle/story'
import { parseChat } from '@epistle/whatsapp'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
env()
const chat = parseChat(readFileSync('packages/story/test/fixtures/chat.txt', 'utf8'))
const userId = (await userFor(await signUp({ email: `try-${randomUUID()}@example.test`, name: 'Try', password: 'longenough' })))!.id
const book = await Book.create(userId, { consentAi: true, consentImages: false, provider: currentProvider().id, retentionDays: null })
const ids = new Map<string | null, string>()
for (const p of chat.participants) { const id = randomUUID(); ids.set(p.name, id); await db().insert(schema.participants).values({ id, projectId: book.id, name: book.vault.seal('person', p.name), alias: book.vault.seal('person', p.name.split(' ')[0]), count: p.count }) }
await db().insert(schema.messages).values(chat.messages.map((m, seq) => ({ projectId: book.id, seq, at: m.at, participantId: ids.get(m.sender) ?? null, kind: m.kind, omitted: m.omitted, body: book.vault.seal('message', { t: m.text, a: m.attachment ?? undefined }) })))
await book.save({ settings: { ...book.settings(), chapterCount: 3 } })
const t0 = Date.now(), log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${s}`)
const ctx: Ctx = { ai: new Ai(currentProvider(), { record: async (c) => log(`   ${c.model} ${c.purpose}`), onWait: async (t) => log(t ? `   waiting for the free allowance until ${t.toLocaleTimeString()}` : '   going on') }), signal: new AbortController().signal, progress: async (_f, s) => log(s), state: {}, saveState: async () => {} }
try {
  await remember(book, ctx)
  for (const m of await book.memories()) log(`  ${m.significance} ${m.kind} ${m.title} :: ${m.summary} [${m.seqs}]`)
  await planBook(book, ctx); log(JSON.stringify(book.matter(), null, 1).slice(0, 1800))
  await writeBook(book, ctx)
  for (const c of await book.chapters()) { console.log(`\n### ${c.body.title}  (${c.body.motif})`); for (const b of c.body.blocks) console.log(b.type === 'prose' ? `[${b.check.status}] ${b.text}${b.check.note ? `\n   !! ${b.check.note}` : ''}` : JSON.stringify(b)) }
} finally { if (process.argv.includes('--keep')) console.log('user', userId, 'book', book.id); await closeDb() }
