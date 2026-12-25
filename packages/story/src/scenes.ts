import { uid, type Block, type ProseBlock } from '@epistle/domain'
import type { Msg } from '@epistle/server'
import { numbers } from './plain'
import { runsOf } from './thread'
import { isProse, mechanicalFindings } from './verify'

export type Speech = ProseBlock['speech'][number]
/** Somebody the book can name. In a book told as "I", the narrator also answers to that. */
export interface Voice { id: string; name: string; also: string[] }

export const STORY_FORMAT = `FORMAT
Plain paragraphs separated by blank lines. No headings, no notes, no lists, no names in front of lines.
A new paragraph for every change of speaker.
After every spoken line, its message number in square brackets, like “Go to sleep.”[14]
After every paragraph that only tells, the numbers of the messages it rests on, like {15,16}.
Between two scenes, a line with only ***`

const QUOTE = /[“"]([^”"]+)[”"]/g
const tidy = (t: string) => t.replace(/\s+([,.;:?!…”])/g, '$1').replace(/ {2,}/g, ' ').trim()
const list = (t: string) => numbers(t.replace(/[^\d,;\s–-]/g, ' ').trim())

/** Read the storyteller's page: the marks say which messages each spoken line was made from, and are then taken out. */
export function readStory(text: string, voices: Voice[] = []): { type: 'prose' | 'break'; text: string; sources: number[]; speech: Speech[] }[] {
  const out: ReturnType<typeof readStory> = []
  for (const raw of text.replace(/\r/g, '').split(/\n+/)) {
    let line = raw.trim()
    if (!line || /^#/.test(line) || /^\W*(?:the end|end of (?:part|chapter).*)\W*$/i.test(line)) continue
    if (/^[*\-_~\s]{1,}$/.test(line)) { if (out.length && out.at(-1)!.type !== 'break') out.push({ type: 'break', text: '', sources: [], speech: [] }); continue }
    // Small writers slip into the form of a play.
    const who = voices.find((v) => line.startsWith(`${v.name}:`))
    if (who) { const rest = line.slice(who.name.length + 1).trim(), tag = /\s*\[[^\]]*\d[^\]]*\]\s*$/.exec(rest)?.[0] ?? '', said = rest.slice(0, rest.length - tag.length).replace(/^[“"]|[”"]$/g, ''); line = `“${said.replace(/\.$/, ',').replace(/([^,?!…])$/, '$1,')}”${tag.trim()} said ${who.name}.` }
    const told = [...line.matchAll(/\{([^}]*)\}/g)].flatMap((m) => list(m[1]!))
    // The mark may come inside the closing quotation mark, or after a stray comma.
    line = line.replace(/\s*\{[^}]*\}/g, '').replace(/\s*(\[\s*\d[^\]]*\])([”"])/g, '$2$1').replace(/([”"])([,.])\s*(\[\s*\d[^\]]*\])/g, '$1$3$2')
      .replace(/([^,.?!…])([”"])(\[[^\]]*\])?([,.])/g, '$1$4$2$3').replace(/([,.?!…][”"])(\[[^\]]*\])?[,.]/g, '$1$2')
    line = line.replace(/([!?])\1+/g, '$1').replace(new RegExp(`\\.([”"])((?:\\[[^\\]]*\\])?\\s+(?:(?:${[...voices.map((v) => esc(v.name)), 'he', 'she', 'I'].join('|')})\\s+)?(?:said|asked|told|answered|replied|added)(?![\\p{L}]))`, 'gu'), ',$1$2')
    const speech: Speech[] = []; let plain = '', at = 0
    for (const m of line.matchAll(/([“"][^”"]+[”"])(\s*\[\s*(\d[^\]]*)\])?/g)) {
      speech.push({ said: m[1]!.slice(1, -1).trim(), seqs: m[3] ? [...new Set(list(m[3]))] : [] })
      plain += line.slice(at, m.index) + m[1]; at = m.index + m[0].length
    }
    plain = tidy((plain + line.slice(at)).replace(/\s*\[\s*\d[\d,;\s–-]*\]/g, ''))
    // “Rest,” said Meera. “We’ll talk later.”[12]: one speaker to a paragraph, so an unmarked half belongs with the marked one.
    speech.forEach((s, i) => { if (!s.seqs.length) s.seqs = (speech.slice(i + 1).find((x) => x.seqs.length) ?? speech.slice(0, i).findLast((x) => x.seqs.length))?.seqs ?? [] })
    if (plain) out.push({ type: 'prose', text: plain, sources: [...new Set([...speech.flatMap((s) => s.seqs), ...told])], speech })
  }
  while (out.at(-1)?.type === 'break') out.pop()
  return out
}
/** What the storyteller wrote, as pages. Lines tied to messages that were never shown lose the tie, and the check then finds them. */
export function storyBlocks(text: string, msgs: Msg[], voices: Voice[]): Block[] {
  const known = new Set(msgs.map((m) => m.seq)), runs = runsOf(msgs)
  // The writer sees messages sent in one run as a single line, and often gives only its first number.
  const whole = (seqs: number[]) => [...new Set(seqs.flatMap((q) => runs.get(q) ?? [q]))].filter((q) => known.has(q))
  return readStory(text, voices).map((p): Block => (p.type === 'break' ? { id: uid(), type: 'break' } : { id: uid(), type: 'prose', text: p.text, sources: whole(p.sources), speech: p.speech.map((s) => ({ ...s, seqs: whole(s.seqs) })), check: { status: 'unchecked', note: '' } }))
}
/** The paragraph with its marks put back, and the sender beside each, for whoever checks or mends it. */
export function marked(b: Pick<ProseBlock, 'text' | 'speech'>, sender: (seq: number) => string): string {
  // Matched by its words, because the person making the book may have added or removed lines since.
  return b.text.replace(QUOTE, (q, t: string) => { const s = b.speech.find((x) => x.said === t.trim()); return s?.seqs.length ? `${q}[${s.seqs.join(',')} ${sender(s.seqs[0]!)}]` : q })
}

const bare = (t: string) => t.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
const count = (t: string) => bare(t).split(' ').filter(Boolean).length
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Words that only Hindi in Latin letters uses. A lone "yaar" or "haan" is flavour; these mean a sentence was left untranslated. */
const HINDI = /(?<![\p{L}])(?:mein|hai|hain|hoon|nahi|nahin|kya|ka|ki|ke|ko|se|raha|rahi|rahe|tha|thi|jaise|kaise|kaisa|kyu|kyun|tum|tumhe|mujhe|bhi|toh|kar|karo|karna|karta|karti|gaya|gayi|lunga|lungi|jaunga|jaungi|kaunsa|kaunsi|abhi|aur|bahut|kuch)(?![\p{L}])/giu
/** What a writer who was not there makes up first. In the telling, these need somebody to have mentioned them. */
const SCENERY = /(?<![\p{L}])(?:glass|desk|doors?|doorway|handle|streets?|sky|clouds?|eaves|curtains?|lamp|candle|shadows?|silhouette|darkness|moonlight|sunlight|hands?|fingers?|thumbs?|eyes|face|lips|cheeks?|shoulders?|smil(?:e|ed|ing)|grinn(?:ed|ing)|frown(?:ed|ing)?|nodd(?:ed|ing)|sigh(?:ed|ing|s)?|shrugg(?:ed|ing)|whisper(?:ed|ing)?|laugh(?:ed|ing|ter)?|tears?|heart(?:beat)?|breath|pillow|blanket|bed|room|kitchen|corridor|balcony|stared|leaned back|sat up)(?![\p{L}])/giu
const SAYS = 'said|says|asked|asks|told|tells|answered|replied|wrote|added|admitted|agreed|began|called|cried|declared|demanded|explained|insisted|offered|announced|confessed|promised|protested|reported|repeated|suggested|tried|warned|went on|wanted to know'
/** Who the paragraph says is speaking, when it names somebody right beside a spoken line. */
export function namedSpeakers(text: string, voices: Voice[]): Voice[] {
  const by = new Map(voices.flatMap((v) => [v.name, ...v.also].map((n) => [n, v] as const))), names = [...by.keys()].sort((a, b) => b.length - a.length).map(esc).join('|')
  if (!names) return []
  const flat = text.replace(QUOTE, (_, t: string) => `“${/[,.?!…]$/.exec(t)?.[0] ?? ''}”`), hit = (r: RegExp) => [...flat.matchAll(r)].map((m) => by.get(m[1]!)!)
  return [...new Set([
    ...hit(new RegExp(`”\\s+(?:${SAYS})\\s+(${names})(?![\\p{L}])`, 'gu')),
    ...hit(new RegExp(`”\\s+(${names})\\s+(?:${SAYS})(?![\\p{L}])`, 'gu')),
    ...hit(new RegExp(`(?<![\\p{L}])(${names})\\s+(?:${SAYS})[^.?!“”]{0,40}[,:]\\s*“`, 'gu')),
  ])]
}
/** Checks on a paragraph of story that need no model: every spoken line has a real message, sent by the person who says it. */
export function storyFindings(b: Pick<ProseBlock, 'text' | 'speech' | 'sources'>, evidence: Msg[], allowed: string, voices: Voice[]): string[] {
  const by = new Map(evidence.map((m) => [m.seq, m])), name = new Map(voices.map((v) => [v.id, v.name])), out = mechanicalFindings(b.text, evidence, allowed, true)
  const typedAll = evidence.map((m) => m.text).join(' \n '), hay = ` ${bare(`${typedAll} ${allowed}${/😂|🤣|😆|😹|(?<![\p{L}])(?:ha(?:ha)+|he(?:he)+|lol)/iu.test(typedAll) ? ' laugh' : ''}${/🙂|😊|☺|😄|😁|😀/u.test(typedAll) ? ' smile' : ''}`)} `, spoken = b.speech.filter((s) => s.seqs.some((q) => by.has(q)))
  for (const [, said] of b.text.matchAll(QUOTE)) if (!spoken.some((s) => s.said === said!.trim()) && !hay.includes(` ${bare(said!)} `)) out.push(`Nobody said “${said!.slice(0, 80)}”: it is not tied to a message.`)
  const seqs = [...new Set(spoken.flatMap((s) => s.seqs))], from = [...new Set(seqs.map((q) => by.get(q)?.personId).filter((x): x is string => !!x))]
  if (from.length > 1) out.push(`One paragraph gives lines sent by ${from.map((x) => name.get(x) ?? 'somebody else').join(' and ')} to one speaker.`)
  for (const q of seqs) { const m = by.get(q)!; if (m && !m.text.trim()) out.push(`Message ${q} has no words in it, so nobody can say it aloud.`) }
  if (from.length === 1) for (const v of namedSpeakers(b.text, voices)) if (v.id !== from[0]) out.push(`${v.name} is given a line that ${name.get(from[0]!) ?? 'somebody else'} sent.`)
  for (const s of spoken) if (/[\u0900-\u097f]/.test(s.said) || s.said.match(HINDI)?.length) out.push(`“${s.said.slice(0, 80)}” is still in Hindi. Say it in English.`)
  const seen = [...new Set((b.text.replace(QUOTE, ' ').match(SCENERY) ?? []).map((x) => x.toLowerCase()))].filter((x) => !hay.includes(` ${bare(x).replace(/(?:ed|ing|s|e)$/, '')}`))
  if (seen.length) out.push(`No message mentions ${seen.slice(0, 4).map((x) => `“${x}”`).join(', ')}. Leave it out.`)
  if (!b.speech.length && !b.sources.length && count(b.text) > 25) out.push('This long paragraph rests on no message.')
  const words = spoken.reduce((n, s) => n + count(s.said), 0), typed = seqs.reduce((n, q) => n + count(by.get(q)?.text ?? ''), 0)
  if (words > typed * 2.5 + 8) out.push(`The spoken lines say much more than ${seqs.length === 1 ? `message ${seqs[0]} does` : 'their messages do'}.`)
  return [...new Set(out)]
}

const bareLine = (b: ProseBlock) => b.speech.length > 0 && !b.text.replace(QUOTE, '').trim()
/** A line on its own is read as the other person's turn. Where that would be wrong, the speaker is named. */
export function nameSpeakers(blocks: Block[], msgs: Msg[], voices: Voice[]): Block[] {
  const who = new Map(msgs.map((m) => [m.seq, m.personId])), of = (b: ProseBlock) => who.get(b.speech.flatMap((s) => s.seqs)[0] ?? -1) ?? null
  let last: string | null = null, before: string | null = null, told = ''
  return blocks.map((b) => {
    if (!isProse(b)) { if (b.type === 'break') { last = before = null; told = '' } return b }
    if (!b.speech.length) { told = b.text; return b }
    const id = of(b), v = voices.find((x) => x.id === id), prev: ProseBlock = b
    let next = prev
    if (v && bareLine(b)) {
      const others = voices.filter((x) => x.id !== id), has = (x: Voice) => [x.name, ...x.also].some((n) => new RegExp(`(?<![\\p{L}])${esc(n)}(?![\\p{L}])`, 'u').test(told))
      const turn = !told && last !== null && last !== id && (voices.length === 2 || before === id)
      if (!turn && !(told && has(v) && !others.some(has))) {
        const said = v.also.length ? `${v.also[0]} said` : `said ${v.name}`
        next = { ...b, text: `${b.text.replace(/\.([”"])$/, ',$1').replace(/([^,.?!…])([”"])$/, '$1,$2')} ${said}.` }
        next.speech = b.speech.map((s, i) => (i === b.speech.length - 1 ? { ...s, said: [...next.text.matchAll(QUOTE)].at(-1)![1]!.trim() } : s))
      }
    }
    if (id !== last) before = last
    last = id; told = ''
    return next
  })
}
/** When the telling around a line was invented but the line itself is true, the line stays. */
export function onlySpeech(b: ProseBlock, invented: string[], evidence: Msg[], allowed: string, voices: Voice[]): ProseBlock | null {
  const said = b.speech.map((s) => s.said).filter(Boolean)
  if (!said.length || invented.some((x) => !bare(x) || said.some((s) => bare(s).includes(bare(x)) || bare(x).includes(bare(s))))) return null
  const next: ProseBlock = { ...b, text: said.map((s) => `“${s.replace(/,$/, '.')}”`).join(' '), speech: b.speech.map((s) => ({ ...s, said: s.said.replace(/,$/, '.') })), check: { status: 'supported', note: '' } }
  return storyFindings(next, evidence, allowed, voices).length ? null : next
}
