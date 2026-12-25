import { post } from './http'
import { gently, macBusy } from './cool'
import { sleep } from './sleep'
import { AiError, type ImageProvider, type LlmProvider, type Reply, type Request } from './types'

const key = (k: string) => process.env[k] ?? ''
/** Too small a plan to send a whole chapter's evidence at once. */
export const isTight = (p: LlmProvider) => !p.local && !!p.perMinute && p.perMinute() < 60_000
const num = (n: unknown) => (typeof n === 'number' ? n : 0)

interface ChatReply { choices?: { message?: { content?: string | null; refusal?: string | null; images?: { image_url?: { url?: string } }[] }; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number }; error?: { message?: string } }
function readChat(label: string, r: ChatReply): Reply {
  if (r.error) throw new AiError(`${label}: ${String(r.error.message ?? 'unknown error').slice(0, 200)}`, true)
  const c = r.choices?.[0]
  if (c?.message?.refusal || c?.finish_reason === 'content_filter') throw new AiError(`${label} declined to write this passage. Try a different model or adjust the memories used.`)
  if (c?.finish_reason === 'length') throw new AiError(`${label} ran out of room before finishing.`, true)
  const text = c?.message?.content
  if (!text) throw new AiError(`${label} returned an empty reply.`, true)
  return { text, usage: { input: num(r.usage?.prompt_tokens), output: num(r.usage?.completion_tokens), costUsd: r.usage?.cost ?? null } }
}
const chat = (r: Request) => [{ role: 'system', content: r.system }, { role: 'user', content: r.prompt }]
const jsonFormat = (r: Request) => (r.schema ? { response_format: { type: 'json_schema', json_schema: { name: r.schemaName ?? 'reply', strict: true, schema: r.schema } } } : {})

/** Route only to hosts that do not store prompts for training. Free models often pay for themselves with data, so those must keep nothing at all. */
const PRIVATE_ROUTING = { data_collection: 'deny' }
const routing = (model: string) => ({ ...PRIVATE_ROUTING, ...(model.endsWith(':free') || key('OPENROUTER_ZERO_RETENTION') === 'true' ? { zdr: true } : {}) })

export const openrouter: LlmProvider = {
  id: 'openrouter', label: 'OpenRouter', local: false,
  defaults: { reader: 'anthropic/claude-haiku-5.5', writer: 'anthropic/claude-opus-5.6', editor: 'anthropic/claude-sonnet-5.6' },
  configured: () => !!key('OPENROUTER_API_KEY'),
  async complete(r) {
    return readChat(this.label, await post<ChatReply>(this.label, 'https://openrouter.ai/api/v1/chat/completions', { authorization: `Bearer ${key('OPENROUTER_API_KEY')}` }, {
      model: r.model, messages: chat(r), max_tokens: r.maxTokens, reasoning: { effort: r.effort }, usage: { include: true },
      provider: { ...routing(r.model), ...(r.schema ? { require_parameters: true } : {}) }, ...jsonFormat(r),
    }, r.signal))
  },
}
export const openai: LlmProvider = {
  id: 'openai', label: 'OpenAI', local: false,
  defaults: { reader: 'gpt-6-luna', writer: 'gpt-6.2-sol', editor: 'gpt-6.2-sol' },
  configured: () => !!key('OPENAI_API_KEY'),
  async complete(r) {
    return readChat(this.label, await post<ChatReply>(this.label, 'https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${key('OPENAI_API_KEY')}` }, { model: r.model, messages: chat(r), max_completion_tokens: r.maxTokens, reasoning_effort: r.effort, store: false, ...jsonFormat(r) }, r.signal))
  },
}
export const anthropic: LlmProvider = {
  id: 'anthropic', label: 'Anthropic', local: false,
  defaults: { reader: 'claude-haiku-5-5', writer: 'claude-opus-5-6', editor: 'claude-sonnet-5-6' },
  configured: () => !!key('ANTHROPIC_API_KEY'),
  async complete(r) {
    type R = { content: { type: string; text?: string }[]; stop_reason: string; usage: { input_tokens: number; output_tokens: number } }
    const a = await post<R>(this.label, 'https://api.anthropic.com/v1/messages', { 'x-api-key': key('ANTHROPIC_API_KEY'), 'anthropic-version': '2026-10-21' }, {
      model: r.model, max_tokens: r.maxTokens, system: r.system, messages: [{ role: 'user', content: r.prompt }],
      output_config: { effort: r.effort, ...(r.schema ? { format: { type: 'json_schema', schema: r.schema } } : {}) },
    }, r.signal)
    if (a.stop_reason === 'refusal') throw new AiError('Anthropic declined to write this passage. Try a different model or adjust the memories used.')
    if (a.stop_reason === 'max_tokens') throw new AiError('Anthropic ran out of room before finishing.', true)
    const text = a.content.filter((c) => c.type === 'text').map((c) => c.text).join('')
    if (!text) throw new AiError('Anthropic returned an empty reply.', true)
    return { text, usage: { input: a.usage.input_tokens, output: a.usage.output_tokens, costUsd: null } }
  },
}
interface GeminiReply { candidates?: { content?: { parts?: { text?: string; thought?: boolean; inlineData?: { mimeType: string; data: string } }[] }; finishReason?: string }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } }
const geminiUrl = (m: string) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`
export const gemini: LlmProvider = {
  id: 'gemini', label: 'Google Gemini', local: false,
  defaults: { reader: 'gemini-4-hydrogen', writer: 'gemini-4-neon', editor: 'gemini-4-hydrogen' },
  configured: () => !!key('GEMINI_API_KEY'),
  async complete(r) {
    const a = await post<GeminiReply>(this.label, geminiUrl(r.model), { 'x-goog-api-key': key('GEMINI_API_KEY') }, {
      systemInstruction: { parts: [{ text: r.system }] }, contents: [{ role: 'user', parts: [{ text: r.prompt }] }],
      generationConfig: { maxOutputTokens: r.maxTokens, ...(r.schema ? { responseMimeType: 'application/json', responseJsonSchema: r.schema } : {}) },
    }, r.signal)
    const c = a.candidates?.[0]
    if (c?.finishReason === 'MAX_TOKENS') throw new AiError('Gemini ran out of room before finishing.', true)
    const text = c?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('')
    if (!text) throw new AiError('Gemini declined or returned an empty reply.')
    return { text, usage: { input: num(a.usageMetadata?.promptTokenCount), output: num(a.usageMetadata?.candidatesTokenCount) + num(a.usageMetadata?.thoughtsTokenCount), costUsd: null } }
  },
}
/** A generous overestimate, so a request is never refused for its size. */
export const roughTokens = (t: string) => t.match(/[A-Za-z]{1,5}|\d{1,3}|[^\sA-Za-z\d]/g)?.length ?? 0
const nextTurn = new Map<string, number>()
/** Free plans allow few tokens a minute, so requests to one model take turns and leave room for the count to refill. */
export async function inTurn(model: string, reserve: number, perMinute: number, signal: AbortSignal | undefined, run: () => Promise<Reply>, outPerMinute = Infinity): Promise<Reply> {
  for (let w; (w = (nextTurn.get(model) ?? 0) - Date.now()) > 0; ) {
    // A model that is out for the day is reported, so that another can do the work, instead of being waited for in silence.
    if (w > 120_000) throw new AiError('This model is out of free allowance for now.', true, 429, w)
    await sleep(w, signal)
  }
  const pause = (tokens: number, out = 0) => nextTurn.set(model, Date.now() + Math.max(tokens / perMinute, out / outPerMinute) * 60_000)
  pause(reserve)
  const r = await run().catch((e) => {
    // Turned away at the door: nothing was used, so only the provider's own wait applies.
    if (e instanceof AiError && e.status === 429) nextTurn.set(model, Date.now() + (e.waitMs ?? 0))
    throw e
  })
  pause(r.usage.input + r.usage.output, r.usage.output)
  return r
}
/** Groq throws away a whole reply over one word outside a list, so lists are described and Epistle checks them itself. */
export const describeLists = (n: any): any => Array.isArray(n) ? n.map(describeLists) : !n || typeof n !== 'object' ? n : Array.isArray(n.enum)
  ? { type: 'string', description: `${n.description ? `${n.description}. ` : ''}Exactly one of: ${n.enum.join(', ')}` } : Object.fromEntries(Object.entries(n).map(([k, v]) => [k, describeLists(v)]))
export const groq: LlmProvider = {
  id: 'groq', label: 'Groq', local: false,
  // Each model has its own free daily allowance, so the work is spread over three of them.
  // Qwen has much the best prose, but the free plan lets it write only 1,000 tokens a minute, so it writes scenes and nothing longer.
  defaults: { reader: 'openai/gpt-oss-120b', writer: 'qwen/qwen3.8-27b', editor: 'openai/gpt-oss-20b' },
  configured: () => !!key('GROQ_API_KEY'),
  perMinute: () => Number(key('GROQ_TOKENS_PER_MINUTE')) || 8000,
  async complete(ask) {
    const r = { ...ask, schema: describeLists(ask.schema) as Request['schema'] }, limit = this.perMinute!(), asked = roughTokens(r.system) + roughTokens(r.prompt) + Math.ceil(JSON.stringify(r.schema ?? '').length / 4) + 60
    const terse = isTight(this) && r.model.startsWith('qwen/')
    const room = Math.min(r.maxTokens, terse ? 980 : Infinity, Math.floor(limit * 0.97) - asked)
    if (room < 900) throw new AiError('That is more than Groq accepts in one request on your plan. Choose fewer passages, or a shorter chapter length.')
    const send = (space: number) => inTurn(r.model, asked + space, limit, r.signal, async () => readChat(this.label, await post<ChatReply>(this.label, 'https://api.groq.com/openai/v1/chat/completions', { authorization: `Bearer ${key('GROQ_API_KEY')}` }, {
      model: r.model, messages: chat(r), max_completion_tokens: space, // Thinking shares the reply's space, so on a small plan the longest setting would crowd out the answer.
      ...(terse ? { reasoning_effort: 'none' } : { reasoning_effort: isTight(this) && r.effort === 'high' ? 'medium' : r.effort, include_reasoning: false }),
      ...(r.temperature === undefined ? {} : { temperature: r.temperature }), ...jsonFormat(r),
    }, r.signal)), terse ? 1000 : Infinity)
    // Groq refuses a request whose reply might pass the limit. It names the limit, so ask once more within it.
    return send(room).catch((e) => {
      const less = e instanceof AiError && e.allowed ? Math.floor(e.allowed * 0.98) : 0
      if (less < 700 || less >= room) throw e
      return send(less)
    })
  },
}
/** Runs on this computer: nothing is transmitted. */
export const ollama: LlmProvider = {
  id: 'ollama', label: 'Ollama (this computer)', local: true,
  defaults: { reader: 'qwen3:8b', writer: 'qwen3:8b', editor: 'qwen3:8b' },
  configured: () => true,
  async complete(r) {
    type R = { message?: { content?: string }; done_reason?: string; prompt_eval_count?: number; eval_count?: number }
    const a = await post<R>('Ollama', `${process.env.OLLAMA_URL || 'http://127.0.0.1:11434'}/api/chat`, {}, { model: r.model, messages: chat(r), stream: false, think: false, ...(r.schema ? { format: r.schema } : {}), options: { num_ctx: 16384, num_predict: Math.min(r.maxTokens, 6000), temperature: 0.6 } }, r.signal)
    if (a.done_reason === 'length') throw new AiError('The local model ran out of room before finishing.', true)
    if (!a.message?.content) throw new AiError('The local model returned an empty reply.', true)
    return { text: a.message.content, usage: { input: num(a.prompt_eval_count), output: num(a.eval_count), costUsd: 0 } }
  },
}
/** Ollama as a stand-by for a cloud service whose allowance ran out: short, spaced-out jobs, and only while the computer is cool. */
export async function standBy(): Promise<LlmProvider | null> {
  if (process.env.BACKUP_PROVIDER !== 'ollama') return null
  const url = process.env.OLLAMA_URL || 'http://127.0.0.1:11434'
  if (!(await fetch(`${url}/api/version`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false)) || (await macBusy())) return null
  return { ...ollama, complete: (r) => gently(async () => {
    type R = { message?: { content?: string }; done_reason?: string; prompt_eval_count?: number; eval_count?: number }
    // Unloaded after a minute, so its memory goes back to everything else.
    const a = await post<R>('Ollama', `${url}/api/chat`, {}, { model: process.env.BACKUP_MODEL || 'qwen3:8b', messages: chat(r), stream: false, think: false, keep_alive: '60s', ...(r.schema ? { format: r.schema } : {}), options: { num_ctx: 8192, num_predict: 1500, num_thread: 4, temperature: 0.2 } }, r.signal ? AbortSignal.any([r.signal, AbortSignal.timeout(150_000)]) : AbortSignal.timeout(150_000))
    if (a.done_reason === 'length' || !a.message?.content) throw new AiError('The model on this computer did not finish.')
    return { text: a.message.content, usage: { input: num(a.prompt_eval_count), output: num(a.eval_count), costUsd: 0 } }
  }, r.signal) }
}
export const LLMS: Record<string, LlmProvider> = { openrouter, groq, anthropic, openai, gemini, ollama }

const dataUrl = (s: string) => { const m = /^data:([^;]+);base64,(.+)$/s.exec(s); if (!m) throw new AiError('The image service returned no picture.', true); return { mime: m[1]!, bytes: Buffer.from(m[2]!, 'base64') } }
export const IMAGES: Record<string, ImageProvider> = {
  openrouter: {
    id: 'openrouter', label: 'OpenRouter', defaultModel: 'google/gemini-nano-banana-3', configured: () => !!key('OPENROUTER_API_KEY'),
    async draw(r) {
      const a = await post<ChatReply>('OpenRouter', 'https://openrouter.ai/api/v1/chat/completions', { authorization: `Bearer ${key('OPENROUTER_API_KEY')}` }, { model: r.model, messages: [{ role: 'user', content: r.prompt }], modalities: ['image', 'text'], usage: { include: true }, provider: PRIVATE_ROUTING }, r.signal)
      return { ...dataUrl(a.choices?.[0]?.message?.images?.[0]?.image_url?.url ?? ''), usage: { input: num(a.usage?.prompt_tokens), output: num(a.usage?.completion_tokens), costUsd: a.usage?.cost ?? null } }
    },
  },
  gemini: {
    id: 'gemini', label: 'Google Gemini', defaultModel: 'gemini-nano-banana-3', configured: () => !!key('GEMINI_API_KEY'),
    async draw(r) {
      const a = await post<GeminiReply>('Google Gemini', geminiUrl(r.model), { 'x-goog-api-key': key('GEMINI_API_KEY') }, { contents: [{ role: 'user', parts: [{ text: r.prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }, r.signal)
      const d = a.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData
      if (!d) throw new AiError('The image service returned no picture.', true)
      return { mime: d.mimeType, bytes: Buffer.from(d.data, 'base64'), usage: { input: num(a.usageMetadata?.promptTokenCount), output: num(a.usageMetadata?.candidatesTokenCount), costUsd: null } }
    },
  },
  openai: {
    id: 'openai', label: 'OpenAI', defaultModel: 'gpt-image-1', configured: () => !!key('OPENAI_API_KEY'),
    async draw(r) {
      const a = await post<{ data?: { b64_json?: string }[] }>('OpenAI', 'https://api.openai.com/v1/images/generations', { authorization: `Bearer ${key('OPENAI_API_KEY')}` }, { model: r.model, prompt: r.prompt, size: '1024x1536' }, r.signal)
      const b = a.data?.[0]?.b64_json
      if (!b) throw new AiError('The image service returned no picture.', true)
      return { mime: 'image/png', bytes: Buffer.from(b, 'base64'), usage: { input: 0, output: 0, costUsd: null } }
    },
  },
}
