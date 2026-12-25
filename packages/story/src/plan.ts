import { MAX_PICTURES, MOTIFS, suggestDrawings, type ChapterBody, type Matter, type StorySettings } from '@epistle/domain'
import type { Book, Memory, Msg } from '@epistle/server'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Ctx } from './context'
import { brief, ENDING, fence, HOUSE_RULES, namer, renderMessage } from './craft'
import { birthdays, knownFacts, rightBirthdays } from './analyse'
import { fitting, shareOut, size } from './size'
import { memoryLine, memoryRef, topMemories } from './remember'

const Titles = z.array(z.object({ title: z.string().describe('2 to 6 words'), subtitle: z.string().describe('Under 14 words') })).describe('Exactly 5, clearly different in approach')
export const Front = z.object({ titles: Titles, dedications: z.array(z.string()).describe('Exactly 3, one or two lines each'), openings: z.array(z.string()).describe('Exactly 3 possible opening passages of 40 to 80 words'), description: z.string().describe('Back-cover description, 80 to 130 words'), arc: z.string().describe('The whole story’s movement in under 120 words') })
const Chapters = z.object({
  chapters: z.array(z.object({
    title: z.string().describe('Evocative, specific, under 8 words'), brief: z.string().describe('What happens, the turn, and how it ends, 50 to 120 words'),
    mood: z.string().describe('A few words'), motif: z.enum(MOTIFS).catch(MOTIFS[0]).describe('Drawn ornament that suits the chapter'),
    memories: z.array(z.string()).min(1).describe('Ids of the memories this chapter tells, exactly as listed, such as "M3"'),
    epigraph: z.string().describe('A short, striking message number from the quotable lines, or empty'),
  })),
})
const Outline = Front.extend(Chapters.shape)
const RULE_TITLES = 'Titles must come from something specific in this conversation: a phrase, a place, a habit. Avoid generic words such as forever, journey, whispers, echoes, heartstrings.'

/** The list of memories belongs in the plan's own field, not in the text people read. */
export const tidyBrief = (t: string) => t.replace(/\bM\d+\s*:\s*/g, '').replace(/\s*[([]?\s*\bM\d+(?:\s*(?:,|and|&|–|-)\s*M\d+)*\s*[)\]]?\.?/g, '').trim()
/** What a chapter tells, taken straight from its memories. Small models add drama that never happened, and the writer would then repeat it. */
export function plainBrief(mem: Pick<Memory, 'summary' | 'significance' | 'from'>[], words = 90): string {
  const first = mem.map((m) => ({ m, text: (/^.*?[.!?](?=\s+\p{Lu}|\s*$)/su.exec(m.summary.trim())?.[0] ?? m.summary).trim() })).filter((x) => x.text)
  let left = words
  const kept = new Set([...first].sort((a, b) => b.m.significance - a.m.significance).filter((x, i) => { const n = x.text.split(/\s+/).length; if (i && n > left) return false; left -= n; return true }))
  return first.filter((x) => kept.has(x)).sort((a, b) => (a.m.from < b.m.from ? -1 : a.m.from > b.m.from ? 1 : 0)).map((x) => x.text).join(' ')
}
/** Every chapter opens with its own drawing: the model's choice if it is still free, or else one that suits what is said there. */
export function openingDrawings(list: { motif: string; text: string }[]): string[] {
  const used = new Set<string>()
  return list.map(({ motif, text }) => { const m = [motif, ...suggestDrawings(text, 12), ...MOTIFS].find((x) => !used.has(x)) ?? motif; used.add(m); return m })
}
export function chapterTarget(s: StorySettings, count: number, pages: number) {
  if (s.chapterCount) return Math.min(s.chapterCount, Math.max(1, count))
  return Math.max(1, Math.min(pages > 400 ? 16 : 12, Math.round(Math.sqrt(count) * 1.3)))
}

export async function planBook(book: Book, ctx: Ctx) {
  const s = book.settings(), people = await book.people(), ins = book.insights(), name = namer(people)
  const known = birthdays(await book.messages(), people)
  const usable = (await book.memories()).filter((m) => !m.excluded).map((m) => (m.byUser ? m : { ...m, title: rightBirthdays(m.title, m.from, m.to, known), summary: rightBirthdays(m.summary, m.from, m.to, known) }))
  if (!usable.length) throw new Error('No memories to build a story from. Add some by hand, or read the conversation more deeply.')
  const fit = size(), ms = fitting(topMemories(usable, fit.plan), fit.listed, (m) => memoryLine(m, 'M00'))
  // Small models spend their attention on the first months and cram the rest into the last chapter, so time is divided for them.
  const groups = !fit.whole && ['chronological', 'seasons'].includes(s.structure) ? shareOut([...ms].sort((a, b) => (a.from < b.from ? -1 : 1)), chapterTarget(s, ms.length, ms.length)) : null
  const facts = knownFacts(await book.messages(), people)
  const ids = new Map((groups?.flat() ?? ms).map((m, i) => [`M${i + 1}`, m]))
  const target = groups?.length ?? chapterTarget(s, ms.length, ms.length)
  const idOf = new Map([...ids].map(([id, m]) => [m.id, id]))
  const division = groups ? `The memories are already divided. Keep this division and list every one of its memories in each chapter:\n${groups.map((g, i) => `Chapter ${i + 1}: ${g.map((m) => idOf.get(m.id)).join(', ')}`).join('\n')}\n` : ''
  await ctx.progress(0.1, 'Choosing the shape of the story')
  const quotable = (await quotes(book, ms)).slice(0, fit.quotes)
  const ask = {
    system: `${HOUSE_RULES}\n\nYour job now: plan the whole book before anyone writes it.\n${brief(s, people)}\nENDING: ${ENDING[s.ending]}${s.ending === 'custom' ? ` ${s.customEnding}` : ''}`,
    prompt: `Plan ${target} chapter${target === 1 ? '' : 's'}. ${division || 'Each memory belongs to at most one chapter. Use the most significant ones; leave out what weakens the book.'} A brief states only what its memories say; do not guess causes, feelings or whose occasion it is.${fit.whole ? '' : ' Keep each brief to one short sentence.'} ${s.telling === 'scenes' ? 'The book is a story told in scenes, with the messages as what people say to each other, so build chapters on memories in which they talk, tease, ask, wait or make up. ' : ''}Give the book a line of tension from first chapter to last, and make neighbouring chapters differ in pace. The last chapter carries the chosen ending. ${RULE_TITLES}\n\n${facts}People: ${people.map((p) => `${p.alias} (${p.count} messages)`).join(', ')}\nSpan: ${ins?.from.slice(0, 10)} to ${ins?.to.slice(0, 10)}, ${ins?.activeDays} days with messages.${ins?.longestSilence ? ` Longest silence: ${ins.longestSilence.days} days from ${ins.longestSilence.from}.` : ''}\nThemes: ${ins?.themes.map((t) => `${t.name} (${t.description})`).join('; ') || 'none found'}\nPrivate expressions: ${ins?.jokes.map((t) => `${t.name}: ${t.explanation}`).join('; ') || 'none found'}\nPhases: ${ins?.phases.map((p) => `${p.from.slice(0, 7)} to ${p.to.slice(0, 7)} ${p.name}`).join('; ') || 'none found'}\n\n${fence('evidence', `MEMORIES\n${[...ids].map(([id, m]) => memoryLine(m, id)).join('\n')}\n\nQUOTABLE LINES\n${quotable.map((m) => renderMessage(m, name)).join('\n')}`)}`,
    effort: 'high' as const, maxTokens: 24_000, messagesSent: quotable.length,
  }
  let r: z.infer<typeof Outline>
  if (fit.whole) r = await ctx.ai.object('writer', 'plan the book', Outline, ask)
  else {
    // A small plan cannot fit both in one reply: chapters first, then the title and front matter that suit them.
    const c = await ctx.ai.object('reader', 'plan the book', Chapters.refine((x) => !groups || x.chapters.length === groups.length, { message: `write exactly ${target} chapters, one for each group of memories` }), ask)
    const told = c.chapters.map((x, i) => plainBrief(groups?.[i] ?? x.memories.flatMap((y) => ids.get(memoryRef(y)) ?? [])) || x.brief)
    c.chapters.forEach((x, i) => { x.brief = told[i]! })
    await ctx.progress(0.55, 'Finding a title and an opening')
    r = { ...c, ...(await front(book, ctx, c.chapters.map((x) => `${x.title}: ${x.brief}`).join('\n'), '')) }
  }
  await ctx.progress(0.85, 'Checking the plan against the memories')
  // The division holds even if the model dropped some memories.
  if (groups && r.chapters.length === groups.length) r.chapters.forEach((c, i) => { c.memories = groups[i]!.map((m) => idOf.get(m.id)!) })
  const quote = new Map(quotable.map((m) => [m.seq, m]))
  const taken = new Set<string>()
  let chapters = r.chapters.map((c) => {
    const mem = c.memories.flatMap((x) => { const m = ids.get(memoryRef(x)); if (!m || taken.has(m.id)) return []; taken.add(m.id); return [m] }).sort((a, b) => (a.from < b.from ? -1 : 1))
    // An epigraph has to belong to the days this chapter tells.
    const epi = quote.get(Number(/^\[?(\d+)\]?$/.exec(c.epigraph.trim())?.[1] ?? NaN)), day = epi?.at.slice(0, 10) ?? '', until = mem.map((m) => m.to).sort().at(-1) ?? ''
    const fits = s.telling === 'excerpts' && !!epi && !!mem.length && day >= mem[0]!.from.slice(0, 10) && day <= until.slice(0, 10)
    return { mem, body: { title: rightBirthdays(c.title, mem[0]?.from ?? null, until || null, known), brief: rightBirthdays(tidyBrief(c.brief), mem[0]?.from ?? null, until || null, known), mood: c.mood, motif: c.motif, epigraphSeq: fits ? epi.seq : null, epigraphGloss: '', memoryIds: mem.map((m) => m.id), from: mem[0]?.from ?? null, to: mem.map((m) => m.to).sort().at(-1) ?? null, summary: '', openingMediaId: null, pictureMode: 'auto', pictures: [], overrides: {}, blocks: [] } as ChapterBody }
  }).filter((c) => c.mem.length)
  if (!chapters.length) throw new Error('The plan did not rest on any real memories, so it was discarded. Try again.')
  if (s.structure === 'chronological' || s.structure === 'seasons') chapters = chapters.sort((a, b) => (a.body.from! < b.body.from! ? -1 : 1))
  openingDrawings(chapters.map((c) => ({ motif: c.body.motif, text: [c.body.title, c.body.brief, ...c.mem.map((m) => `${m.title} ${m.summary}`)].join(' ') }))).forEach((m, i) => { chapters[i]!.body.motif = m })
  // Pictures a person chose move with the memories they were chosen for.
  for (const old of (await book.chapters()).filter((x) => x.body.pictureMode === 'chosen')) {
    const shared = (c: (typeof chapters)[number]) => c.body.memoryIds.filter((id) => old.body.memoryIds.includes(id)).length
    const to = [...chapters].sort((a, b) => shared(b) - shared(a))[0]!
    if (shared(to)) { to.body.pictureMode = 'chosen'; to.body.pictures = [...to.body.pictures, ...old.body.pictures.filter((p) => !to.body.pictures.some((q) => q.kind === p.kind && q.ref === p.ref))].slice(0, MAX_PICTURES) }
  }
  await book.snapshot('Before a new plan', 'before-ai')
  await book.replaceChapters(chapters.map((c, position) => ({ id: randomUUID(), position, status: 'planned', body: c.body })))
  const me = people.find((p) => p.isSelf)
  const matter: Matter = { ...book.matter(), titles: r.titles, title: r.titles[0]?.title ?? 'Untitled', subtitle: r.titles[0]?.subtitle ?? '', author: book.matter().author || (me ? me.alias : people.slice(0, 2).map((p) => p.alias).join(' & ')), dedications: r.dedications, dedication: r.dedications[0] ?? '', openings: r.openings, opening: '', description: r.description, arc: r.arc, calendar: s.telling === 'excerpts' ? calendarFrom(usable) : [] }
  await book.save({ matter, cover: { ...book.cover(), motif: chapters[0]!.body.motif, blurb: r.description }, stage: 'planned' })
}

/** The dates a reader would want to look up, spread across the whole span. */
export function calendarFrom(ms: Memory[]) {
  const dated = ms.filter((m) => ['milestone', 'significant_date', 'emotional_turn', 'shared_experience'].includes(m.kind))
  return topMemories(dated, 18).map((m) => ({ date: m.from.slice(0, 10), title: m.title.slice(0, 200) }))
}

async function front(book: Book, ctx: Ctx, chapters: string, note: string) {
  const had = book.matter().titles.map((t) => t.title).join('; ')
  const facts = knownFacts(await book.messages(), await book.people())
  return ctx.ai.object(size().whole ? 'writer' : 'reader', 'suggest titles', Front, {
    system: `${HOUSE_RULES}\n\n${brief(book.settings(), await book.people())}`,
    prompt: `Suggest new front matter for this book. ${RULE_TITLES}${had ? ` Do not repeat: ${had}.` : ''}${note ? `\nThe person making the book asks: ${note}` : ''}\n\n${facts}${fence('evidence', chapters.slice(0, size().listed))}`,
    effort: 'medium',
  })
}

/** New suggestions for the front matter only; what the writer already chose is left alone. */
export async function suggestFront(book: Book, ctx: Ctx, note: string) {
  const r = await front(book, ctx, (await book.chapters()).map((c) => `${c.body.title}: ${c.body.summary || c.body.brief}`).join('\n'), note)
  await book.save({ matter: { ...book.matter(), titles: r.titles, dedications: r.dedications, openings: r.openings, description: book.matter().description || r.description } })
  return r
}

async function quotes(book: Book, ms: Memory[]): Promise<Msg[]> {
  const seqs = [...ms].sort((a, b) => b.significance - a.significance).slice(0, 120).flatMap((m) => m.seqs.slice(0, 3))
  return (await book.messages(seqs)).filter((m) => m.kind === 'text' && m.text.length >= 8 && m.text.length <= 160 && !/https?:/.test(m.text)).slice(0, 160)
}
