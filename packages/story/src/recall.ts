import type { Msg } from '@epistle/server'

export interface Passage { idx: number; from: number; to: number; messages: Msg[] }
const gap = (a: Msg, b: Msg) => Date.parse(`${b.at}Z`) - Date.parse(`${a.at}Z`)

/** Cut the conversation where it naturally pauses; long sessions are split by size. */
export function toPassages(messages: Msg[], max = 40, chars = 2200): Passage[] {
  const out: Passage[] = []
  let cur: Msg[] = [], size = 0
  const push = () => { if (cur.length) out.push({ idx: out.length, from: cur[0]!.seq, to: cur.at(-1)!.seq, messages: cur }); cur = []; size = 0 }
  for (const m of messages) {
    if (cur.length && (gap(cur.at(-1)!, m) > 3 * 36e5 || cur.length >= max || size + m.text.length > chars)) push()
    cur.push(m); size += m.text.length + 12
  }
  push()
  return out
}

export interface Embedder { embed(texts: string[], kind: 'query' | 'passage'): Promise<Float32Array[]> }
let loading: Promise<Embedder> | undefined
/** Multilingual embeddings computed on this computer; only the model file is downloaded. */
export function localEmbedder(): Promise<Embedder> {
  return (loading ??= (async () => {
    const { pipeline, env } = await import('@huggingface/transformers')
    const { ROOT } = await import('@epistle/server')
    env.cacheDir = `${ROOT}/.data/models`
    const run = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', { dtype: 'q8', session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 } })
    return {
      async embed(texts, kind) {
        const out: Float32Array[] = []
        for (let i = 0; i < texts.length; i += 16) {
          const t = await run(texts.slice(i, i + 16).map((x) => `${kind}: ${x.slice(0, 1500)}`), { pooling: 'mean', normalize: true })
          const d = t.dims[1]!
          for (let j = 0; j < t.dims[0]!; j++) out.push(Float32Array.from((t.data as Float32Array).subarray(j * d, (j + 1) * d)))
        }
        return out
      },
    } satisfies Embedder
  })().catch((e) => { loading = undefined; throw e }))
}

const terms = (t: string) => t.toLowerCase().normalize('NFC').match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? []

/** Searchable memory of one conversation: BM25 and meaning, fused by rank. Lives in RAM, decrypted only while in use. */
export class Recall {
  private df = new Map<string, number>()
  private tf: Map<string, number>[] = []
  private len: number[] = []
  private avg: number
  constructor(readonly passages: Passage[], private vectors: (Float32Array | null)[] = [], private embedder?: Embedder) {
    for (const p of passages) {
      const f = new Map<string, number>(); let n = 0
      for (const t of terms(p.messages.map((m) => m.text).join(' '))) { f.set(t, (f.get(t) ?? 0) + 1); n++ }
      for (const t of f.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1)
      this.tf.push(f); this.len.push(n)
    }
    this.avg = this.len.reduce((a, b) => a + b, 0) / (this.len.length || 1) || 1
  }
  async search(query: string, k = 8, range?: { from?: string | null; to?: string | null }): Promise<Passage[]> {
    const ok = (p: Passage) => (!range?.from || p.messages.at(-1)!.at >= range.from) && (!range?.to || p.messages[0]!.at <= range.to)
    const idx = this.passages.map((_, i) => i).filter((i) => ok(this.passages[i]!))
    const q = [...new Set(terms(query))], N = this.passages.length
    const lex = idx.map((i) => [i, q.reduce((s, t) => { const f = this.tf[i]!.get(t); if (!f) return s; const d = this.df.get(t)!; return s + Math.log(1 + (N - d + 0.5) / (d + 0.5)) * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * this.len[i]! / this.avg)) }, 0)] as const).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1])
    const score = new Map<number, number>()
    lex.slice(0, 60).forEach(([i], r) => score.set(i, 1 / (60 + r)))
    if (this.embedder && this.vectors.some(Boolean)) {
      const [v] = await this.embedder.embed([query], 'query')
      idx.filter((i) => this.vectors[i]).map((i) => [i, dot(v!, this.vectors[i]!)] as const).sort((a, b) => b[1] - a[1]).slice(0, 60).forEach(([i], r) => score.set(i, (score.get(i) ?? 0) + 1 / (60 + r)))
    }
    return [...score].sort((a, b) => b[1] - a[1]).slice(0, k).map(([i]) => this.passages[i]!)
  }
}
const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s }
export const packVector = (v: Float32Array) => Buffer.from(v.buffer, v.byteOffset, v.byteLength)
export const unpackVector = (b: Buffer) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer)
