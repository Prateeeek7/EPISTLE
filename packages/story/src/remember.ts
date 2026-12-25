import { MEMORY_KINDS, type Insights, type MemoryBody, type StorySettings } from '@epistle/domain'
import { db, schema, type Book, type Memory, type Msg } from '@epistle/server'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { analyse, birthdays, knownFacts, rightBirthdays } from './analyse'
import { pool, type Ctx } from './context'
import { fence, HOUSE_RULES, namer, renderMessage } from './craft'
import { fitting, size } from './size'
import { localEmbedder, packVector, toPassages, type Passage } from './recall'

const Extracted = z.object({
  memories: z.array(z.object({
    title: z.string().describe('Specific, under 10 words'),
    summary: z.string().describe('What the messages show happened, in 1 to 3 factual sentences'),
    kind: z.enum(MEMORY_KINDS), tone: z.string().describe('Two or three words, only as strongly as the messages support'),
    themes: z.array(z.string()).describe('1 to 3 short lower-case themes'),
    people: z.array(z.string()).describe('Names of people, places or pets mentioned'),
    significance: z.number().int().describe('1 everyday to 10 life-changing for this relationship'),
    evidence: z.array(z.number().int()).describe('Message numbers that prove it, most telling first'),
  })),
})
const Woven = z.object({
  themes: z.array(z.object({ name: z.string(), description: z.string(), memories: z.array(z.string()) })),
  jokes: z.array(z.object({ name: z.string(), explanation: z.string().describe('What it means to them, or say that the origin is not in the messages'), memories: z.array(z.string()) })),
  phases: z.array(z.object({ name: z.string(), first: z.string().describe('Id of the first memory in this phase'), last: z.string(), description: z.string() })),
  duplicates: z.array(z.object({ keep: z.string(), drop: z.array(z.string()) })),
})

const FEELING = /\b(love|miss|sorry|hate|cry|cried|crying|happy|sad|angry|hurt|scared|proud|promise|forever|marry|shaadi|birthday|hospital|job|result|died|death|goodbye|bye forever|yaad|pyaar|pyar|dard|rona|khush|gussa|maaf|dukh|khushi)\b|[❤💔😭🥺😍💕🥹]/iu
/** Which passages to read when the writer chose a lighter pass. The first and last are always read. */
export function choosePassages(ps: Passage[], depth: StorySettings['depth']): Passage[] {
  const share = { complete: 1, balanced: 0.45, essential: 0.18 }[depth]
  if (share === 1 || ps.length < 40) return ps
  const score = (p: Passage) => p.messages.reduce((s, m) => s + Math.min(m.text.length, 300) / 100 + (FEELING.test(m.text) ? 4 : 0) + (m.kind === 'image' ? 1.5 : 0) + (m.kind === 'call' ? 0.5 : 0), 0)
  // Rank inside each slice of the timeline so quiet years are not skipped.
  const size = 20, keep = new Set([0, 1, ps.length - 1])
  for (let i = 0; i < ps.length; i += size) ps.slice(i, i + size).map((p) => [p.idx, score(p)] as const).sort((a, b) => b[1] - a[1]).slice(0, Math.max(1, Math.round(size * share))).forEach(([idx]) => keep.add(idx))
  return ps.filter((p) => keep.has(p.idx))
}
export function toBatches(ps: Passage[], chars: number): Passage[][] {
  const out: Passage[][] = []; let cur: Passage[] = [], n = 0
  for (const p of ps) {
    const size = p.messages.reduce((s, m) => s + m.text.length + 40, 0)
    if (cur.length && n + size > chars) { out.push(cur); cur = []; n = 0 }
    cur.push(p); n += size
  }
  if (cur.length) out.push(cur)
  return out
}

/** Read the conversation and keep only memories that point at real messages. */
export async function remember(book: Book, ctx: Ctx) {
  const settings = book.settings()
  const all = await book.messages(), people = await book.people(), name = namer(people)
  await ctx.progress(0.02, 'Counting days, habits and favourite phrases')
  const insights = analyse(all, people), facts = knownFacts(all, people), known = birthdays(all, people)
  const passages = toPassages(all)

  await ctx.progress(0.04, 'Building a private search index on this computer')
  await index(book, passages, ctx)

  const fit = size()
  const batches = toBatches(choosePassages(passages, settings.depth), fit.batch)
  const done = new Set<number>(ctx.state.depth === settings.depth && ctx.state.batches === batches.length ? (ctx.state.done as number[]) : [])
  if (!done.size) await db().delete(schema.memories).where(and(eq(schema.memories.projectId, book.id), eq(schema.memories.byUser, false)))
  Object.assign(ctx.state, { depth: settings.depth, batches: batches.length, done: [...done] })
  const step = () => ctx.progress(0.15 + 0.7 * (done.size / batches.length), `Reading the conversation, part ${Math.min(done.size + 1, batches.length)} of ${batches.length}`)
  await step()

  await pool(batches.map((b, i) => ({ b, i })).filter((x) => !done.has(x.i)), fit.lanes, async ({ b, i }) => {
    const msgs = b.flatMap((p) => p.messages), valid = new Map(msgs.map((m) => [m.seq, m]))
    const r = await ctx.ai.object('reader', 'extract memories', Extracted, {
      system: `${HOUSE_RULES}\n\nYour job now: read part of a conversation and record the memories worth keeping for a book. Look for milestones, emotional turns, shared experiences, memorable exchanges, inside jokes, recurring expressions, significant dates, and a few telling everyday moments. Be selective: usually 2 to 12 per part, none if nothing matters. Say who did what for whom: the name before the colon is the sender. Every memory must cite the exact message numbers that prove it.`,
      prompt: `People: ${people.map((p) => p.alias).join(', ')}.\n${settings.avoid ? `Do not record anything about: ${settings.avoid}\n` : ''}\n${facts}${fence('conversation', b.map((p) => p.messages.map((m) => renderMessage(m, name)).join('\n')).join('\n---\n'))}`,
      messagesSent: msgs.length, maxTokens: 12_000, effort: fit.whole ? 'low' : 'medium',
    })
    const rows = r.memories.flatMap((m) => {
      const seqs = [...new Set(m.evidence)].filter((s) => valid.has(s)).slice(0, 24)
      if (!seqs.length || !m.title.trim()) return []
      const at = seqs.map((s) => valid.get(s)!.at).sort()
      return [{ projectId: book.id, kind: m.kind, significance: Math.max(1, Math.min(10, m.significance)), seqs, from: at[0]!, to: at.at(-1)!, batch: i, body: book.vault.seal('memory', { title: rightBirthdays(m.title, at[0]!, at.at(-1)!, known), summary: rightBirthdays(m.summary, at[0]!, at.at(-1)!, known), tone: m.tone, themes: m.themes.slice(0, 4), people: m.people.slice(0, 12) } satisfies MemoryBody) }]
    })
    if (rows.length) await db().insert(schema.memories).values(rows)
    done.add(i); ctx.state.done = [...done]
    await ctx.saveState(); await step()
  })

  await ctx.progress(0.88, 'Finding themes, running jokes and turning points')
  const woven = await weave(book, ctx, insights)
  const read = new Set(batches.flatMap((b) => b.flatMap((p) => p.messages.filter((m) => m.personId).map((m) => m.seq))))
  await book.save({ insights: { ...insights, ...woven, coverage: { read: read.size, total: insights.total } }, stage: 'remembered' })
}

async function index(book: Book, passages: Passage[], ctx: Ctx) {
  const t = schema.passages
  const have = await db().select({ idx: t.idx, from: t.fromSeq, to: t.toSeq }).from(t).where(eq(t.projectId, book.id))
  if (have.length === passages.length && have.every((h) => passages[h.idx]?.from === h.from && passages[h.idx]?.to === h.to)) return
  await db().delete(t).where(eq(t.projectId, book.id))
  // Word search still works if the model cannot be fetched, so this is not fatal.
  const e = await localEmbedder().catch(() => null)
  for (let i = 0; i < passages.length; i += 64) {
    const part = passages.slice(i, i + 64)
    const v = e ? await e.embed(part.map((p) => p.messages.map((m) => m.text).join('\n')), 'passage') : []
    await db().insert(t).values(part.map((p, j) => ({ projectId: book.id, idx: p.idx, fromSeq: p.from, toSeq: p.to, vector: v[j] ? book.vault.seal('vector', packVector(v[j]!).toString('base64')) : null })))
    await ctx.progress(0.04 + 0.1 * (i / passages.length), 'Building a private search index on this computer')
  }
}

/** Models write the same id as M3, m3, [M3], "3" or "M3 | The title". */
export const memoryRef = (x: string) => { const n = /^\W*m?\s*0*(\d+)\b/i.exec(x)?.[1]; return n ? `M${n}` : '' }
export const memoryLine = (m: Memory, id: string) => `${id} | ${m.from.slice(0, 10)}${m.to.slice(0, 10) !== m.from.slice(0, 10) ? `–${m.to.slice(0, 10)}` : ''} | ${m.kind} | ${m.significance}/10 | ${m.title}: ${m.summary}${m.note ? ` (Note from the person making the book: ${m.note})` : ''}`
export const topMemories = (ms: Memory[], n: number) => { const keep = new Set([...ms].sort((a, b) => Number(b.byUser) - Number(a.byUser) || b.significance - a.significance).slice(0, n)); return ms.filter((m) => keep.has(m)) }

async function weave(book: Book, ctx: Ctx, ins: Insights): Promise<Pick<Insights, 'themes' | 'jokes' | 'phases'>> {
  const ms = fitting(topMemories(await book.memories(), size().weave), size().listed, (m) => memoryLine(m, 'M00'))
  if (ms.length < 3) return { themes: [], jokes: [], phases: [] }
  const byId = new Map(ms.map((m, i) => [`M${i + 1}`, m]))
  const r = await ctx.ai.object('editor', 'find themes', Woven, {
    system: `${HOUSE_RULES}\n\nYour job now: study the memories collected from one conversation. Find 3 to 7 recurring themes, any inside jokes or private expressions (only ones used more than once), and 2 to 7 phases of the relationship in time order. List duplicates only when two memories describe the same moment.`,
    prompt: `${fence('evidence', [...byId].map(([id, m]) => memoryLine(m, id)).join('\n'))}\n\nPhrases they repeat (counted, not interpreted): ${ins.phrases.slice(0, 30).map((p) => `"${p.text}" ×${p.count}`).join(', ')}`,
    effort: 'medium', maxTokens: 14_000,
  })
  const ids = (l: string[]) => l.flatMap((x) => byId.get(memoryRef(x))?.id ?? [])
  const drop = r.duplicates.flatMap((d) => (byId.has(memoryRef(d.keep)) ? d.drop.map(memoryRef).filter((x) => x !== memoryRef(d.keep)) : [])).map((x) => byId.get(x)).filter((m) => m && !m.byUser).map((m) => m!.id)
  if (drop.length && drop.length < ms.length / 2) await db().delete(schema.memories).where(and(eq(schema.memories.projectId, book.id), inArray(schema.memories.id, drop)))
  const gone = new Set(drop), live = (l: string[]) => ids(l).filter((x) => !gone.has(x))
  return {
    themes: r.themes.map((t) => ({ name: t.name, description: t.description, memoryIds: live(t.memories) })).filter((t) => t.memoryIds.length),
    jokes: r.jokes.map((t) => ({ name: t.name, explanation: t.explanation, memoryIds: live(t.memories) })).filter((t) => t.memoryIds.length),
    phases: r.phases.flatMap((p) => { const a = byId.get(memoryRef(p.first)), b = byId.get(memoryRef(p.last)); return a && b ? [{ name: p.name, description: p.description, from: a.from < b.from ? a.from : b.from, to: a.to > b.to ? a.to : b.to }] : [] }).sort((a, b) => (a.from < b.from ? -1 : 1)),
  }
}
