import type { ProseBlock } from '@epistle/domain'
import { formatDate } from '@epistle/domain'
import type { Msg } from '@epistle/server'

const norm = (t: string) => t.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

/**
 * Checks that need no model. Each finding names something in the prose that the
 * supplied evidence does not contain.
 */
export function mechanicalFindings(text: string, evidence: Msg[], allowed: string, story = false): string[] {
  const out: string[] = [], hay = ` ${norm(evidence.map((m) => m.text).join(' \n '))} ${norm(allowed)} `
  // In a story the spoken lines are in English and are checked against their own messages instead.
  if (!story) for (const m of text.matchAll(/[“"]([^”"]{3,}?)[”"]/g)) if (!hay.includes(` ${norm(m[1]!)} `)) out.push(`The quotation “${m[1]!.slice(0, 80)}” is not an exact line from the messages.`)
  // Models also quote in italics. Short emphasis is fine; a phrase must be real.
  for (const m of text.matchAll(/\*([^*\n]+)\*/g)) if (norm(m[1]!).split(' ').length >= 4 && !hay.includes(` ${norm(m[1]!)} `)) out.push(`The italic phrase “${m[1]!.slice(0, 80)}” is not an exact line from the messages.`)
  // Prose about the export instead of the people breaks the book's spell. If somebody typed the word themselves, it stays.
  for (const m of text.matchAll(/\b(timestamps?|time ?stamped|the (?:record|file|export|transcript|evidence|log)|not included in|no (?:indication|evidence|description) of|the screen|(?:phone|computer) screen)\b/gi)) if (!hay.includes(` ${norm(m[0])} `)) out.push(`“${m[0]}” speaks about the chat file or a screen, not about the people.`)
  const known = norm(allowed), dates = new Set(evidence.map((m) => m.at.slice(0, 10)))
  const has = (test: (d: string) => boolean) => [...dates].some(test)
  const FULL = /\b(\d{1,2})(?:st|nd|rd|th)?(?:\s+of)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)(?:,?\s+(\d{4}))?|\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?!\d)/g
  for (const m of text.matchAll(FULL)) {
    const day = Number(m[1] ?? m[5]), month = MONTHS.indexOf((m[2] ?? m[4])!.toLowerCase()) + 1, year = m[3] ?? m[6]
    if (!has((d) => Number(d.slice(8)) === day && Number(d.slice(5, 7)) === month && (!year || d.startsWith(year))) && !known.includes(norm(m[0]))) out.push(`The date “${m[0].trim()}” does not match any message in the evidence.`)
  }
  for (const m of text.replace(FULL, ' ').matchAll(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+((?:19|20)\d{2})\b/g)) {
    const mm = String(MONTHS.indexOf(m[1]!.toLowerCase()) + 1).padStart(2, '0')
    if (!has((d) => d.startsWith(`${m[2]}-${mm}`)) && !known.includes(norm(m[0]))) out.push(`“${m[0]}” does not match any message in the evidence.`)
  }
  const spoken = `${evidence.map((m) => `${m.text} ${m.at}`).join(' ')} ${allowed}`
  for (const m of text.matchAll(/\b(\d{1,2}):(\d{2})\s*([ap])?\.?m?\b/gi)) {
    const h = Number(m[1]) % 12, mi = m[2]!
    if (!evidence.some((e) => Number(e.at.slice(11, 13)) % 12 === h && e.at.slice(14, 16) === mi) && !spoken.includes(`${m[1]}:${mi}`)) out.push(`The time “${m[0].trim()}” does not match any message in the evidence.`)
  }
  return [...new Set(out)]
}
export const checkNote = (findings: string[]) => findings.join(' ').slice(0, 900)
export const evidenceDates = (ms: Msg[]) => [...new Set(ms.map((m) => formatDate(m.at)))].join(', ')
export const isProse = (b: { type: string }): b is ProseBlock => b.type === 'prose'
