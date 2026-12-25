import { AiError } from './types'
const TIMEOUT = 8 * 60_000

export async function post<T>(label: string, url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) : AbortSignal.timeout(TIMEOUT) })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new AiError(`${label} could not be reached. Check your connection and try again.`, true)
  }
  if (res.ok) return (await res.json()) as T
  const s = res.status
  const detail = await res.json().then((j: any) => String(j?.error?.message ?? j?.error ?? '').slice(0, 400), () => '')
  if (s === 401 || s === 403) throw new AiError(`${label} rejected the API key or this model is not allowed for it. Check your .env file. ${detail.slice(0, 200)}`.trim(), false, s)
  if (s === 402) throw new AiError(`${label} is out of credit. Add credit to your account, then resume.`, false, s)
  if (s === 404) throw new AiError(`${label} has no available endpoint for this model with private routing. Choose another model in .env. ${detail.slice(0, 200)}`.trim(), false, s)
  if (s === 413) throw new AiError(`That was more than ${label} accepts in one request on your plan. Choose a smaller part, or a shorter chapter length.`, false, s)
  // Refused for the length of the reply it might write. The limit is named, so the caller can ask for less.
  const over = s === 429 ? /output tokens per minute.*?Limit (\d+), Requested (\d+)/is.exec(detail) : null
  if (over && Number(over[2]) > Number(over[1])) throw new AiError(`${label} does not allow this model that much text a minute on your plan. Choose another model in .env.`, false, s, undefined, undefined, Number(over[1]))
  // Too large ever to fit this plan's rate, so waiting would not help.
  if (s === 429 && (/too large/i.test(detail) || (res.headers.get('x-should-retry') === 'false' && !res.headers.get('retry-after') && !/try again in/i.test(detail)))) throw new AiError(`${label} does not allow this model that much text a minute on your plan. Choose another model in .env.`, false, s)
  const said = /try again in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?/i.exec(detail)
  const wait = Number(res.headers.get('retry-after')) || (said ? Number(said[1] ?? 0) * 3600 + Number(said[2] ?? 0) * 60 + Number(said[3] ?? 0) : 0)
  if (s === 429) throw new AiError(`${label} is limiting requests right now. Your work so far is saved.`, true, s, wait > 0 ? wait * 1000 : undefined)
  // The model lost the thread of the reply format; asking again usually works.
  if (s === 400 && /(?:generated?|validate) JSON|json_validate/i.test(detail)) throw new AiError(`${label} did not return a usable reply.`, false, s, undefined, /Error: (.*)/s.exec(detail)?.[1] ?? 'the reply was not valid JSON')
  if (s >= 500 || s === 408) throw new AiError(`${label} had a temporary fault (${s}).`, true, s)
  throw new AiError(`${label} refused the request (${s}). ${detail.slice(0, 200)}`.trim(), false, s)
}
