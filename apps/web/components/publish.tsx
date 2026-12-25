'use client'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { active, api, useAction, useWork } from '@/lib/client'
import { Failed } from './ui'
type Kind = 'pdf' | 'print' | 'cover' | 'epub'
interface Exp { id: string; kind: string; bytes: number; pages: number | null; createdAt: string }
const KINDS: [Kind, string, string][] = [['pdf', 'The book, as a PDF', 'With its covers, for reading on a screen or sending to someone'], ['epub', 'E-book (EPUB)', 'For Apple Books, Kobo and most reading apps'], ['print', 'Print interior (PDF)', 'Facing margins, 0.125 in bleed, trim marked in the file, fonts embedded'], ['cover', 'Print cover (PDF)', 'Back, spine and front on one sheet, with the spine fitted to the page count']]
const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)

export function Publish({ id, title, author, stamp, ground, ink, exports, written, trim }: { id: string; title: string; author: string; stamp: number; ground: string; ink: string; exports: Exp[]; written: boolean; trim: [number, number] }) {
  const [warn, setWarn] = useState<string[]>([]), [pages, setPages] = useState(0), [turn, setTurn] = useState(-28), { error, pending, run } = useAction(), router = useRouter(), work = useWork(id), [want, setWant] = useState<Kind[]>(['pdf'])
  useEffect(() => { void api(`/books/${id}/preflight`).then((r) => setWarn(r.warnings), () => {}) }, [id, stamp])
  const j = work.job, busy = active(j) && j!.kind === 'export', d = Math.max(10, Math.min(60, pages * 0.0025 * 44))
  return <main><section className="band" style={{ padding: 'clamp(24px,4vw,48px) 0 40px' }}><div className="wrap" style={{ maxWidth: 1300 }}><h1 style={{ textAlign: 'center', marginBottom: 28 }}>{title || 'Your book'}</h1><Reader url={`/api/books/${id}/preview.pdf?v=${stamp}`} onPages={setPages} /></div></section>
    <div className="wrap" style={{ paddingBlock: 'clamp(40px,6vw,80px)' }}><div className="cols" style={{ gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1fr)' }}><section className="stack" style={{ gap: 22 }}><h2>Take it with you</h2>{!written && <p className="notice">Some chapters are not written yet. You can still make files to see how the book looks.</p>}{warn.map((w) => <p key={w} className="notice bad">{w}</p>)}
      <div>{KINDS.map(([k, t, n]) => <label key={k} className="check" style={{ padding: '12px 0', borderTop: '1px solid var(--line)' }}><input type="checkbox" checked={want.includes(k)} onChange={(e) => setWant(e.target.checked ? [...want, k] : want.filter((x) => x !== k))} /><span><b>{t}</b><span className="hint">{n}</span></span></label>)}</div>
      {j?.status === 'failed' && j.kind === 'export' && <Failed job={j} />}{error && <p className="error" role="alert">{error}</p>}
      <div className="row"><button className="btn" disabled={!want.length || busy || pending} onClick={() => void run(() => work.start('export', { kinds: KINDS.map(([k]) => k).filter((k) => want.includes(k)) }))}>{busy ? 'Making your files…' : 'Make the files'}</button>{busy && <span className="muted" role="status">{j!.step}</span>}</div>
      {exports.length > 0 && <div><h3 style={{ marginBottom: 8 }}>Ready to download</h3>{exports.map((e) => <div key={e.id} className="row between" style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}><span><a href={`/api/books/${id}/exports/${e.id}`}>{KINDS.find(([k]) => k === e.kind)?.[1]}</a><span className="muted small" style={{ display: 'block' }}>{new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(e.createdAt))}, {size(e.bytes)}{e.pages ? `, ${e.pages} pages` : ''}</span></span><button className="link small" onClick={() => void run(async () => { await api(`/books/${id}/exports/${e.id}`, 'DELETE'); router.refresh() })}>Delete</button></div>)}</div>}
      <p className="hint">Pictures are saved in RGB. Most print-on-demand services accept this; if yours needs CMYK, ask them to convert it. Page count and paper decide the spine, so make the cover file last.</p></section>
      <section style={{ display: 'grid', justifyItems: 'center', gap: 20, position: 'sticky', top: 90 }}><div className="solid" style={{ ['--w' as string]: `${trim[0] * 44}px`, ['--h' as string]: `${trim[1] * 44}px`, ['--d' as string]: `${d}px`, ['--turn' as string]: `${turn}deg` }}><div><div className="f front"><img src={`/api/books/${id}/cover.svg?v=${stamp}`} alt="Front cover" /></div><div className="spine" style={{ background: ground, color: ink }}>{d > 16 && <span>{title}</span>}</div><div className="f rear" style={{ background: ground }}><BackCover url={`/api/books/${id}/preview.pdf?v=${stamp}`} /></div></div></div>
        <div className="seg">{([[-28, 'Front'], [58, 'Spine'], [152, 'Back']] as const).map(([v, t]) => <button key={t} aria-pressed={turn === v} onClick={() => setTurn(v)}>{t}</button>)}</div><p className="muted small">{pages ? `${pages - 2} pages, ${trim[0]} × ${trim[1]} in. ${author}` : ''}</p></section></div></div></main>
}
const docs = new Map<string, Promise<PDFDocumentProxy>>()
function openPdf(url: string) {
  if (!docs.has(url)) docs.set(url, (async () => { const lib = await import('pdfjs-dist'); lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString(); const r = await fetch(url); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'The preview could not be made.'); return lib.getDocument({ data: await r.arrayBuffer() }).promise })().catch((e) => { docs.delete(url); throw e }))
  return docs.get(url)!
}
function Leaf({ doc, n, height }: { doc: PDFDocumentProxy; n: number; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => { let off = false, task: { cancel(): void; promise: Promise<void> } | undefined; void doc.getPage(n).then((pg) => { const c = ref.current; if (off || !c) return; const base = pg.getViewport({ scale: 1 }), px = Math.min(2, devicePixelRatio || 1), v = pg.getViewport({ scale: (height / base.height) * px }); c.width = v.width; c.height = v.height; c.style.width = `${v.width / px}px`; c.style.height = 'auto'; task = pg.render({ canvas: c, viewport: v }); task.promise.catch(() => {}) }); return () => { off = true; task?.cancel() } }, [doc, n, height])
  return <canvas ref={ref} role="img" aria-label={`Page ${n}`} />
}
function BackCover({ url }: { url: string }) { const [doc, set] = useState<PDFDocumentProxy | null>(null); useEffect(() => { let on = true; void openPdf(url).then((d) => { if (on) set(d) }, () => {}); return () => { on = false } }, [url]); return doc ? <Leaf doc={doc} n={doc.numPages} height={374} /> : null }
/** Turns the pages of the real exported PDF, so what you see is what prints. */
function Reader({ url, onPages }: { url: string; onPages: (n: number) => void }) {
  const [doc, set] = useState<PDFDocumentProxy | null>(null), [at, go] = useState(0), [error, setError] = useState(''), [box, setBox] = useState({ w: 1000, h: 700 })
  useEffect(() => { let on = true; set(null); openPdf(url).then((d) => { if (on) { set(d); onPages(d.numPages) } }, (e) => on && setError((e as Error).message)); return () => { on = false } }, [url, onPages])
  useEffect(() => { const f = () => setBox({ w: innerWidth, h: innerHeight }); f(); addEventListener('resize', f); return () => removeEventListener('resize', f) }, [])
  // Views: cover alone, then page one alone on the right, then facing pairs, then the back cover alone.
  const total = doc?.numPages ?? 0, single = box.w < 800, views: number[][] = []
  if (single) for (let n = 1; n <= total; n++) views.push([n]); else if (total) { views.push([1], [2]); for (let n = 3; n < total; n += 2) views.push(n + 1 < total ? [n, n + 1] : [n]); views.push([total]) }
  const last = views.length - 1, move = useCallback((d: number) => go((a) => Math.max(0, Math.min(last, a + d))), [last])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return; if (e.key === 'ArrowRight') move(1); if (e.key === 'ArrowLeft') move(-1) }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [move])
  if (error) return <p className="notice bad" role="alert">{error}</p>
  if (!doc) return <p className="muted" role="status" style={{ textAlign: 'center', minHeight: 500, display: 'grid', placeItems: 'center' }}>Setting the type…</p>
  const v = views[Math.min(at, last)]!, height = Math.round(Math.min(single ? (box.w - 48) * 1.545 : 760, box.h * 0.74)), label = v[0] === 1 ? 'Front cover' : v[0] === total ? 'Back cover' : `${v.length > 1 ? 'Pages' : 'Page'} ${v.map((n) => n - 1).join(' and ')} of ${total - 2}`
  return <div className="flip"><div className={`leaves${v.length === 2 ? ' two' : ''}`} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); move(e.clientX > r.left + r.width / 2 ? 1 : -1) }} style={{ cursor: 'pointer' }}>{v.map((n) => <Leaf key={n} doc={doc} n={n} height={height} />)}</div><div className="row"><button className="btn quiet sm" disabled={!at} onClick={() => move(-1)}>Back</button><span className="muted num" style={{ minWidth: 170, textAlign: 'center' }} role="status">{label}</span><button className="btn quiet sm" disabled={at >= last} onClick={() => move(1)}>Turn the page</button></div></div>
}
