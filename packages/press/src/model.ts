import type { ChapterBody, CoverSpec, Matter, StorySettings } from '@epistle/domain'
import { formatDate } from '@epistle/domain'

export interface PressMessage { seq: number; at: string; kind: string; text: string; who: string; side: number; omitted: boolean }
export interface PressPhoto { bytes: Buffer; ext: 'jpg' | 'png' }
/** Everything the press needs, already decrypted and resolved. It knows nothing of databases or models. */
export interface PressInput {
  settings: StorySettings; matter: Matter; cover: CoverSpec; total: number
  chapters: { body: ChapterBody }[]; messages: Map<number, PressMessage>; photo(id: string): PressPhoto | undefined
  missing: { omitted: number; deleted: number }; span: { from: string; to: string }
}
const NUM = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty']
export const chapterWord = (n: number) => `Chapter ${NUM[n] ?? n}`
const MEDIA: Record<string, string> = { image: 'a photograph', video: 'a video', audio: 'a voice note', sticker: 'a sticker', gif: 'a GIF', document: 'a document', contact: 'a contact card', deleted: 'a message, deleted', poll: 'a poll', location: 'a location' }

export const smart = (t: string) => t.replace(/(^|[\s(\[—–-])"/g, '$1“').replace(/"/g, '”').replace(/(^|[\s(\[—–])'/g, '$1‘').replace(/'/g, '’').replace(/\.\.\./g, '…')
/** `*italic*` is the only inline mark a manuscript carries. */
export function toRuns(text: string): { t: string; i: boolean }[] {
  return smart(text.replace(/\s+/g, ' ').trim()).split(/(\*[^*\n]+\*)/g).filter(Boolean).map((p) => (/^\*[^*]+\*$/.test(p) ? { t: p.slice(1, -1), i: true } : { t: p, i: false }))
}
type Run = { t: string; i: boolean }
/** Words as lists of pieces, so "*wet*," stays one word when a line is measured. */
export function toWords(runs: Run[]): Run[][] {
  const out: Run[][] = [[]]
  for (const r of runs) r.t.split(' ').forEach((t, k) => { if (k) out.push([]); if (t) out.at(-1)!.push({ t, i: r.i }) })
  return out.filter((w) => w.length)
}
export type Resolved =
  | { type: 'prose'; runs: Run[]; words: Run[][] }
  | { type: 'excerpt'; date: string; messages: { who: string; side: number; first: boolean; media: string; text: string; gloss: string; at: string }[] }
  | { type: 'photo'; ids: string[]; layout: string; caption: string }
  | { type: 'illustration'; motif: string; id: string | null; caption: string }
  | { type: 'note'; text: string; author: string } | { type: 'date'; date: string; label: string } | { type: 'break' }

export function resolveBlocks(c: ChapterBody, p: PressInput): Resolved[] {
  return c.blocks.flatMap((b): Resolved[] => {
    switch (b.type) {
      case 'prose': { const runs = toRuns(b.text); return b.text.trim() ? [{ type: 'prose', runs, words: toWords(runs) }] : [] }
      case 'excerpt': {
        const ms = b.seqs.flatMap((s) => p.messages.get(s) ?? [])
        if (!ms.length) return []
        // One heading per day, so a reader always knows when words were sent.
        const days = new Map<string, typeof ms>()
        for (const m of ms) days.set(m.at.slice(0, 10), [...(days.get(m.at.slice(0, 10)) ?? []), m])
        return [...days].map(([day, list]) => ({ type: 'excerpt' as const, date: formatDate(day), messages: list.map((m, i) => ({ who: m.who, side: m.side, first: list[i - 1]?.who !== m.who, media: MEDIA[m.kind] ? `${MEDIA[m.kind]}${m.omitted ? ', not in the export' : ''}` : '', text: m.kind === 'deleted' ? '' : m.text, gloss: p.settings.translations ? b.glosses[String(m.seq)] ?? '' : '', at: m.at })) }))
      }
      case 'photo': { const ids = b.mediaIds.filter((id) => p.photo(id)); return ids.length ? [{ type: 'photo', ids, layout: b.layout, caption: smart(b.caption) }] : [] }
      case 'illustration': return [{ type: 'illustration', motif: b.motif || c.motif, id: b.mediaId && p.photo(b.mediaId) ? b.mediaId : null, caption: smart(b.caption) }]
      case 'note': return b.text.trim() ? [{ type: 'note', text: b.text, author: b.author }] : []
      case 'date': return [{ type: 'date', date: /^\d{4}-\d{2}-\d{2}/.test(b.at) ? formatDate(b.at) : b.at, label: smart(b.label) }]
      default: return [{ type: 'break' }]
    }
  })
}
export function epigraph(c: ChapterBody, p: PressInput) {
  const m = c.epigraphSeq === null ? undefined : p.messages.get(c.epigraphSeq)
  return m?.text ? { text: m.text, gloss: p.settings.translations ? c.epigraphGloss : '', by: `${m.who}, ${formatDate(m.at)}` } : null
}
export const monthSpan = (a: string | null, b: string | null) => (a ? (b && b.slice(0, 7) !== a.slice(0, 7) ? `${formatDate(a, 'month')} to ${formatDate(b, 'month')}` : formatDate(a, 'month')) : '')
export function colophon(p: PressInput): string[] {
  const ai = p.chapters.some((c) => c.body.blocks.some((b) => b.type === 'prose' && b.sources.length))
  const pics = p.chapters.some((c) => c.body.blocks.some((b) => b.type === 'illustration' && b.mediaId))
  const gone = p.missing.omitted + p.missing.deleted ? [`Some of the conversation is missing. ${[p.missing.omitted ? p.missing.omitted === 1 ? 'One photograph, recording or file was not in the export' : `${p.missing.omitted.toLocaleString('en-GB')} photographs, recordings or files were not in the export` : '', p.missing.deleted ? p.missing.deleted === 1 ? 'one message had been deleted' : `${p.missing.deleted.toLocaleString('en-GB')} messages had been deleted` : ''].filter(Boolean).join(', and ')}. Nothing has been imagined in their place.`] : []
  const drawn = pics ? ['Some illustrations were generated by artificial intelligence. They show no real person or place.'] : []
  const edited = p.chapters.some((c) => c.body.blocks.some((b) => b.type === 'prose' && b.check.status === 'edited'))
  // A storybook prints no messages, so it says instead where its spoken lines come from.
  if (p.chapters.some((c) => c.body.blocks.some((b) => b.type === 'prose' && b.speech.length)) && !p.chapters.some((c) => c.body.blocks.some((b) => b.type === 'excerpt'))) return [
    `This is a true story. What people say in it comes from the WhatsApp messages they sent each other between ${formatDate(p.span.from, 'month')} and ${formatDate(p.span.to, 'month')}, put into English, tidied, and sometimes shortened. The telling was written with the help of artificial intelligence and checked against the messages.${edited ? ' The person who made this book then edited it.' : ''}`,
    ...gone, ...drawn,
  ]
  return [
    `The story in these pages comes from ${p.total ? `${p.total.toLocaleString('en-GB')} WhatsApp messages` : 'WhatsApp messages'} exchanged between ${formatDate(p.span.from)} and ${formatDate(p.span.to)}.`,
    'Passages set apart with a date and the names of the people speaking are real messages, printed as they were sent, spelling included.' + (p.settings.translations ? ' Lines in italics beneath them are translations.' : ''),
    ai ? 'The narration between them was written with the help of artificial intelligence, and checked against the messages.' + (edited ? ' The person who made this book then edited it.' : '') : 'The narration between them was written by the person who made this book.',
    ...gone, ...drawn,
  ]
}
export function preflight(p: PressInput): string[] {
  const out: string[] = [], all = [p.matter.title, p.matter.subtitle, p.matter.author, p.matter.dedication, ...p.chapters.flatMap((c) => [c.body.title, ...resolveBlocks(c.body, p).flatMap((b) => (b.type === 'prose' ? b.runs.map((r) => r.t) : b.type === 'excerpt' ? b.messages.map((m) => m.text) : []))])].join(' ')
  const other = [...new Set([...all.matchAll(/[\p{L}]/gu)].map((m) => m[0]).filter((c) => !/[\p{Script=Latin}\p{Script=Devanagari}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}]/u.test(c)))]
  if (other.length) out.push(`The book fonts cannot print some letters used here (${other.slice(0, 8).join(' ')}). They will appear as empty boxes unless you edit or remove those passages.`)
  const bad = p.chapters.reduce((n, c) => n + c.body.blocks.filter((b) => b.type === 'prose' && b.check.status === 'unsupported').length, 0)
  if (bad) out.push(`${bad} ${bad === 1 ? 'passage is' : 'passages are'} still marked as not supported by the messages. Review ${bad === 1 ? 'it' : 'them'} in the manuscript.`)
  if (p.chapters.some((c) => !c.body.blocks.length)) out.push('Some chapters have not been written yet and will print as an opening page only.')
  return out
}
