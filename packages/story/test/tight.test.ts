import { Ai, AiError, currentProvider, roomFor, roughTokens } from '@epistle/ai'
import { Book, closeDb, db, schema, signUp, userFor } from '@epistle/server'
import { eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { birthdays, fairLength, ground, inParts, memoryRef, planBook, readPlain, remember, plainBrief, revise, rightBirthdays, shareOut, tidyBrief, toPassages, withGaps, writeBook, type Ctx } from '../src/index'

/* A long chat on Groq's free plan: every request, with the reply it leaves room for, must fit in one minute's allowance. */
const LIMIT = 8000, sent: { name: string; tokens: number; room: number }[] = []
const BUILDS = ['excerpts', 'scenes'] as const
let userId = '', book: Book, refuse = 1, refute = 2
const words = (n: number) => Array.from({ length: n }, (_, i) => ['jaldi', 'hospital', 'coffee', 'yaar', 'tomorrow', 'station', 'haan', 'umbrella'][i % 8]).join(' ')
const reply = (name: string, prompt: string) => {
  const nums = [...prompt.matchAll(/^\[(\d+)(?:-\d+)?\] /gm)].map((m) => Number(m[1])), ids = [...prompt.matchAll(/^(M\d+) \|/gm)].map((m) => m[1]!)
  const front = { titles: [{ title: 'The Green One', subtitle: words(10) }], dedications: [words(12)], openings: [words(70)], description: words(110), arc: words(110) }
  const some = nums.filter((_, i) => i % 9 === 0).slice(0, 6)
  return {
    extract_memories: () => ({ memories: some.map((n, i) => ({ title: `Memory ${n}`, summary: words(38), kind: 'milestone', tone: 'warm', themes: ['care'], people: [], significance: 4 + (i % 6), evidence: [n, n + 1] })) }),
    find_themes: () => ({ themes: [{ name: 'Rain', description: words(12), memories: ids.slice(0, 3) }], jokes: [], phases: [{ name: 'Start', first: ids[0], last: ids.at(-1), description: words(12) }], duplicates: [] }),
    plan_the_book: () => ({ chapters: Array.from({ length: Number(/Plan (\d+) chapter/.exec(prompt)![1]) }, (_, k) => ({ title: `Chapter ${k}`, brief: words(110), mood: 'quiet', motif: k ? 'rain' : 'a word not on the list', memories: ids.filter((_, i) => i % 10 === k), epigraph: '' })) }),
    suggest_titles: () => front,
    join_the_pieces: () => ({ pull: words(14), beats: Array.from({ length: 5 }, (_, k) => ({ happens: words(30), link: k ? words(20) : '', messages: [...nums.slice(k * 4, k * 4 + 4), 999_999] })), returns: words(8), open: words(8) }),
    summarise: () => ({ summary: words(70) }),
    translate_and_summarise: () => ({ translations: nums.slice(0, 2).map((message) => ({ message, english: words(5) })), summary: words(70), epigraph_english: '' }),
    check_facts: () => ({ verdicts: [...prompt.split('PARAGRAPHS')[1]!.matchAll(/^(\d+)\. /gm)].map((m) => ({ passage: Number(m[1]), verdict: refute-- > 0 ? 'unsupported' : 'supported', invented: refute >= 0 ? ['station'] : [], problem: '' })) }),
  }[name]!()
}
const plain = (prompt: string) => {
  const own = [...prompt.matchAll(/^\[(\d+)(?:-\d+)?\] .*? (Meera|Kabir): /gm)].map((m) => [Number(m[1]), m[2]!] as const)
  if (prompt.includes('storybooks')) return prompt.includes('NOT SUPPORTED') ? [...prompt.matchAll(/^PARAGRAPH (\d+)$/gm)].map((m) => `PARAGRAPH ${m[1]}\nMended ${words(12)}. {${own[0]![0]}}`).join('\n\n') : own.slice(0, 24).map(([n, who], i) => (i % 5 === 4 ? `${words(30)}. {${n}}` : `“${words(5)},”[${n}] said ${who}.`)).join('\n\n')
  if (prompt.includes('NOT SUPPORTED')) return [...prompt.matchAll(/^PARAGRAPH (\d+)$/gm)].map((m) => `PARAGRAPH ${m[1]}\nMended ${words(60)}`).join('\n\n'); const n = [...prompt.matchAll(/^\[(\d+)\] /gm)].map((m) => Number(m[1])); return `${words(110)} {${n[0]},${n[1]}}\n\nPRINT ${n[2]}-${n[4]}\n\n${words(120)} {${n[2]}}\n\n${words(90)} {${n[5]}}` }
const ctx = (): Ctx => ({ ai: new Ai(currentProvider(), { retryDelay: 1 }), signal: new AbortController().signal, progress: async () => {}, state: {}, saveState: async () => {} })

beforeAll(async () => {
  vi.stubEnv('LLM_PROVIDER', 'groq'); vi.stubEnv('GROQ_API_KEY', 'test'); vi.stubEnv('GROQ_TOKENS_PER_MINUTE', String(LIMIT))
  for (const r of ['READER', 'WRITER', 'EDITOR']) vi.stubEnv(`MODEL_${r}`, '')
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const b = JSON.parse(init.body as string), text = b.messages.map((m: any) => m.content).join('\n'), name = b.response_format?.json_schema.name ?? 'prose'
    if (refuse-- > 0) return new Response('{"error":{"message":"Rate limit reached. Please try again in 0.1s."}}', { status: 429 })
    expect(JSON.stringify(b.response_format ?? '')).not.toContain('"enum"')
    sent.push({ name, tokens: roughTokens(text) + JSON.stringify(b.response_format ?? '').length / 4, room: b.max_completion_tokens })
    return Response.json({ choices: [{ message: { content: name === 'prose' ? plain(text) : JSON.stringify(reply(name, text)) }, finish_reason: 'stop' }], usage: { prompt_tokens: 0, completion_tokens: 0 } })
  })
  userId = (await userFor(await signUp({ email: `t-${randomUUID()}@example.test`, name: 'T', password: 'longenough' })))!.id
  book = await Book.create(userId, { consentAi: true, consentImages: false, provider: 'groq', retentionDays: null })
  const ids = [randomUUID(), randomUUID()]
  await db().insert(schema.participants).values(ids.map((id, i) => ({ id, projectId: book.id, name: book.vault.seal('person', `P${i}`), alias: book.vault.seal('person', i ? 'Kabir' : 'Meera'), count: 1300 })))
  await db().insert(schema.messages).values(Array.from({ length: 2600 }, (_, seq) => ({ projectId: book.id, seq, at: new Date(Date.UTC(2024, 6, 7) + seq * 8 * 3600_000).toISOString().slice(0, 19), participantId: ids[seq % 2]!, kind: 'text' as const, omitted: false, body: book.vault.seal('message', { t: seq % 40 ? words(1 + (seq % 11)) : words(90) }) })))
  await db().insert(schema.passages).values(toPassages(await book.messages()).map((p) => ({ projectId: book.id, idx: p.idx, fromSeq: p.from, toSeq: p.to })))
})
afterAll(async () => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); await db().delete(schema.users).where(eq(schema.users.id, userId)); await closeDb() })

it('splits memories evenly without losing any', () => {
  expect(inParts([1, 2, 3, 4, 5], 1300, 550)).toEqual([[1, 2], [3], [4, 5]])
  expect(inParts([1], 1300, 550)).toEqual([[1]]); expect(inParts([1, 2], 1300, Infinity)).toEqual([[1, 2]])
})
it('knows whose birthday it is from who sends the wishes', () => {
  const people = [{ id: 'a', alias: 'Meera' }, { id: 'b', alias: 'Kabir' }] as any, say = (seq: number, at: string, personId: string, text: string) => ({ seq, at, personId, text, kind: 'text' }) as any
  const list = [say(0, '2024-09-03T00:01:00', 'a', 'Happy birthday love'), say(1, '2024-09-03T00:05:00', 'b', 'best happy birthday ever'), say(2, '2025-03-13T23:58:00', 'b', 'happiest girl, HAPPY BIRTHDAY'), say(3, '2025-09-03T00:00:00', 'a', 'hbd'), say(4, '2026-03-14T00:00:00', 'b', 'Happy bday'), say(5, '2026-05-01T10:00:00', 'a', 'happy birthday to your mom')]
  expect(birthdays(list, people)).toEqual([{ name: 'Meera', from: 'Kabir', day: '14 March', years: ['2025', '2026'] }, { name: 'Kabir', from: 'Meera', day: '3 September', years: ['2024', '2025'] }])
})
it('builds a brief from the memories alone, in order, within its length', () => {
  const m = (summary: string, significance: number, from: string) => ({ summary, significance, from })
  expect(plainBrief([m('He had a fever. She checked on him.', 6, '2024-09-04'), m('She wrote a long message.', 8, '2024-09-03')])).toBe('She wrote a long message. He had a fever.')
  expect(plainBrief([m('One two three four.', 5, 'a'), m('Five six seven.', 9, 'b')], 5)).toBe('Five six seven.')
  expect(plainBrief([])).toBe('')
})
it('asks for a shorter reply when Groq says how much it allows', async () => {
  const was = globalThis.fetch, room: number[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { room.push(JSON.parse(init.body as string).max_completion_tokens); return room.length < 2 ? new Response('{"error":{"message":"Request too large for model on output tokens per minute (OTPM): Limit 800, Requested 980."}}', { status: 429 }) : Response.json({ choices: [{ message: { content: 'Done.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }) })
  expect(await new Ai(currentProvider(), { retryDelay: 1 }).text('writer', 'write', { system: 's', prompt: 'p', maxTokens: 9000 })).toBe('Done.')
  expect(room).toEqual([980, 784]); vi.stubGlobal('fetch', was)
}, 30_000)
it('puts a mixed-up birthday right, and leaves the rest alone', () => {
  const known = [{ name: 'Meera', day: '14 March' }, { name: 'Kabir', day: '3 September' }], fix = (t: string, a: string, b = a) => rightBirthdays(t, a, b, known)
  expect(fix("Meera's birthday tribute", '2024-09-03')).toBe("Kabir's birthday tribute"); expect(fix("Meera's birthday tribute", '2025-03-13')).toBe("Meera's birthday tribute"); expect(fix("Meera's birthday", '2025-04-05')).toBe("Meera's birthday")
  expect(fix('Meera’s birthday on 3 September 2025 begins it. She writes. On 14 March 2026 Meera’s birthday follows.', '2025-09-03', '2026-03-14')).toBe('Kabir’s birthday on 3 September 2025 begins it. She writes. On 14 March 2026 Meera’s birthday follows.')
  expect(fix('No party.', '2024-09-03')).toBe('No party.'); expect(tidyBrief('They talk. (M1, M2)')).toBe('They talk.'); expect(tidyBrief('They talk.\nM1, M2, M3.')).toBe('They talk.'); expect(tidyBrief('M1: They met. M2: They talked.')).toBe('They met. They talked.'); expect(tidyBrief('On the M train.')).toBe('On the M train.')
})
it('leaves the computer alone unless it is cool, plugged in and has memory to spare', () => {
  const calm = 'Note: No thermal warning level has been recorded\nNote: No performance warning level has been recorded', ac = "Now drawing from 'AC Power'", mem = (n: number) => `System-wide memory free percentage: ${n}%`
  expect(roomFor(calm, ac, mem(60))).toBe('')
  expect(roomFor(calm, ac, mem(30))).toMatch(/memory/); expect(roomFor(calm, "Now drawing from 'Battery Power'", mem(60))).toMatch(/plugged/)
  expect(roomFor('CPU_Speed_Limit = 70', ac, mem(60))).toMatch(/warm/); expect(roomFor('', ac, mem(60))).not.toBe('')
})
it('writes out the days between messages', () => {
  const m = (seq: number, at: string) => ({ seq, at, personId: 'a', text: 'x', kind: 'text' }) as any, t = withGaps([m(1, '2023-07-08T23:58:00'), m(2, '2023-07-10T09:15:00'), m(3, '2023-07-11T00:01:00')], () => 'A')
  expect(t.split('\n').filter((l) => l.startsWith('('))).toEqual(['(2 days later)', '(the next day)'])
})
it('recognises a memory however the model writes its id', () => {
  expect(['M3', 'm3', '[M3]', '3', 'M03', 'M3 | The umbrella', ' M12 '].map(memoryRef)).toEqual(['M3', 'M3', 'M3', 'M3', 'M3', 'M3', 'M12']); expect(memoryRef('the umbrella')).toBe('')
})
it('reads a plainly written page', () => {
  const r = readPlain('# Title\n\nThe first *line* here. {15, 16}\n\nPRINT 18-20\nAnother one,\nbroken in two. {18–19}\n\n***\n\nThe end. {26}\n\nPRINT [15], 16')
  expect(r.map((x) => x.type)).toEqual(['prose', 'excerpt', 'excerpt', 'prose', 'break', 'prose'])
  expect(r[0]).toMatchObject({ text: 'The first *line* here.', messages: [15, 16] }); expect(r[1]!.messages).toEqual([15, 16]); expect(r[2]!.messages).toEqual([18, 19, 20]); expect(r[3]).toMatchObject({ text: 'Another one, broken in two.', messages: [18, 19] })
})
it('repairs a page that forgot the format', () => {
  const m = [{ seq: 15, text: 'Jaag rahi ho?' }, { seq: 18, text: 'Dar lag raha hai' }, { seq: 23, text: 'You actually came' }]
  const r = ground(readPlain('***\n\n> 8 Jul 2023 23:48 Kabir: Jaag rahi ho?\n\nShe said it: *Dar lag raha hai*.\n\nMeera\n\n*You actually came* {23}\n\n> 9 Jul 2023 10:00 Kabir: never sent\n\n***\n\nPlain.'), m, ['Meera', 'Kabir'])
  expect(r.map((x) => [x.type, x.messages])).toEqual([['excerpt', [15]], ['prose', [18]], ['excerpt', [23]], ['break', []], ['prose', []]])
})
it('divides a long story evenly', () => {
  const ms = Array.from({ length: 60 }, (_, i) => ({ id: String(i), significance: 5, from: new Date(Date.UTC(2024, 0, 1) + (i < 20 ? i * 20 : 400 + i) * 864e5).toISOString().slice(0, 19) })) as any
  const g = shareOut(ms, 10); expect(g).toHaveLength(10); expect(g.flat()).toEqual(ms); expect(g.every((x) => x.length >= 3 && x.length <= 10)).toBe(true)
  expect(shareOut(ms.slice(0, 2), 5).map((x) => x.length)).toEqual([1, 1])
})
it('asks for less prose when little was said', () => {
  expect(fairLength(1300, [words(50)])).toBe(220); expect(fairLength(1300, [words(300)])).toBe(480); expect(fairLength(700, [words(5000)])).toBe(700)
})
it('tells the model why its reply was refused, and asks once more', async () => {
  const asked: string[] = []
  const ai = new Ai({ id: 'x', label: 'X', local: false, defaults: { reader: 'r', writer: 'w', editor: 'e' }, configured: () => true, async complete(r) {
    asked.push(r.prompt)
    if (asked.length === 1) throw new AiError('unusable', false, 400, undefined, 'mood is wrong')
    return { text: '{"ok":true}', usage: { input: 1, output: 1, costUsd: null } }
  } })
  expect(await ai.object('writer', 'test', z.object({ ok: z.boolean() }), { system: '', prompt: 'p' })).toEqual({ ok: true })
  expect(asked).toHaveLength(2); expect(asked[1]).toContain('mood is wrong')
})
it.each(BUILDS)('makes a whole book of %s inside the free limits', async (telling) => {
  await book.save({ settings: { ...book.settings(), telling, chapterLength: 'medium' } }); refute = 2; sent.length = 0
  if (telling === 'excerpts') await remember(book, ctx())
  await planBook(book, ctx()); await writeBook(book, ctx())
  const c = (await book.chapters())[2]!, p = c.body.blocks.findLast((b) => b.type === 'prose')!
  await revise(book, ctx(), { chapterId: c.id, mode: 'blocks', blockIds: [p.id], rev: c.rev })
  const text = JSON.stringify((await book.chapters())[0]!.body.blocks); expect(text.match(/Mended/g)).toHaveLength(2); if (telling === 'scenes') { const all = (await book.chapters()).flatMap((x) => x.body.blocks); expect(all.some((b) => b.type === 'excerpt')).toBe(false); expect(all.map((b) => (b.type === 'prose' ? b.text : '')).join('\n')).not.toMatch(/\[\d|\{\d/) }; expect(text).not.toContain('NOT SUPPORTED')
  const by = [...new Set(sent.map((x) => x.name))].map((name) => [name, sent.filter((x) => x.name === name)] as const)
  if (process.env.SHOW) console.table(by.map(([name, l]) => ({ name, requests: l.length, total: Math.round(l.reduce((n, x) => n + x.tokens, 0)), largest: Math.round(Math.max(...l.map((x) => x.tokens))), leastRoom: Math.min(...l.map((x) => x.room)) })))
  expect(sent.every((x) => x.tokens + x.room <= LIMIT)).toBe(true)
  // The writer gets 980 tokens a reply; its longest scene, 420 words, needs about 600 in English.
  expect(Math.min(...sent.filter((x) => x.name !== 'prose').map((x) => x.room))).toBeGreaterThanOrEqual(1800)
  expect(Math.min(...sent.map((x) => x.room))).toBeGreaterThanOrEqual(980)
  expect((await book.chapters()).every((x) => x.status === 'written' && x.body.blocks.some((b) => b.type === 'break'))).toBe(true)
}, 60_000)
it('hands the work to the other free model when one has used up its day', async () => {
  const was = globalThis.fetch, asked: string[] = [], used: string[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const { model } = JSON.parse(init.body as string); asked.push(model)
    return model.includes('120b') ? new Response('{"error":{"message":"Rate limit reached on tokens per day (TPD). Please try again in 16m5.088s."}}', { status: 429, headers: { 'x-should-retry': 'false', 'retry-after': '966' } }) : Response.json({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } })
  })
  const ai = new Ai(currentProvider(), { retryDelay: 1, record: async (u) => void used.push(u.model) })
  expect(await ai.object('reader', 'try', z.object({ ok: z.boolean() }), { system: 's', prompt: 'p' })).toEqual({ ok: true })
  expect(asked).toEqual(['openai/gpt-oss-120b', 'openai/gpt-oss-20b']); expect(used).toEqual(['openai/gpt-oss-20b'])
  // The next request goes straight to the model that still has allowance.
  await ai.object('reader', 'try', z.object({ ok: z.boolean() }), { system: 's', prompt: 'p' }); expect(asked.slice(2)).toEqual(['openai/gpt-oss-20b']); vi.stubGlobal('fetch', was)
})
it('thinks less after a reply that was cut off', async () => {
  const was = globalThis.fetch, effort: string[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { effort.push(JSON.parse(init.body as string).reasoning_effort); if (effort.length === 3) return new Response('{"error":{"message":"Failed to validate JSON. Please adjust your prompt."}}', { status: 400 }); return Response.json({ choices: [{ message: { content: effort.length < 2 ? '{"o' : '{"ok":true}' }, finish_reason: effort.length < 2 ? 'length' : 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }) })
  expect(await new Ai(currentProvider(), { retryDelay: 1 }).object('editor', 'try', z.object({ ok: z.boolean() }), { system: 's', prompt: 'p', effort: 'medium', maxTokens: 1000 })).toEqual({ ok: true })
  expect(await new Ai(currentProvider(), { retryDelay: 1 }).object('editor', 'try', z.object({ ok: z.boolean() }), { system: 's', prompt: 'p', effort: 'medium', maxTokens: 1000 })).toEqual({ ok: true })
  expect(effort).toEqual(['medium', 'low', 'medium', 'medium']); vi.stubGlobal('fetch', was)
}, 30_000)
it('never hands work to the writer’s model', async () => {
  const was = globalThis.fetch, asked: string[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const { model } = JSON.parse(init.body as string); asked.push(model)
    return model.includes('gpt-oss') ? new Response('{"error":{"message":"Rate limit reached on tokens per day (TPD). Please try again in 40m0s."}}', { status: 429 }) : Response.json({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } })
  })
  const stop = new AbortController(), ai = new Ai(currentProvider(), { retryDelay: 1, signal: stop.signal, onWait: async (t) => { if (t) stop.abort(new Error('waiting')) } }), ok = z.object({ ok: z.boolean() })
  await expect(ai.object('editor', 'plan', ok, { system: 's', prompt: 'p' })).rejects.toThrow(); expect(asked.length).toBeGreaterThan(0); expect(asked.some((m) => m.includes('qwen'))).toBe(false); vi.stubGlobal('fetch', was)
})
