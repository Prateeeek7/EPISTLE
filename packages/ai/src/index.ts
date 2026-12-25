import { z } from 'zod'
import { IMAGES, isTight, LLMS, standBy } from './providers'
import { sleep } from './sleep'
import { AiError, type Effort, type LlmProvider, type Role, type Usage } from './types'
export * from './types'
export { IMAGES, isTight, LLMS, roughTokens } from './providers'

export interface CallRecord { provider: string; model: string; purpose: string; messagesSent: number; usage: Usage }
export function currentProvider(): LlmProvider {
  const p = LLMS[process.env.LLM_PROVIDER || 'openrouter']
  if (!p) throw new AiError(`LLM_PROVIDER must be one of: ${Object.keys(LLMS).join(', ')}.`)
  return p
}
export const modelFor = (p: LlmProvider, role: Role) => process.env[`MODEL_${role.toUpperCase()}`] || p.defaults[role]
export function aiStatus() {
  const p = currentProvider(), img = IMAGES[process.env.IMAGE_PROVIDER || 'openrouter']
  return { provider: p.id, label: p.label, local: p.local, tight: isTight(p), ready: p.configured(), models: { reader: modelFor(p, 'reader'), writer: modelFor(p, 'writer'), editor: modelFor(p, 'editor') }, images: { provider: img?.id ?? '', label: img?.label ?? '', model: process.env.MODEL_IMAGE || img?.defaultModel || '', ready: !!img?.configured() } }
}

/** Keep only the JSON Schema keywords every provider's strict mode accepts. Zod still enforces the rest. */
export function strictSchema(schema: z.ZodType): Record<string, unknown> {
  const walk = (n: any): any => {
    if (Array.isArray(n)) return n.map(walk)
    if (!n || typeof n !== 'object') return n
    const o: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(n)) {
      if (['type', 'enum', 'const', 'description'].includes(k)) o[k] = v
      else if (['items', 'anyOf'].includes(k)) o[k] = walk(v)
      else if (k === 'properties') { o.properties = Object.fromEntries(Object.entries(v as object).map(([a, b]) => [a, walk(b)])); o.required = Object.keys(v as object); o.additionalProperties = false }
    }
    return o
  }
  return walk(z.toJSONSchema(schema, { io: 'input' }))
}
export function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')
  try { return JSON.parse(t) } catch { const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1)); throw new Error('not JSON') }
}

export class Ai {
  constructor(readonly provider: LlmProvider, private opts: { record?: (c: CallRecord) => Promise<void>; signal?: AbortSignal; retryDelay?: number; /** Told when a plan's limit is used up, and again (null) when work goes on. */ onWait?: (until: Date | null) => Promise<void> } = {}) {}

  private async retry<T>(run: () => Promise<T>, instead?: () => Promise<T | null>): Promise<T> {
    const tries = isTight(this.provider) ? 2 : 4
    for (let i = 0, waits = 0; ; ) {
      try { return await run() } catch (e) {
        if (!(e instanceof AiError) || !e.retryable) throw e
        // A used-up allowance is not a failure: wait as long as the provider says, up to a day.
        if (e.waitMs && e.waitMs < 26 * 3600_000 && waits++ < 200) {
          // Out for a long while: the computer may do small jobs meanwhile, if it is cool enough.
          if (instead && e.waitMs > 10 * 60_000) { const r = await instead().catch((x) => { if (x instanceof AiError && x.misfit) throw x; return null }); if (r) return r }
          // A crowded free service says "try in 5 seconds" over and over, so ask less often each time.
          const pause = Math.max(e.waitMs, Math.min(60_000, e.waitMs * 1.5 ** Math.min(waits - 1, 12))), long = pause > 90_000
          if (long) await this.opts.onWait?.(new Date(Date.now() + pause))
          await sleep(pause + 1000, this.opts.signal)
          if (long) await this.opts.onWait?.(null)
          continue
        }
        if (i >= tries) throw e
        await sleep((this.opts.retryDelay ?? 1500) * 2 ** i++ * (0.7 + Math.random() * 0.6), this.opts.signal)
      }
    }
  }
  async object<S extends z.ZodType>(role: Role, purpose: string, schema: S, r: { system: string; prompt: string; maxTokens?: number; effort?: Effort; messagesSent?: number }): Promise<z.output<S>> {
    let used = { id: this.provider.id, model: modelFor(this.provider, role) }
    const model = used.model, json = strictSchema(schema)
    let prompt = r.prompt
    for (let attempt = 0; ; attempt++) {
      const ask = { system: r.system, prompt, schema: json, schemaName: purpose.replace(/\W+/g, '_'), maxTokens: r.maxTokens ?? 16_000, effort: r.effort ?? 'low', model, signal: this.opts.signal }
      used = { id: this.provider.id, model }
      // Thinking and answering share one space. A reply that was cut off is asked for again with less thinking.
      const go = (m: string) => this.provider.complete({ ...ask, model: m }).catch((e) => { if (e instanceof AiError && (e.misfit || /ran out of room/.test(e.message))) ask.effort = 'low'; throw e })
      // Never for the prose itself: a small local model would show.
      const instead = role === 'writer' ? undefined : async () => {
        // On a free plan every model has its own daily allowance, so another one can take over before the computer has to.
        // The writer's model never helps: it would be marking its own work, and Groq judges its next request by its longest recent reply.
        const others = isTight(this.provider) ? (['reader', 'editor'] as const).map((x) => modelFor(this.provider, x)).filter((m, i, l) => m !== model && l.indexOf(m) === i) : []
        if (others.length && ask.effort === 'high') ask.effort = 'low'
        for (const other of others) for (let k = 0; k < 3; k++) try { const x = await go(other); used = { id: this.provider.id, model: other }; return x } catch (e) {
          if (!(e instanceof AiError) || this.opts.signal?.aborted) throw e
          if ((!e.retryable && !e.misfit) || (e.waitMs ?? 0) > 120_000 || k === 2) break
          await sleep((e.waitMs ?? 2000) + 500, this.opts.signal)
        }
        const b = await standBy(); if (!b) return null; const x = await b.complete(ask); used = { id: b.id, model: process.env.BACKUP_MODEL || 'qwen3:8b' }; return x }
      const reply = await this.retry(() => go(model), instead).catch((e) => { if (e instanceof AiError && e.misfit) return e.misfit; throw e })
      await this.opts.record?.({ provider: used.id, model: used.model, purpose, messagesSent: r.messagesSent ?? 0, usage: typeof reply === 'string' ? { input: 0, output: 0, costUsd: null } : reply.usage })
      let why: string
      if (typeof reply === 'string') why = reply
      else try { const v = schema.safeParse(parseJson(reply.text)); if (v.success) return v.data; why = v.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') } catch { why = 'the reply was not valid JSON' }
      if (attempt >= 2) throw new AiError(`${this.provider.label} did not return a usable reply (${purpose}).`)
      prompt = `${r.prompt}\n\nYour previous reply could not be used: ${why}. Reply again, following the schema exactly.`
    }
  }
  /** Free prose. Smaller models write noticeably worse when every sentence has to sit inside a data format. */
  async text(role: Role, purpose: string, r: { system: string; prompt: string; maxTokens?: number; effort?: Effort; messagesSent?: number }): Promise<string> {
    const model = modelFor(this.provider, role)
    const reply = await this.retry(() => this.provider.complete({ system: r.system, prompt: r.prompt, maxTokens: r.maxTokens ?? 4000, effort: r.effort ?? 'medium', model, temperature: 0.7, signal: this.opts.signal }))
    await this.opts.record?.({ provider: this.provider.id, model, purpose, messagesSent: r.messagesSent ?? 0, usage: reply.usage })
    return reply.text
  }
  async image(prompt: string) {
    const p = IMAGES[process.env.IMAGE_PROVIDER || 'openrouter']
    if (!p?.configured()) throw new AiError('No image service is set up. Add its key to .env, or use the drawn ornaments.')
    const model = process.env.MODEL_IMAGE || p.defaultModel
    const out = await this.retry(() => p.draw({ prompt, model, signal: this.opts.signal }))
    await this.opts.record?.({ provider: p.id, model, purpose: 'illustration', messagesSent: 0, usage: out.usage })
    return out
  }
}
export { roomFor } from './cool'
