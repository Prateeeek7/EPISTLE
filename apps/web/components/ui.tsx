'use client'
import { useEffect, useRef, type ReactNode, type TextareaHTMLAttributes } from 'react'
import type { JobState } from '@/lib/client'

export function Grow({ value, className = '', ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const e = ref.current; if (!e) return; const fit = () => { e.style.height = 'auto'; e.style.height = `${e.scrollHeight}px` }; fit(); const o = new ResizeObserver(() => { if (e.scrollHeight > e.clientHeight + 2) fit() }); o.observe(e); void document.fonts.ready.then(fit); return () => o.disconnect() }, [value])
  return <textarea ref={ref} rows={1} value={value} className={className} {...p} />
}
export function Choice<T extends string>({ name, label, value, options, onChange, two }: { name: string; label: string; value: T; options: { value: T; title: string; note?: string }[]; onChange: (v: T) => void; two?: boolean }) {
  return <div role="radiogroup" aria-label={label} className={`choice${two ? ' two' : ''}`}>{options.map((o) => <label key={o.value}><input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} /><span><b>{o.title}</b>{o.note && <small>{o.note}</small>}</span></label>)}</div>
}
export function Scale({ label, value, words, onChange }: { label: string; value: number; words: string[]; onChange: (n: number) => void }) {
  return <label className="scale"><span className="row between"><span className="label">{label}</span><span className="muted">{words[value - 1]}</span></span><input type="range" min={1} max={5} value={value} aria-valuetext={words[value - 1]} onChange={(e) => onChange(Number(e.target.value))} /></label>
}
export function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="stack" style={{ gap: 8 }}><span className="label">{label}</span><div className="seg" role="group" aria-label={label}>{options.map(([v, t]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div></div>
}
export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close() }, [open])
  return <dialog ref={ref} aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>{open && <div className="in"><div className="row between"><h2>{title}</h2><button className="link" onClick={onClose}>Close</button></div>{children}</div>}</dialog>
}
export function Working({ job, onStop, children }: { job: JobState; onStop: () => void; children?: ReactNode }) {
  return <section className="working" aria-live="polite"><h1>{job.step || 'Getting ready'}</h1><div className="meter" role="progressbar" aria-valuenow={Math.round(job.progress * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.max(2, job.progress * 100)}%` }} /></div><p className="muted">You can leave this page. Epistle keeps working and saves each part as it finishes.</p>{children}<div><button className="link" onClick={onStop}>Stop</button></div></section>
}
export const Failed = ({ job, onRetry }: { job: JobState; onRetry?: () => void }) => <div className="notice bad" role="alert"><p>{job.error}</p>{onRetry && <button className="link" onClick={onRetry}>Try again</button>}</div>
