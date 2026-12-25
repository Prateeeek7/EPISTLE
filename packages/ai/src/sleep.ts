export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => {
  if (signal?.aborted) return no(signal.reason)
  const stop = () => { clearTimeout(t); no(signal!.reason) }
  const t = setTimeout(() => { signal?.removeEventListener('abort', stop); ok() }, ms)
  signal?.addEventListener('abort', stop, { once: true })
})
