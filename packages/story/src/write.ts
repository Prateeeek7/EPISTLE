import { currentProvider } from '@epistle/ai'
import { formatDate, placePictures, uid, type Block, type ChapterBody, type Matter, type ProseBlock, type StorySettings } from '@epistle/domain'
import { db, schema, type Book, type Chapter, type Memory, type Msg, type Person } from '@epistle/server'
import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { birthdays, knownFacts, rightBirthdays } from './analyse'
import type { Ctx } from './context'
import { brief, ENDING, fence, HOUSE_RULES, rules, SCENE_RULES, STORY_RULES, namer, renderMessage, WORDS } from './craft'
import { localEmbedder, Recall, toPassages, unpackVector } from './recall'
import { memoryLine } from './remember'
import { ground, PLAIN_FORMAT, readPlain } from './plain'
import { marked, nameSpeakers, onlySpeech, readStory, STORY_FORMAT, storyBlocks, storyFindings, type Voice } from './scenes'
import { fairLength, inParts, size } from './size'
import { beatLines, joinPieces, renderScenes, sameMoment, type Beat, type Joined } from './thread'
import { checkNote, isProse, mechanicalFindings } from './verify'

const Passage = z.object({
  type: z.enum(['prose', 'excerpt', 'break']),
  text: z.string().describe('For prose: one paragraph. Otherwise empty.'),
  messages: z.array(z.number().int()).describe('For prose: message numbers that support it. For excerpt: the messages to print, in order.'),
  translations: z.array(z.object({ message: z.number().int(), english: z.string() })).describe('For excerpt: a natural English translation of each message that is not already in English. Otherwise empty.'),
})
const Draft = z.object({ passages: z.array(Passage), summary: z.string().describe('What this chapter established, for continuity, under 100 words'), epigraph_english: z.string().describe('English translation of the epigraph if it is not in English, otherwise empty') })
const Review = z.object({ verdicts: z.array(z.object({ passage: z.number().int(), verdict: z.enum(['supported', 'reflection', 'unsupported']), problem: z.string().describe('What is not in the evidence, or empty'), rewrite: z.string().describe('For unsupported: the paragraph rewritten to keep only what the evidence supports, in the same voice. Otherwise empty.') })) })

const Story = z.object({ story: z.string().describe('The finished text, in the format described'), summary: z.string().describe('What this part established, for continuity, under 80 words') })
const Gist = Story.pick({ summary: true })

const Finish = z.object({ translations: z.array(z.object({ message: z.number().int(), english: z.string() })).describe('One entry for every message listed, in order'), summary: z.string().describe('What this part established, for continuity, under 80 words'), epigraph_english: z.string().describe('English translation of the epigraph if it is not in English, otherwise empty') })

const letters = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** Some models put the sender's name in front of a translation. */
const unsigned = (t: string, names: string[]) => names.reduce((x, n) => (x.startsWith(`${n}:`) ? x.slice(n.length + 1).trim() : x), t.trim())
/** On a small plan the prose is written freely, and a second model adds the translations and the summary. */
async function compose(w: World, ctx: Ctx, purpose: string, ask: { system: string; prompt: string; messagesSent: number }, messages: Msg[], epigraph: number | null, translate: boolean): Promise<z.infer<typeof Draft>> {
  const passages = ground(readPlain(await ctx.ai.text('writer', purpose, ask)), messages, w.people.map((x) => x.alias)), known = new Map(messages.map((m) => [m.seq, m])), name = namer(w.people)
  const shown = [...new Set([...passages.flatMap((p) => (p.type === 'excerpt' ? p.messages : [])), ...(epigraph === null ? [] : [epigraph])])].flatMap((q) => known.get(q) ?? []).filter((m) => m.text)
  const f = await ctx.ai.object('editor', 'translate and summarise', Finish, {
    system: `${HOUSE_RULES}\n\nYour job now: finish a passage another writer has drafted.`,
    prompt: `${translate && shown.length ? `Give one English translation for every message below, ${shown.length} in all. Many are Hindi in Latin letters. Keep the tone, names and emojis. Where a message is already fully in English, repeat it unchanged.\n${fence('conversation', shown.map((m) => renderMessage(m, name)).join('\n'))}\n` : 'No translations are needed.\n'}${epigraph === null ? '' : `The epigraph is message ${epigraph}.\n`}\nSummarise this passage:\n${passages.map((p) => p.text).filter(Boolean).join('\n')}`,
    effort: 'low', maxTokens: 4000, messagesSent: shown.length,
  })
  return { passages: passages.map((p) => (p.type === 'excerpt' ? { ...p, translations: f.translations.filter((t) => p.messages.includes(t.message)).map((t) => ({ message: t.message, english: unsigned(t.english, w.people.map((x) => x.alias)) })).filter((t) => letters(t.english) !== letters(known.get(t.message)?.text ?? '')) } : p)), summary: f.summary, epigraph_english: f.epigraph_english }
}

/** The people of the book and what they are called in it. */
export function voices(w: Pick<World, 'people' | 'settings'>): Voice[] {
  const s = w.settings, teller = ['first', 'second'].includes(s.perspective) ? (w.people.find((p) => p.id === s.narratorId) ?? w.people.find((p) => p.isSelf) ?? w.people[0])?.id : null
  return w.people.map((p) => ({ id: p.id, name: p.alias, also: p.id === teller ? [s.perspective === 'first' ? 'I' : 'you'] : [] }))
}
/** A storybook is written as one page of text with marks, and read into paragraphs that know which messages they came from. */
async function tell(w: World, ctx: Ctx, purpose: string, ask: { system: string; prompt: string; messagesSent: number; effort: 'medium'; maxTokens: number }, messages: Msg[], sum: boolean): Promise<{ blocks: Block[]; summary: string }> {
  if (size().whole) { const r = await ctx.ai.object('writer', purpose, Story, ask); return { blocks: storyBlocks(r.story, messages, voices(w)), summary: r.summary } }
  const blocks = storyBlocks(await ctx.ai.text('writer', purpose, ask), messages, voices(w))
  if (!sum || !blocks.length) return { blocks, summary: '' }
  const g = await ctx.ai.object('editor', 'summarise', Gist, { system: 'You keep notes for a writer, so that the next part of a story does not repeat the last. State only what the passage says.', prompt: `Summarise this passage:\n${blocks.filter(isProse).map((b) => b.text).join('\n')}`, effort: 'low', maxTokens: 4000, messagesSent: 0 })
  return { blocks, summary: g.summary }
}

const Verdicts = z.object({ verdicts: z.array(z.object({ passage: z.number().int(), verdict: z.enum(['supported', 'reflection', 'unsupported']), invented: z.array(z.string()).describe('For unsupported: the exact words in the paragraph that state something the evidence does not show. Otherwise empty.'), problem: z.string().describe('In a few words, why. Otherwise empty.') })) })
type Verdict = { passage: number; verdict: 'supported' | 'reflection' | 'unsupported'; problem: string; rewrite: string; invented?: string[] }

/** The checker names what is invented; the writer mends only that, so the voice survives. */
async function judgeAndMend(ctx: Ctx, evidence: string, system: string, prompt: string, todo: ProseBlock[], mech: Map<string, string[]>, mend: boolean, sent: number, shown: (b: ProseBlock) => string, story: boolean): Promise<Verdict[]> {
  const r = await ctx.ai.object('editor', 'check facts', Verdicts, { system, prompt, effort: 'medium', maxTokens: 6000, messagesSent: sent })
  const found: (Verdict & { invented: string[] })[] = todo.map((b, i) => { const v = r.verdicts.find((x) => x.passage === i + 1); return { passage: i + 1, verdict: v?.verdict ?? 'unsupported', problem: v?.problem ?? 'The checker did not reach this paragraph.', invented: v?.invented ?? [], rewrite: '' } })
  const wrong = found.filter((v) => v.verdict === 'unsupported' || mech.get(todo[v.passage - 1]!.id)!.length)
  if (!mend || !wrong.length) return found
  const fixed = await ctx.ai.text('writer', 'mend paragraphs', {
    system: story ? `${STORY_RULES}\n\nYour job now: you wrote the paragraphs below. A fact-checker found something in them that the messages do not support. Write each one again at about the same length and in the same voice. Keep what was not questioned, and keep the message number in square brackets after every spoken line. A spoken line must say what its message says and belong to the person who sent it; if it does not, correct it or take it out. In place of anything invented use something true, or simply leave it out.` : `${SCENE_RULES}\n\nYour job now: you wrote the paragraphs below. A fact-checker found words in them that the messages do not support. Write each paragraph again at about the same length and in the same voice. Keep what was not questioned. In place of what was, use something true: the exact words sent, the minutes between them, what was repeated, what was left unanswered, or an open reflection beginning with "perhaps". Do not say what is unknown or missing, and never mention timestamps, records, files or messages arriving. Never list messages one after another.`,
    prompt: `${evidence}\n\n${wrong.map((v) => `PARAGRAPH ${v.passage}\n${shown(todo[v.passage - 1]!)}\nNOT SUPPORTED: ${[...v.invented.map((x) => `"${x}"`), v.problem, ...mech.get(todo[v.passage - 1]!.id)!].filter(Boolean).join('; ')}`).join('\n\n')}\n\nReturn each paragraph after its own line "PARAGRAPH n", and nothing else.`,
    messagesSent: sent,
  })
  for (const m of fixed.matchAll(/^\W*PARAGRAPH (\d+)\W*\n([\s\S]*?)(?=^\W*PARAGRAPH \d+|(?![\s\S]))/gm)) { const v = wrong.find((x) => x.passage === Number(m[1])); if (v) v.rewrite = m[2]!.replace(/^NOT SUPPORTED:.*$/m, '').replace(/\s*\n\s*/g, ' ').trim() }
  return found
}

export interface World { settings: StorySettings; people: Person[]; memories: Map<string, Memory>; recall: Recall; bySeq: Map<number, Msg>; matter: Matter; hidden: Set<number>; facts: string }
export async function openWorld(book: Book): Promise<World> {
  if (book.row.conversationDeletedAt) throw new Error('The conversation behind this book has been deleted, so the AI has nothing to check new writing against. You can still edit by hand.')
  const all = await book.messages(), passages = toPassages(all)
  const rows = await db().select().from(schema.passages).where(eq(schema.passages.projectId, book.id)).orderBy(asc(schema.passages.idx))
  const vec = passages.map((_, i) => (rows[i]?.vector ? unpackVector(Buffer.from(book.vault.open<string>('vector', rows[i]!.vector!), 'base64')) : null))
  const known = birthdays(all, await book.people()), remembered = (await book.memories()).map((m) => (m.byUser ? m : { ...m, title: rightBirthdays(m.title, m.from, m.to, known), summary: rightBirthdays(m.summary, m.from, m.to, known) })), live = remembered.filter((m) => !m.excluded), wanted = new Set(live.flatMap((m) => m.seqs))
  // Messages behind a removed memory stay out of every prompt, unless a kept memory also rests on them.
  const hidden = new Set(remembered.filter((m) => m.excluded).flatMap((m) => m.seqs).filter((q) => !wanted.has(q)))
  const e = vec.some(Boolean) ? await localEmbedder().catch(() => undefined) : undefined
  return { settings: book.settings(), people: await book.people(), memories: new Map(live.map((m) => [m.id, m])), recall: new Recall(passages, vec, e), bySeq: new Map(all.map((m) => [m.seq, m])), matter: book.matter(), hidden, facts: knownFacts(all, await book.people()) }
}

/** Everything one chapter may rely on: its memories, the talk around them, and related passages found by search. */
export async function gather(w: World, c: ChapterBody, extra = '', first: number[] = []): Promise<{ memories: Memory[]; messages: Msg[] }> {
  const budget = size().evidence
  const memories = c.memoryIds.flatMap((id) => w.memories.get(id) ?? [])
  const picked = new Map<number, Msg>(); let used = 0
  const add = (m?: Msg) => { if (!m || picked.has(m.seq) || w.hidden.has(m.seq)) return; const n = Math.min(m.text.length, 1200) + 40; if (used + n > budget) return; picked.set(m.seq, m); used += n }
  if (c.epigraphSeq !== null) add(w.bySeq.get(c.epigraphSeq))
  first.forEach((s) => add(w.bySeq.get(s)))
  for (const b of c.blocks) if (b.type === 'prose') b.sources.forEach((s) => add(w.bySeq.get(s))); else if (b.type === 'excerpt') b.seqs.forEach((s) => add(w.bySeq.get(s)))
  for (const m of memories) m.seqs.forEach((s) => add(w.bySeq.get(s)))
  for (let r = 1; r <= 8; r++) for (const m of memories) for (const s of m.seqs.slice(0, 6)) for (const q of [s - r, s + r]) if (sameMoment(w.bySeq.get(s), w.bySeq.get(q))) add(w.bySeq.get(q))
  const range = c.from ? { from: c.from.slice(0, 10), to: c.to ? `${c.to.slice(0, 10)}T23:59:59` : null } : undefined
  for (const p of await w.recall.search(`${c.title}. ${c.brief} ${extra}`, 8, extra ? undefined : range)) p.messages.forEach(add)
  return { memories, messages: [...picked.values()].sort((a, b) => a.seq - b.seq) }
}
function effective(s: StorySettings, c: ChapterBody): StorySettings {
  return { ...s, ...(c.overrides.style ? { style: c.overrides.style } : {}), ...(c.overrides.emotionalIntensity ? { emotionalIntensity: c.overrides.emotionalIntensity } : {}), extraContext: [s.extraContext, c.overrides.context].filter(Boolean).join('\n') }
}
const allowedText = (w: World, c: ChapterBody, mem: Memory[]) => [w.facts, w.settings.extraContext, c.overrides.context, w.settings.customEnding, w.matter.title, ...mem.filter((m) => m.byUser || m.note).map((m) => `${m.from} ${formatDate(m.from)} ${m.title} ${m.summary} ${m.note ?? ''}`)].filter(Boolean).join(' ')
const evidenceBlock = (w: World, mem: Memory[], msgs: Msg[]) => w.facts + fence('evidence', `MEMORIES\n${mem.map((m, i) => memoryLine(m, `M${i + 1}`)).join('\n')}\n\nMESSAGES (a slash separates messages sent in one run)\n${renderScenes(msgs, w.people)}`)

function toBlocks(raw: z.infer<typeof Passage>[], msgs: Msg[], translate: boolean): Block[] {
  const known = new Map(msgs.map((m) => [m.seq, m])), out: Block[] = []
  for (const p of raw) {
    if (p.type === 'break') { if (out.length && out.at(-1)!.type !== 'break') out.push({ id: uid(), type: 'break' }); continue }
    const seqs = [...new Set(p.messages)].filter((s) => known.has(s))
    if (p.type === 'excerpt') {
      const printable = seqs.filter((s) => known.get(s)!.kind !== 'system').slice(0, 24).sort((a, b) => a - b)
      const before = out.at(-1), glosses: Record<string, string> = translate ? Object.fromEntries(p.translations.filter((t) => printable.includes(t.message) && t.english.trim() && t.english.trim() !== known.get(t.message)!.text.trim()).map((t) => [String(t.message), t.english.trim()])) : {}
      if (printable.length && before?.type === 'excerpt' && before.seqs.length + printable.length <= 12 && before.seqs.at(-1)! < printable[0]!) { before.seqs.push(...printable); Object.assign(before.glosses, glosses) }
      else if (printable.length) out.push({ id: uid(), type: 'excerpt', seqs: printable, glosses })
      continue
    }
    for (const text of p.text.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean)) out.push({ id: uid(), type: 'prose', text, sources: seqs, speech: [], check: { status: 'unchecked', note: '' } })
  }
  while (out.at(-1)?.type === 'break') out.pop()
  return out
}

/** A chapter should let the people speak. If the model printed no messages, add the ones its strongest memory rests on. */
export function withExcerpt(blocks: Block[], mem: Memory[], msgs: Msg[], epigraph: number | null): Block[] {
  const text = new Map(msgs.filter((m) => m.kind === 'text' && m.seq !== epigraph).map((m) => [m.seq, m]))
  const best = [...mem].sort((a, b) => b.significance - a.significance).map((m) => m.seqs.filter((s) => text.has(s)).sort((a, b) => a - b).slice(0, 6)).find((s) => s.length)
  if (!best) return blocks
  const at = blocks.findIndex((b) => b.type === 'prose' && b.sources.some((s) => best.includes(s)))
  const i = at < 0 ? Math.min(1, blocks.length) : at + 1
  return [...blocks.slice(0, i), { id: uid(), type: 'excerpt', seqs: best, glosses: {} }, ...blocks.slice(i)]
}

/** A second model and a set of mechanical rules read every paragraph against its evidence. */
export async function factCheck(w: World, ctx: Ctx, c: ChapterBody, blocks: Block[], mem: Memory[], msgs: Msg[], telling: StorySettings['telling']): Promise<Block[]> {
  const allowed = allowedText(w, c, mem), story = telling === 'scenes', cast = voices(w), name = namer(w.people), by = new Map(msgs.map((m) => [m.seq, m]))
  const shown = (b: ProseBlock) => (story ? marked(b, (q) => name(by.get(q)?.personId ?? null)) : b.text)
  const remade = (b: ProseBlock, text: string): ProseBlock => {
    if (!story) return { ...b, text: text.replace(/\s*\{[^}]*\}/g, '') }
    const p = storyBlocks(text, msgs, cast).filter(isProse)
    return p.length ? { ...b, text: p.map((x) => x.text).join(' '), speech: p.flatMap((x) => x.speech), sources: [...new Set([...p.flatMap((x) => x.sources), ...b.sources])] } : b
  }
  const before = (b: ProseBlock) => blocks.slice(0, blocks.findIndex((x) => x.id === b.id)).findLast(isProse)?.text.slice(-160)
  const plain = new Map<string, ProseBlock>()
  let todo = blocks.filter((b): b is ProseBlock => isProse(b))
  const result = new Map<string, ProseBlock>()
  for (let round = 0; round < (size().whole ? 2 : 3) && todo.length; round++) {
    const mech = new Map(todo.map((b) => [b.id, story ? storyFindings(b, msgs, allowed, cast) : mechanicalFindings(b.text, msgs, allowed)]))
    const ask = {
      system: story ? `${STORY_RULES}\n\nYour job now: you are the fact-checker of such a story. The number and name in square brackets after a spoken line say which message it was made from and who sent it. For each numbered paragraph decide:\n- supported: each spoken line says in English what its message says, the paragraph gives it to the person who sent it, and everything told is shown in the evidence. Tidying, shortening, and joining one person’s messages are fine\n- reflection: the paragraph only remarks, hedges, or carries the reader across time correctly, and claims no new fact\n- unsupported: a spoken line adds to, changes or reverses what was meant; a line is given to the wrong person, also by "he" or "she"; or something told (an event, place, object, gesture, call, a wrong time, a feeling stated as fact) is not in the evidence\nA paragraph with one unsupported claim is unsupported. Be strict: these are real people. Give a verdict for every paragraph. If you rewrite one, keep the number in square brackets after each spoken line.` : `${HOUSE_RULES}\n\nYour job now: you are the fact-checker. For each numbered paragraph decide:\n- supported: every factual claim (event, date, place, action, who said what, stated feeling) is shown in the evidence\n- reflection: the paragraph only muses, hedges, or frames, and claims no new fact. Gaps between message times, repetition, word choice and silence can be read from the evidence, so remarks about them are fine when correct\n- unsupported: anything factual is missing from the evidence, wrongly dated, attributed to the wrong person, or claims an inner feeling nothing shows\nInvented sensory detail counts as unsupported, including scenery, light, sound, gestures and what a screen or room looked like. A paragraph with one unsupported claim is unsupported. Be strict: these are real people. Give a verdict for every paragraph.`,
      prompt: `Facts supplied by the person making the book, to be treated as true: ${allowed || 'none'}\n\n${evidenceBlock(w, mem, msgs)}\n\nPARAGRAPHS\n${todo.map((b, i) => `${i + 1}. ${shown(b)}${story && round && before(b) ? `\n   [It follows: ${before(b)}]` : ''}${mech.get(b.id)!.length ? `\n   [Automatic check found: ${mech.get(b.id)!.join(' ')}]` : ''}`).join('\n\n')}`,
      effort: 'medium' as const, maxTokens: 20_000, messagesSent: msgs.length,
    }
    const verdicts: Verdict[] = size().whole ? (await ctx.ai.object('editor', 'check facts', Review, ask)).verdicts
      : await judgeAndMend(ctx, evidenceBlock(w, mem, msgs), story ? ask.system : `${ask.system}\n\nAn English translation of a message, or a plain retelling of one, is "supported". Figures of speech, comparisons and remarks about the wording or timing are "reflection" as long as they do not state a new event, place, object, light, sound, gesture or feeling as fact.`, ask.prompt, todo, mech, round < 2, msgs.length, shown, story)
    const again: ProseBlock[] = []
    todo.forEach((b, i) => {
      const v = verdicts.find((x) => x.passage === i + 1), findings = mech.get(b.id)!
      const bad = findings.length > 0 || v?.verdict === 'unsupported'
      if (!bad) { result.set(b.id, { ...b, check: v ? { status: v.verdict, note: '' } : { status: 'unchecked', note: 'The checker did not reach this paragraph.' } }); return }
      const note = checkNote([...findings, v?.problem ?? ''].filter(Boolean))
      const fix = v?.rewrite.trim(), next: ProseBlock = { ...(fix && (round === 0 || !size().whole) ? remade(b, fix) : b), check: { status: 'unsupported', note } }
      if (fix && (round === 0 || !size().whole)) again.push(next)
      result.set(b.id, next)
      // If only the telling was at fault, the true lines inside it can stand alone.
      const lines = story && !size().whole && (v?.verdict !== 'unsupported' || v.invented?.length) ? onlySpeech(b, v?.verdict === 'unsupported' ? v.invented! : [], msgs, allowed, cast) : null
      if (lines) plain.set(b.id, lines); else plain.delete(b.id)
    })
    todo = again
  }
  return blocks.map((b) => { const r = result.get(b.id); return r?.check.status === 'unsupported' ? plain.get(b.id) ?? r : r ?? b })
}
/** Scene breaks that have lost what stood on one side of them. */
const mendBreaks = (l: Block[]) => l.filter((b, i) => b.type !== 'break' || (l.slice(0, i).some(isProse) && l[i + 1] !== undefined && l[i + 1]!.type !== 'break'))

const photoCaption = (m: Msg) => { const said = m.text.replace(/\s+/g, ' ').trim(); return `${formatDate(m.at)}${said && said.length < 120 ? ` · ${said}` : ''}` }
/** Put imported photographs beside the passage that cites the messages around them. */
export async function placePhotos(book: Book, w: World, c: ChapterBody, blocks: Block[], mem: Memory[], used: Set<string>): Promise<Block[]> {
  const media = await book.media()
  if (c.pictureMode === 'chosen') {
    const by = new Map(media.map((m) => [m.id, m]))
    return placePictures(blocks, c.pictures.filter((x) => x.kind === 'drawing' || by.has(x.ref)), { seq: (id) => by.get(id)?.messageSeq ?? null, caption: (id) => { const m = by.get(id), msg = m?.messageSeq == null ? undefined : w.bySeq.get(m.messageSeq); return msg ? photoCaption(msg) : m?.caption ?? '' }, said: (q) => w.bySeq.get(q)?.text ?? '' })
  }
  const near = new Set(mem.flatMap((m) => m.seqs))
  const photos = media.filter((m) => m.origin === 'import' && m.kind === 'image' && m.status === 'present' && m.messageSeq !== null && !used.has(m.id))
    .map((m) => ({ m, d: Math.min(...[...near].map((s) => Math.abs(s - m.messageSeq!))) })).filter((x) => x.d <= 12).sort((a, b) => a.d - b.d).slice(0, 4)
  const slots = new Map<string, string[]>()
  for (const { m } of photos) {
    let best: { id: string; d: number } | undefined
    for (const b of blocks) { const s = b.type === 'prose' ? b.sources : b.type === 'excerpt' ? b.seqs : []; for (const q of s) { const d = Math.abs(q - m.messageSeq!); if (!best || d < best.d) best = { id: b.id, d } } }
    if (best && best.d <= 30) { slots.set(best.id, [...(slots.get(best.id) ?? []), m.id]); used.add(m.id) }
  }
  return blocks.flatMap((b): Block[] => {
    const ids = slots.get(b.id)
    if (!ids) return [b]
    const msg = w.bySeq.get(photos.find((p) => p.m.id === ids[0])!.m.messageSeq!)!
    return [b, { id: uid(), type: 'photo', mediaIds: ids, layout: ids.length > 1 ? 'collage' : 'inset', caption: photoCaption(msg) }]
  })
}

export async function writeChapter(book: Book, w: World, ctx: Ctx, all: Chapter[], ch: Chapter, note = ''): Promise<ChapterBody> {
  const c = ch.body, s = effective(w.settings, c), fit = size(), i = all.findIndex((x) => x.id === ch.id)
  const own = c.memoryIds.flatMap((id) => w.memories.get(id) ?? []), at = (q?: number) => (q === undefined ? undefined : w.bySeq.get(q)?.at)
  const words = currentProvider().local ? Math.min(600, WORDS[s.chapterLength]) : WORDS[s.chapterLength]
  const thread = await joinPieces(ctx, w, c, s, own)
  // With a thread, the chapter is cut between its beats; without one, between its memories.
  const parts: { mine: Memory[]; beats: Beat[] }[] = thread
    ? inParts(thread.beats, words, fit.part).map((beats) => { const q = new Set(beats.flatMap((b) => b.messages)); return { beats, mine: own.filter((m) => m.seqs.some((x) => q.has(x))) } })
    : inParts(own, words, fit.part).map((mine) => ({ mine, beats: [] }))
  const printed = new Set<number>(), story = s.telling === 'scenes'
  const everything: Msg[] = [], blocks: Block[] = [], summaries: string[] = []; let gloss = ''
  for (const [n, { mine, beats }] of parts.entries()) {
    const span = parts.length > 1 ? { from: at(beats[0]?.messages[0]) ?? mine[0]?.from ?? c.from, to: at(beats.at(-1)?.messages.at(-1)) ?? mine.map((m) => m.to).sort().at(-1) ?? c.to } : {}
    const { memories, messages } = await gather(w, { ...c, ...span, epigraphSeq: n ? null : c.epigraphSeq, memoryIds: mine.map((m) => m.id), blocks: [] }, '', beats.flatMap((b) => b.messages))
    if (!messages.length) { if (parts.length > 1) continue; throw new Error(`“Chapter ${i + 1}” has no messages behind it. Give it at least one memory in the plan.`) }
    const ask = chapterPrompt({ w, all, i, c, s, note, memories, messages, words: fairLength(Math.min(words / parts.length, fit.part), [...messages.map((m) => m.text), ...memories.filter((m) => m.byUser || m.note).map((m) => `${m.summary} ${m.note ?? ''}`)]), part: n, parts: parts.length, sofar: blocks, told: summaries, thread, beats })
    if (story) {
      const { blocks: told, summary } = await tell(w, ctx, 'write a chapter', ask, messages, true)
      if (!told.some(isProse)) throw new Error('The chapter came back empty. Try writing it again.')
      let fresh = await factCheck(w, ctx, c, told, memories, messages, 'scenes')
      if (!fit.whole && fresh.some((b) => isProse(b) && b.check.status !== 'unsupported')) fresh = fresh.filter((b) => !isProse(b) || b.check.status !== 'unsupported')
      if (blocks.length) blocks.push({ id: uid(), type: 'break' })
      blocks.push(...nameSpeakers(mendBreaks(fresh), messages, voices(w))); summaries.push(summary)
      continue
    }
    const draft = fit.whole ? await ctx.ai.object('writer', 'write a chapter', Draft, ask) : await compose(w, ctx, 'write a chapter', ask, messages, n ? null : c.epigraphSeq, s.translations)
    let fresh = toBlocks(draft.passages, messages, s.translations).flatMap((b): Block[] => {
      if (b.type !== 'excerpt') return [b]
      const seqs = b.seqs.filter((q) => !printed.has(q))
      return seqs.length ? [{ ...b, seqs }] : []
    })
    if (!fresh.some(isProse)) throw new Error('The chapter came back empty. Try writing it again.')
    if (parts.length === 1 && !fresh.some((b) => b.type === 'excerpt')) fresh = withExcerpt(fresh, memories, messages, c.epigraphSeq)
    fresh = await factCheck(w, ctx, c, fresh, memories, messages, 'excerpts')
    // Smaller models invent more. What still fails after a rewrite is cut, unless nothing else would be left.
    if (!fit.whole && fresh.some((b) => isProse(b) && b.check.status !== 'unsupported')) fresh = fresh.filter((b) => !isProse(b) || b.check.status !== 'unsupported')
    fresh.forEach((b) => b.type === 'excerpt' && b.seqs.forEach((q) => printed.add(q)))
    if (blocks.length) blocks.push({ id: uid(), type: 'break' })
    blocks.push(...fresh); everything.push(...messages); summaries.push(draft.summary)
    if (n === 0) gloss = draft.epigraph_english
  }
  if (!blocks.some(isProse)) throw new Error(`“Chapter ${i + 1}” has no messages behind it. Give it at least one memory in the plan.`)
  const spoken = story || blocks.some((b) => b.type === 'excerpt') ? blocks : withExcerpt(blocks, own, everything, c.epigraphSeq)
  const used = new Set(all.filter((x) => x.id !== ch.id).flatMap((x) => [...x.body.pictures.filter((q) => q.kind === 'photo').map((q) => q.ref), ...x.body.blocks.flatMap((b) => (b.type === 'photo' ? b.mediaIds : []))]))
  return { ...c, blocks: await placePhotos(book, w, c, spoken, own, used), summary: summaries.join(' '), epigraphGloss: s.translations ? gloss : '' }
}

interface Ask { w: World; all: Chapter[]; i: number; c: ChapterBody; s: StorySettings; note: string; memories: Memory[]; messages: Msg[]; words: number; part: number; parts: number; sofar: Block[]; told: string[]; thread: Joined | null; beats: Beat[] }
function chapterPrompt({ w, all, i, c, s, note, memories, messages, words, part, parts, sofar, told, thread, beats }: Ask) {
  const { whole } = size(), prev = all.slice(0, i), first = part === 0, last = part === parts - 1, clip = (t: string, n: number) => (whole ? t : t.slice(0, n))
  const tail = (first ? prev.at(-1)?.body.blocks ?? [] : sofar).filter(isProse).slice(whole ? -2 : -1).map((b) => b.text).join('\n\n')
  // Where space is short, older chapters are recalled by title and only the latest in detail.
  const story = prev.map((p, k) => `${k + 1}. ${p.body.title}${whole || k >= i - 2 ? `: ${clip(p.body.summary || p.body.brief, 500)}` : ''}`).join('\n')
  // The long, considered message is usually what a day is remembered for, and is easily passed over.
  const letter = messages.filter((m) => m.kind === 'text' && m.text.length > 280 && m.seq !== c.epigraphSeq).sort((a, b) => b.text.length - a.text.length)[0]
  const density = parts > 1
    ? { few: 'Use at most 1 short chat excerpt.', balanced: 'Use 1 or 2 chat excerpts of 2 to 6 messages.', many: 'Use 2 or 3 chat excerpts and let them carry the scene.' }[s.excerpts]
    : { few: 'Use 1 or 2 short chat excerpts.', balanced: 'Use 2 to 4 chat excerpts of 2 to 8 messages.', many: 'Use 4 to 7 chat excerpts and let them carry scenes.' }[s.excerpts]
  const scenes = `\nHOW TO MAKE SCENES FROM A CHAT\nTell this ${parts > 1 ? 'part in one or two scenes' : 'chapter in two to four scenes'}. A chat is broken into pieces; the story must not be. Choose the few exchanges in which something happens between them, and stay with those from the first line to the last. Let the talk run: question, answer, comeback. Carry the reader over everything else in a sentence ("Three days went by before he asked again"). Use the waits, the late answers and the things asked twice, because they are the drama. Open in the middle of something, and stop on a line or a small fact, not on a thought about it. Anyone the reader has not met needs a few words of introduction, if the evidence has them.\n\nLength: up to ${words} words, more than half of them spoken, and at least half that length. If little was said, stay short: a brief true scene is better than a full one that guesses.${letter ? ` Message ${letter.seq} is a letter in all but name. Give it room: let it be heard at some length, in English, and then let the other person answer.` : ''}\n\n${STORY_FORMAT}\n\n${evidenceBlock(w, memories, messages)}\n\nBefore you begin: you were not in the room. No rooms, light, faces, hands or screens unless somebody mentions them. Every spoken line carries the number of its message. Most paragraphs should be speech; do not introduce each line with a remark about it. Every spoken line is in English, apart from a word or two. End on a spoken line or one short plain sentence, never on a paragraph of reflection.`
  return {
    system: `${rules(s.telling, whole)}\n\nYour job now: write one ${parts > 1 ? 'part of a ' : ''}chapter of the book "${w.matter.title}".\n${brief(s, w.people)}`,
    prompt: `THE BOOK SO FAR\n${story || 'This is the first chapter.'}\n${all[i + 1] ? `Next will come: ${all[i + 1]!.body.title}. Do not tell it here.` : ''}\nWhole arc: ${clip(w.matter.arc, 600)}\n${tail ? `\n${first ? 'The previous chapter' : 'The part before this one'} ended:\n${tail}\n` : ''}${i === 0 && first && w.matter.opening ? `\nOpen the chapter with this chosen passage, adjusting only what the evidence contradicts:\n${w.matter.opening}\n` : ''}\nTHIS CHAPTER\nNumber ${i + 1} of ${all.length}, "${c.title}". Mood: ${c.mood}.\nPlan: ${c.brief}\n${parts > 1 ? `Write only part ${part + 1} of ${parts}, from the evidence below. ${first ? 'Open the chapter.' : `Already told: ${clip(told.join(' '), 700)} Continue without repeating it or introducing anyone again.`} ${last ? 'This part ends the chapter.' : 'Do not conclude; another part follows.'}\n` : ''}${i === all.length - 1 && last ? `This is the last chapter. ENDING: ${ENDING[s.ending]} ${s.ending === 'custom' ? s.customEnding : ''}\n` : ''}${first && c.epigraphSeq !== null ? `Its epigraph is message ${c.epigraphSeq}; do not reuse it as an excerpt.\n` : ''}${note ? `The person making the book asks: ${note}\n` : ''}${thread ? `\nTHE THREAD\nWhat pulls the reader on: ${thread.pull}\nTell these beats, in this order, and let each lead into the next:\n${beatLines(beats)}\n${thread.returns ? `What comes back: ${thread.returns}\n` : ''}${last && thread.open ? `Leave open, and do not guess: ${thread.open}\n` : ''}The beats are notes for you. Never copy their wording, and check them against the messages.\n` : ''}${s.telling === 'scenes' ? scenes : `\nHOW TO BUILD A SCENE FROM MESSAGES\nThe chat is broken into pieces; the chapter must not be. Carry the reader across each gap in a clause ("Three days went by before..."), so that every paragraph follows from the one before. Stay with a moment and do not summarise it. The evidence gives you true material: the date and the hour, who wrote first, how long an answer took, what was asked twice, what went unanswered, which exact word or language they chose, a phrase that returns from earlier. Then think about it openly in the voice described above, with wording that shows it is reflection ("perhaps", "it reads now like"). Vary the length of paragraphs, from one line to about 120 words. Never write a list of events in the form "she wrote, he replied".\n\nLength: up to ${words} words of prose, and at least half that. If the messages say little, stay near the lower figure: a short true passage is better than a full one that guesses. No scenery, weather, light, sounds or gestures unless a message mentions them, and no comparisons that add an event. ${density}${letter ? ` Message ${letter.seq} is a letter in all but name: give it the centre of this passage, print it as its own excerpt, and write about particular phrases in it.` : ''} An excerpt prints the original messages exactly, with names, ${whole ? 'so do not restate them in prose or copy them there in italics; choose the lines worth reading.' : 'so choose the lines worth reading whole. In your prose you may quote a few exact words in italics.'} ${whole ? 'Every prose paragraph must list the messages that support it.' : `\n\n${PLAIN_FORMAT}`}\n\n${evidenceBlock(w, memories, messages)}${whole ? '' : `\n\nBefore you begin: these are real people, and you were not in the room. Write no darkness, light, rooms, faces, hands, screens, breath or heartbeats; a paragraph that contains them is thrown away. Your material is their words, the hours, and the waiting between them. Begin with a sentence that could only belong to this chapter.`}`}`,
    effort: 'medium' as const, maxTokens: 24_000, messagesSent: messages.length,
  }
}

export async function writeBook(book: Book, ctx: Ctx, input: { chapterIds?: string[]; note?: string } = {}) {
  const w = await openWorld(book)
  let all = await book.chapters()
  // After an interruption, chapters this job already finished are not written (or paid for) twice.
  const done = new Set((ctx.state.done as string[] | undefined) ?? [])
  const queue = all.filter((c) => !done.has(c.id) && (input.chapterIds ? input.chapterIds.includes(c.id) : c.status !== 'written'))
  if (!done.size && all.some((c) => c.status === 'written')) await book.snapshot('Before new writing', 'before-ai')
  for (const [n, t] of queue.entries()) {
    const no = all.findIndex((c) => c.id === t.id) + 1
    await ctx.progress((done.size) / (queue.length - n + done.size), `Writing chapter ${no} of ${all.length}`)
    const body = await writeChapter(book, w, ctx, all, all[no - 1]!, input.note)
    // Saved one at a time, so finished chapters can be read while the rest are written.
    await book.saveChapter(t.id, body, { status: 'written' })
    done.add(t.id); ctx.state.done = [...done]; await ctx.saveState()
    all = await book.chapters()
  }
  if (all.every((c) => c.status === 'written')) { await book.save({ stage: 'written' }); await book.snapshot(input.chapterIds ? 'Chapter rewritten' : 'First full draft', 'auto') }
}

const Rewrite = z.object({ passages: z.array(Passage) })
const NewTitles = z.object({ titles: z.array(z.string()).describe('Exactly 4 chapter titles, each under 8 words') })
export type Revision = { chapterId: string; mode: 'blocks' | 'ending' | 'title'; blockIds?: string[]; instruction?: string; rev: number }

/** Rework chosen passages and leave every other word of the book untouched. */
export async function revise(book: Book, ctx: Ctx, r: Revision): Promise<{ titles?: string[]; blockIds?: string[] }> {
  await ctx.progress(0.1, 'Going back to the messages')
  const w = await openWorld(book), all = await book.chapters(), ch = all.find((c) => c.id === r.chapterId)
  if (!ch) throw new Error('That chapter no longer exists.')
  const c = ch.body, s = effective(w.settings, c)
  if (r.mode === 'title') {
    const t = await ctx.ai.object('writer', 'suggest chapter titles', NewTitles, { system: `${HOUSE_RULES}\n\n${brief(s, w.people)}`, prompt: `Suggest titles for this chapter. Not "${c.title}". Be specific to it. ${r.instruction ?? ''}\n\n${fence('evidence', `${c.summary || c.brief}\n${c.blocks.filter(isProse).map((b) => b.text).join('\n').slice(0, 6000)}`)}` })
    return { titles: t.titles.slice(0, 6) }
  }
  const prose = c.blocks.filter(isProse)
  const target = new Set(r.mode === 'ending' ? prose.slice(-2).map((b) => b.id) : r.blockIds ?? [])
  const at = c.blocks.findIndex((b) => target.has(b.id))
  if (at < 0) throw new Error('Those passages no longer exist.')
  // Where space is short, the model sees the marked passages and their neighbours, not the whole chapter.
  const end = c.blocks.findLastIndex((b) => target.has(b.id)), shown = size().whole ? c.blocks : c.blocks.slice(Math.max(0, at - 2), end + 3)
  const { memories: every, messages } = await gather(w, { ...c, blocks: shown }, r.instruction)
  const cited = new Set(messages.map((m) => m.seq)), memories = size().whole ? every : every.filter((m) => m.byUser || m.seqs.some((q) => cited.has(q))).slice(0, 8)
  const known = new Map(messages.map((m) => [m.seq, m])), name = namer(w.people)
  // A chapter made with messages printed in it is mended in that way, whatever the book is set to now.
  const telling = c.blocks.some((b) => b.type === 'excerpt') ? 'excerpts' : s.telling, story = telling === 'scenes'
  const show = shown.map((b) => { const t = b.type === 'prose' ? (story ? marked(b, (q) => name(known.get(q)?.personId ?? null)) : b.text) : b.type === 'excerpt' ? `[excerpt: ${b.seqs.map((q) => (known.has(q) ? renderMessage(known.get(q)!, name) : q)).join(' / ')}]` : b.type === 'break' ? '* * *' : ''; return t && (target.has(b.id) ? `<<REWRITE>>\n${t}\n<<END>>` : t) }).filter(Boolean).join('\n\n')
  await ctx.progress(0.3, 'Rewriting the passage')
  const ask = {
    system: `${rules(telling, size().whole)}\n\nYour job now: rewrite only the marked part of a chapter so it fits seamlessly between what stays.\n${brief(s, w.people)}${r.mode === 'ending' && ch.position === all.length - 1 ? `\nENDING: ${ENDING[s.ending]} ${s.customEnding}` : ''}`,
    prompt: `Chapter "${c.title}".\n\n${show}\n\nRewrite what is between <<REWRITE>> and <<END>>. ${r.instruction ? `Request: ${r.instruction}` : r.mode === 'ending' ? 'Give the chapter a stronger, less expected ending.' : 'Offer a clearly different and better version of similar length.'} Return only the replacement passages${story ? `.\n\n${STORY_FORMAT}` : size().whole ? ', with the messages that support them.' : `.\n\n${PLAIN_FORMAT}`}\n\n${evidenceBlock(w, memories, messages)}`,
    effort: 'medium' as const, maxTokens: 12_000, messagesSent: messages.length,
  }
  let fresh: Block[]
  if (story) fresh = (await tell(w, ctx, 'rewrite a passage', ask, messages, false)).blocks
  else { const out = size().whole ? await ctx.ai.object('writer', 'rewrite a passage', Rewrite, ask) : await compose(w, ctx, 'rewrite a passage', ask, messages, null, s.translations); fresh = toBlocks(out.passages, messages, s.translations) }
  if (!fresh.length) throw new Error('The rewrite came back empty. Your original passage is unchanged.')
  await ctx.progress(0.7, 'Checking the new passage against the messages')
  fresh = await factCheck(w, ctx, c, fresh, memories, messages, telling)
  if (story) fresh = nameSpeakers(fresh, messages, voices(w))
  await book.snapshot(`Before a rewrite in “${c.title}”`, 'before-ai')
  const blocks = c.blocks.flatMap((b, i) => (i === at ? fresh : target.has(b.id) ? [] : [b]))
  await book.saveChapter(ch.id, { ...c, blocks }, { rev: r.rev })
  return { blockIds: fresh.map((b) => b.id) }
}
