import 'server-only'
import { aiStatus } from '@epistle/ai'
import type { Insights, StorySettings } from '@epistle/domain'
let prices: { at: number; map: Map<string, [number, number]> } | undefined
/** Public price list; nothing about the person or book is sent. */
async function price(model: string) {
  if (!prices || Date.now() - prices.at > 864e5) {
    try { const r = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(4000) }), j = (await r.json()) as { data: { id: string; pricing: { prompt: string; completion: string } }[] }; prices = { at: Date.now(), map: new Map(j.data.map((m) => [m.id, [Number(m.pricing.prompt), Number(m.pricing.completion)]])) } } catch { return null }
  }
  return prices.map.get(model) ?? null
}
/** Rough costs in dollars, or null when the provider publishes no price we can read. */
export async function estimate(ins: Insights | null, s: StorySettings, chapters = 0) {
  const a = aiStatus()
  const part = { complete: 1, balanced: 0.45, essential: 0.18 }[s.depth]
  if (a.local) return { read: 0, write: 0, messages: ins?.total ?? 0, slow: '' }
  if (a.tight) return { read: 0, write: 0, messages: Math.round((ins?.total ?? 0) * part), slow: a.label }
  if (a.provider !== 'openrouter' || !ins) return null
  const [r, w, e] = await Promise.all([price(a.models.reader), price(a.models.writer), price(a.models.editor)])
  if (!r || !w || !e) return null
  if (![...r, ...w, ...e].some(Boolean)) return { read: 0, write: 0, messages: Math.round(ins.total * part), slow: a.label }
  const words = ins.people.reduce((n, p) => n + p.words, 0), share = part, tokens = (words * 2 + ins.total * 24) * share, n = chapters || s.chapterCount || 10, out = { short: 2200, medium: 3600, long: 5600 }[s.chapterLength]
  const read = tokens * r[0] + tokens * 0.12 * r[1] + 40_000 * e[0] + 6000 * e[1]
  return { read, write: n * (Math.min(tokens / n + 4000, 22_000) * (w[0] + e[0] * 1.4) + out * 1.8 * w[1] + out * e[1]), messages: Math.round(ins.total * share), slow: '' }
}
