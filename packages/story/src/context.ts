import { Ai, AiError, currentProvider } from '@epistle/ai'
import { db, schema, type Book } from '@epistle/server'

export interface Ctx { ai: Ai; signal: AbortSignal; progress(fraction: number, step: string): Promise<void>; state: Record<string, unknown>; saveState(): Promise<void> }
export function aiFor(book: Book, signal?: AbortSignal, onWait?: (until: Date | null) => Promise<void>): Ai {
  const p = currentProvider()
  if (!p.local) {
    if (!book.row.consentAi) throw new AiError('This book has no permission to send messages to an AI service. You can allow it on the privacy page for this book.')
    if (book.row.consentProvider !== p.id) throw new AiError(`You agreed to use a different AI service for this book. Review and allow ${p.label} on the privacy page first.`)
  }
  if (!p.configured()) throw new AiError(`${p.label} has no API key yet. Add it to the .env file and restart Epistle.`)
  return new Ai(p, { signal, onWait, record: async (c) => { await db().insert(schema.aiCalls).values({ projectId: book.id, provider: c.provider, model: c.model, purpose: c.purpose, messagesSent: c.messagesSent, inputTokens: c.usage.input, outputTokens: c.usage.output, costUsd: c.usage.costUsd }) } })
}
export async function pool<T>(items: T[], n: number, run: (t: T, i: number) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await run(items[k]!, k) } }))
}
