import { currentProvider, isTight } from '@epistle/ai'
import type { Memory } from '@epistle/server'

/** How much to hand a model at once. Small models lose the thread, and free plans refuse large requests. */
export interface Size { batch: number; lanes: number; weave: number; plan: number; listed: number; quotes: number; evidence: number; part: number; whole: boolean }
const WIDE: Size = { batch: 28_000, lanes: 4, weave: 500, plan: 350, listed: Infinity, quotes: 160, evidence: 60_000, part: Infinity, whole: true }
const LOCAL: Size = { ...WIDE, batch: 9_000, lanes: 1, weave: 60, plan: 50, evidence: 11_000 }
/** `part`: words written per request. A longer chapter is written in several parts, each with its own evidence. */
const TIGHT: Size = { batch: 10_000, lanes: 1, weave: 80, plan: 80, listed: 10_500, quotes: 30, evidence: 8_500, part: 420, whole: false }
export const size = (): Size => { const p = currentProvider(); return p.local ? LOCAL : isTight(p) ? TIGHT : WIDE }

/** The most significant memories whose lines fit in `chars`, still in time order. */
export function fitting(ms: Memory[], chars: number, line: (m: Memory) => string): Memory[] {
  if (!Number.isFinite(chars)) return ms
  const keep = new Set<Memory>(); let n = 0
  for (const m of [...ms].sort((a, b) => Number(b.byUser) - Number(a.byUser) || b.significance - a.significance)) { const l = line(m).length + 1; if (n + l > chars) continue; keep.add(m); n += l }
  return ms.filter((m) => keep.has(m))
}
/** Divide memories, already in time order, into chapters that carry similar weight, preferring to cut where time passes. */
export function shareOut(ms: Memory[], chapters: number): Memory[][] {
  const n = Math.min(chapters, ms.length), cuts: number[] = [], sum = [0]
  for (const m of ms) sum.push(sum.at(-1)! + m.significance)
  const gap = (i: number) => Date.parse(`${ms[i]!.from.slice(0, 10)}T00:00:00Z`) - Date.parse(`${ms[i - 1]!.from.slice(0, 10)}T00:00:00Z`)
  for (let k = 1; k < n; k++) {
    const lo = (cuts.at(-1) ?? 0) + 1, hi = ms.length - (n - k), want = (sum.at(-1)! * k) / n
    let near = lo; for (let i = lo; i <= hi; i++) if (Math.abs(sum[i]! - want) < Math.abs(sum[near]! - want)) near = i
    let best = near; for (let i = Math.max(lo, near - 2); i <= Math.min(hi, near + 2); i++) if (gap(i) > gap(best)) best = i
    cuts.push(best)
  }
  return [0, ...cuts].map((a, i) => ms.slice(a, cuts[i] ?? ms.length))
}
/** Asking for more prose than the messages can carry is what makes a model invent, so length follows the evidence. */
export function fairLength(wanted: number, evidence: string[]): number {
  const said = evidence.reduce((n, t) => n + (t.match(/\S+/g)?.length ?? 0), 0)
  return Math.round(Math.min(wanted, Math.max(220, said * 1.6)) / 10) * 10
}
/** Split a chapter's memories, in order, into runs of similar length. */
export function inParts<T>(items: T[], words: number, part: number): T[][] {
  const n = Math.max(1, Math.min(items.length, Math.ceil(words / part)))
  return Array.from({ length: n }, (_, i) => items.slice(Math.round((i * items.length) / n), Math.round(((i + 1) * items.length) / n)))
}
