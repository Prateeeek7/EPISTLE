import { Ai, strictSchema, type LlmProvider, type Request } from '@epistle/ai'
import { formatDate } from '@epistle/domain'
import { Book, closeDb, db, schema, signUp, userFor } from '@epistle/server'
import { parseChat } from '@epistle/whatsapp'
import { eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { analyse, brief, mechanicalFindings, planBook, Recall, remember, revise, toPassages, writeBook, type Ctx } from '../src/index'

const chat = parseChat(readFileSync(new URL('./fixtures/chat.txt', import.meta.url), 'utf8'))
let userId = '', book: Book
const seen: Request[] = []

/** Stands in for a model. It lies on purpose, so the guards can be tested. */
const fake: LlmProvider = {
  id: 'fake', label: 'Fake', local: false, defaults: { reader: 'r', writer: 'w', editor: 'e' }, configured: () => true,
  async complete(r) {
    seen.push(r)
    const nums = [...r.prompt.matchAll(/^\[(\d+)(?:-\d+)?\] .*?: (.+)$/gm)].map((m) => ({ n: Number(m[1]), t: m[2]! }))
    const find = (s: string) => nums.find((x) => x.t.includes(s))?.n ?? -1
    const reply: Record<string, () => unknown> = {
      extract_memories: () => ({ memories: [
        { title: 'The green umbrella', summary: 'Meera found it.', kind: 'milestone', tone: 'light', themes: ['umbrella'], people: [], significance: 8, evidence: [find('left your umbrella'), 99999] },
        { title: 'The operation', summary: 'Kabir came to the hospital.', kind: 'emotional_turn', tone: 'tender', themes: ['care'], people: ['Papa'], significance: 9, evidence: [find('Papa ka operation'), find('You actually came')] },
        { title: 'Secret deleted message', summary: 'Deleted.', kind: 'exchange', tone: 'coy', themes: [], people: [], significance: 3, evidence: [find('Kya delete kiya')] },
        { title: 'Invented trip to Paris', summary: 'They went.', kind: 'milestone', tone: 'x', themes: [], people: [], significance: 10, evidence: [88888] } ] }),
      find_themes: () => ({ themes: [{ name: 'Umbrella', description: 'd', memories: ['M1', 'M99'] }], jokes: [], phases: [{ name: 'Start', first: 'M1', last: 'M2', description: '' }], duplicates: [] }),
      plan_the_book: () => ({ titles: [{ title: 'The Ugly Green One', subtitle: 's' }], dedications: ['For rain'], openings: ['o'], description: 'd', arc: 'a', chapters: [
        { title: 'Hospital', brief: 'b', mood: 'm', motif: 'rain', memories: ['M2'], epigraph: String(find('You actually came')) }, { title: 'Pottery', brief: 'b', mood: 'm', motif: 'cup', memories: ['M1', 'M2'], epigraph: String(find('You actually came')) }, { title: 'Nothing real', brief: '', mood: '', motif: 'sea', memories: ['M42'], epigraph: '' } ] }),
      join_the_pieces: () => ({ pull: 'Will he come?', beats: [{ happens: 'A message arrives.', link: '', messages: [nums[0]!.n, 99999] }], returns: '', open: '' }),
      write_a_chapter: () => (r.system.includes('storybooks') ? { summary: 'sum', story: [
        `“Are you scared?”[${find('Papa ka operation')}] asked Kabir.`, `“I’m scared,”[${find('Papa ka operation')}] said Meera. {${nums[0]!.n}}`, '***', '“I will love you always,” said Meera.', `“You actually came,”[${find('You actually came')}] said Meera.`, `“The operation is done.”[${find('Operation ho gaya')}]` ].join('\n\n') } : { summary: 'sum', epigraph_english: '', passages: [
        { type: 'prose', text: 'On 2 June 2023 a message arrived.', messages: [nums[0]!.n], translations: [] },
        { type: 'excerpt', text: 'MODEL TRIED TO REWRITE THIS', messages: [find('left your umbrella'), 99999], translations: [{ message: find('left your umbrella'), english: 'gloss' }] },
        { type: 'prose', text: 'She said “I will love you always” on 9 May 2021.', messages: [nums[0]!.n], translations: [] }, { type: 'break', text: '', messages: [], translations: [] } ] }),
      check_facts: () => ({ verdicts: [...r.prompt.split('PARAGRAPHS')[1]!.matchAll(/^(\d+)\. /gm)].map((m) => ({ passage: Number(m[1]), verdict: 'supported', problem: '', rewrite: r.prompt.includes('Automatic check found') ? r.system.includes('storybooks') ? 'She answered him.' : 'She wrote back.' : '' })) }),
      rewrite_a_passage: () => ({ passages: [{ type: 'prose', text: 'A new paragraph.', messages: [nums[0]!.n], translations: [] }] }),
    }
    return { text: JSON.stringify(reply[r.schemaName!]!()), usage: { input: 10, output: 5, costUsd: 0.001 } }
  },
}
const ctx = (): Ctx => ({ ai: new Ai(fake, { retryDelay: 1 }), signal: new AbortController().signal, progress: async () => {}, state: {}, saveState: async () => {} })

beforeAll(async () => {
  vi.stubEnv('LLM_PROVIDER', 'openrouter') // Whatever this computer's own .env says.
  userId = (await userFor(await signUp({ email: `p-${randomUUID()}@example.test`, name: 'P', password: 'longenough' })))!.id
  book = await Book.create(userId, { consentAi: true, consentImages: false, provider: 'fake', retentionDays: null })
  await book.save({ settings: { ...book.settings(), telling: 'excerpts' } })
  const ids = new Map<string, string>()
  for (const p of chat.participants) { const id = randomUUID(); ids.set(p.name, id); await db().insert(schema.participants).values({ id, projectId: book.id, name: book.vault.seal('person', p.name), alias: book.vault.seal('person', p.name.split(' ')[0]), count: p.count }) }
  await db().insert(schema.messages).values(chat.messages.map((m, seq) => ({ projectId: book.id, seq, at: m.at, participantId: m.sender ? ids.get(m.sender)! : null, kind: m.kind, omitted: m.omitted, body: book.vault.seal('message', { t: m.text, a: m.attachment ?? undefined }) })))
  // Skip the embedding model here; word search must work alone.
  await db().insert(schema.passages).values(toPassages(await book.messages()).map((p) => ({ projectId: book.id, idx: p.idx, fromSeq: p.from, toSeq: p.to })))
})
afterAll(async () => { vi.unstubAllEnvs(); await db().delete(schema.users).where(eq(schema.users.id, userId)); await closeDb() })

describe('without a model', () => {
  it('finds habits, dates and silences', async () => {
    const i = analyse(await book.messages(), await book.people())
    expect(i.phrases.some((p) => p.text.includes('umbrella'))).toBe(true)
    expect(i.dates.map((d) => d.label)).toEqual(expect.arrayContaining(['Birthday wishes', 'Christmas', 'First message in the export', 'Congratulations']))
    expect(i.longestSilence!.days).toBeGreaterThan(60)
    expect(i.byHour.reduce((a, b) => a + b)).toBe(i.total)
  })
  it('retrieves the right passage by words', async () => {
    const r = new Recall(toPassages(await book.messages()))
    expect((await r.search('hospital operation papa', 1))[0]!.messages.some((m) => m.text.includes('Papa ka operation'))).toBe(true)
  })
  it('catches invented quotes, dates and times', async () => {
    const e = await book.messages()
    expect(mechanicalFindings('On 8 July 2023, at 11:55 PM, she wrote “Dar lag raha hai”.', e, '')).toEqual([])
    expect(mechanicalFindings('He said “marry me” on 5 May 2020 at 4:44.', e, '')).toHaveLength(3)
    expect(mechanicalFindings('He called it *character* and wrote *a line she never sent*.', e, '')).toHaveLength(1)
    expect(mechanicalFindings('It was March 2019.', e, '')).toHaveLength(1)
    expect(mechanicalFindings('They met on 1 May 2019.', e, `They met on ${formatDate('2019-05-01')}`)).toEqual([])
  })
  it('turns settings into different instructions', () => {
    const s = book.settings(), a = brief(s, []), b = brief({ ...s, style: 'diary', emotionalIntensity: 1, perspective: 'dual', structure: 'thematic' }, [])
    for (const k of ['STYLE', 'VOICE', 'EMOTIONAL', 'STRUCTURE']) expect(a.split('\n').find((l) => l.startsWith(k))).not.toBe(b.split('\n').find((l) => l.startsWith(k)))
  })
  it('writes schemas strict providers accept', () => {
    const j = JSON.stringify(strictSchema(z.object({ a: z.number().int(), b: z.array(z.object({ c: z.string() })) })))
    expect(j).not.toMatch(/minimum|\$schema/); expect(j.match(/additionalProperties":false/g)).toHaveLength(2)
  })
})

describe('with a model that lies', () => {
  it('keeps only memories tied to real messages', async () => {
    await remember(book, ctx())
    const ms = await book.memories()
    expect(ms.map((m) => m.title).sort()).toEqual(['Secret deleted message', 'The green umbrella', 'The operation'])
    expect(ms.every((m) => m.seqs.every((s) => s < chat.messages.length))).toBe(true)
    expect(book.insights()!.themes[0]!.memoryIds).toHaveLength(1)
  })
  it('discards ungrounded chapters and restores time order', async () => {
    await planBook(book, ctx())
    const c = await book.chapters()
    expect(c.map((x) => x.body.title)).toEqual(['Pottery', 'Hospital'])
    expect(c[0]!.body.epigraphSeq).toBeNull(); expect(c[1]!.body.epigraphSeq).not.toBeNull()
  })
  it('never lets the model alter a quotation, and removes a false one', async () => {
    const gone = (await book.memories()).find((m) => m.title.startsWith('Secret'))!
    await db().update(schema.memories).set({ excluded: true }).where(eq(schema.memories.id, gone.id))
    seen.length = 0
    await writeBook(book, ctx())
    const c = (await book.chapters())[0]!, ex = c.body.blocks.find((b) => b.type === 'excerpt')!
    expect(JSON.stringify(c.body)).not.toContain('MODEL TRIED'); expect(ex.type === 'excerpt' && ex.seqs).toHaveLength(1)
    expect(JSON.stringify(c.body)).not.toContain('love you always'); expect(JSON.stringify(c.body)).toContain('She wrote back.')
    expect(c.body.blocks.at(-1)!.type).not.toBe('break')
    expect(seen.every((r) => !r.prompt.includes('Kya delete kiya'))).toBe(true)
    expect(book.row.stage).toBe('written')
  })
  it('does not write finished chapters again when a job resumes', async () => {
    const c = await book.chapters(); seen.length = 0
    await writeBook(book, { ...ctx(), state: { done: [c[0]!.id] } }, { chapterIds: c.map((x) => x.id) })
    expect(seen.filter((r) => r.schemaName === 'write_a_chapter')).toHaveLength(c.length - 1)
  })
  it('tells the chat as scenes, and lets nobody say what they did not send', async () => {
    const was = await book.chapters(), at = was.findIndex((x) => x.body.title === 'Hospital')
    await book.save({ settings: { ...book.settings(), telling: 'scenes' } })
    await writeBook(book, ctx(), { chapterIds: [was[at]!.id] })
    const blocks = (await book.chapters())[at]!.body.blocks, prose = blocks.flatMap((b) => (b.type === 'prose' ? [b] : []))
    expect(blocks.some((b) => b.type === 'excerpt')).toBe(false)
    expect(prose.map((b) => b.text)).toEqual(['She answered him.', '“I’m scared,” said Meera.', 'She answered him.', '“You actually came,” said Meera.', '“The operation is done,” said Meera.'])
    expect(blocks[2]!.type).toBe('break'); expect(prose[3]!.speech).toEqual([{ said: 'You actually came,', seqs: [expect.any(Number)] }]); expect(prose.map((b) => b.text).join('\n')).not.toMatch(/\[\d/)
    await book.saveChapter(was[at]!.id, was[at]!.body, { status: 'written' }); await book.save({ settings: { ...book.settings(), telling: 'excerpts' } })
  })
  it('rewrites one paragraph and leaves the rest alone', async () => {
    const c = (await book.chapters())[0]!, [a, ...rest] = c.body.blocks
    await revise(book, ctx(), { chapterId: c.id, mode: 'blocks', blockIds: [a!.id], rev: c.rev })
    const after = (await book.chapters())[0]!.body.blocks
    expect(after[0]).toMatchObject({ text: 'A new paragraph.' }); expect(after.slice(1)).toEqual(rest)
    await expect(revise(book, ctx(), { chapterId: c.id, mode: 'blocks', blockIds: [after[0]!.id], rev: c.rev })).rejects.toThrow(/changed somewhere else/)
  })
})
