'use client'
import { DRAWINGS, drawingLabel, type Drawing } from '@epistle/domain'
import { motifSvg } from '@epistle/press/motifs'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { api, useAction } from '@/lib/client'
import { Modal } from './ui'
export interface Pic { id: string; caption: string; at: string | null; origin: string; seq?: number | null }
export const Motif = ({ name, ink = '#6d1f2e', size = 150 }: { name: string; ink?: string; size?: number }) => <img alt={`Drawing: ${drawingLabel(name)}`} width={size} height={size * 0.85} loading="lazy" style={{ margin: '0 auto' }} src={`data:image/svg+xml,${encodeURIComponent(motifSvg(name, ink, '#fffdf8'))}`} />
export function PicturePicker({ id, open, pics, multiple, chosen, onClose, onChoose }: { id: string; open: boolean; pics: Pic[]; multiple?: boolean; chosen: string[]; onClose: () => void; onChoose: (ids: string[]) => void }) {
  const input = useRef<HTMLInputElement>(null), { error, pending, run } = useAction(), router = useRouter()
  const upload = (f: File[]) => run(async () => { const ids: string[] = []; for (const x of f) ids.push((await api<{ id: string }>(`/books/${id}/media?name=${encodeURIComponent(x.name)}`, 'POST', x)).id); router.refresh(); onChoose(multiple ? [...chosen, ...ids].slice(0, 6) : ids.slice(0, 1)) })
  return <Modal open={open} title={multiple ? 'Choose pictures' : 'Choose a picture'} onClose={onClose}>{multiple && <p className="hint">Up to six. Two or more are laid out as a collage.</p>}{error && <p className="error">{error}</p>}<div className="pick">{pics.map((p) => { const on = chosen.includes(p.id); return <button key={p.id} aria-pressed={on} aria-label={p.caption || (p.at ? `Picture from ${p.at.slice(0, 10)}` : 'Picture')} title={p.at?.slice(0, 10)} onClick={() => onChoose(multiple ? (on ? chosen.filter((x) => x !== p.id) : [...chosen, p.id].slice(0, 6)) : [p.id])}><img src={`/api/books/${id}/media/${p.id}`} alt="" loading="lazy" /></button> })}</div>{!pics.length && <p className="muted">This book has no pictures yet.</p>}<div className="row"><input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple={multiple} hidden onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = '' }} /><button className="btn quiet" disabled={pending} onClick={() => input.current?.click()}>{pending ? 'Adding…' : 'Add from this computer'}</button>{multiple && <button className="btn" onClick={onClose}>Done</button>}</div></Modal>
}
/** The drawing library, grouped, with a search box. */
export function DrawingGrid({ ideas = [], chosen, full, onPick }: { ideas?: string[]; chosen: (id: string) => boolean; full?: boolean; onPick: (id: string) => void }) {
  const [q, setQ] = useState(''), t = q.trim().toLowerCase(), hit = t ? DRAWINGS.filter((d) => d.label.toLowerCase().includes(t) || d.words.some((w) => w.startsWith(t))) : null
  const grid = (list: Drawing[]) => <div className="pick named">{list.map((d) => <button type="button" key={d.id} aria-pressed={chosen(d.id)} disabled={full && !chosen(d.id)} onClick={() => onPick(d.id)}><Motif name={d.id} size={84} /><span>{d.label}</span></button>)}</div>
  const groups = [...new Set(DRAWINGS.map((d) => d.group))]
  return <div className="stack" style={{ gap: 22 }}><input type="search" value={q} placeholder="Search drawings: chai, baarish, train" aria-label="Search drawings" onChange={(e) => setQ(e.target.value)} />
    {hit ? hit.length ? grid(hit) : <p className="muted">No drawing matches “{q}”.</p> : <>{ideas.length > 0 && <section className="stack" style={{ gap: 10 }}><h3>Suggested for this chapter</h3>{grid(ideas.flatMap((x) => DRAWINGS.find((d) => d.id === x) ?? []))}</section>}{groups.map((g) => <section key={g} className="stack" style={{ gap: 10 }}><h3>{g}</h3>{grid(DRAWINGS.filter((d) => d.group === g))}</section>)}</>}</div>
}
export const MotifPicker = ({ value, onChange }: { value: string; onChange: (m: string) => void }) => <DrawingGrid chosen={(d) => d === value} onPick={onChange} />
