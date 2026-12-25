'use client'
import { choosePictures, drawingLabel, DRAWINGS, formatDate, MAX_PICTURES, picturesIn, suggestDrawings, type ChapterBody, type ChapterPicture } from '@epistle/domain'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { api, useAction } from '@/lib/client'
import { DrawingGrid, Motif, type Pic } from './pictures'
import { Modal, Seg } from './ui'

const key = (p: ChapterPicture) => `${p.kind}:${p.ref}`
const shown = (b: ChapterBody) => (b.pictureMode === 'chosen' ? b.pictures : picturesIn(b.blocks))
const Thumb = ({ id, pic, size }: { id: string; pic: ChapterPicture; size: number }) => (pic.kind === 'photo' ? <img src={`/api/books/${id}/media/${pic.ref}`} alt="Photograph" loading="lazy" style={{ width: size, height: size, objectFit: 'cover' }} /> : <span style={{ width: size, height: size, display: 'grid', placeItems: 'center', background: 'var(--cream)' }}><Motif name={pic.ref} size={size - 8} /></span>)

/** What a chapter will carry, and the way in to change it. */
export function PictureStrip({ id, body, onOpen, disabled }: { id: string; body: ChapterBody; onOpen: () => void; disabled?: boolean }) {
  const list = shown(body)
  return <div className="strip">{list.map((p) => <Thumb key={key(p)} id={id} pic={p} size={52} />)}<button className="link small" disabled={disabled} onClick={onOpen}>{list.length ? 'Change pictures' : 'Choose photographs and drawings'}</button>{!list.length && <span className="small muted">{body.pictureMode === 'chosen' ? 'No pictures in this chapter.' : 'Until you choose, Epistle adds photographs sent around these messages.'}</span>}</div>
}

/** Mounted only while open, so it always starts from the chapter as it is. The choice is kept when it closes. */
export function ChapterPictures({ id, body, pics, text, onDone }: { id: string; body: ChapterBody; pics: Pic[]; text: string; onDone: (b: ChapterBody | null) => void }) {
  const start = shown(body), [mode, setMode] = useState(body.pictureMode), [sel, setSel] = useState(start), [tab, setTab] = useState<'photo' | 'drawing'>('photo'), [added, setAdded] = useState<Pic[]>([]), input = useRef<HTMLInputElement>(null), { error, pending, run } = useAction(), router = useRouter()
  const all = [...added.filter((a) => !pics.some((p) => p.id === a.id)), ...pics], on = new Set(sel.map(key)), full = sel.length >= MAX_PICTURES
  const toggle = (p: ChapterPicture) => { setMode('chosen'); setSel((s) => (s.some((x) => key(x) === key(p)) ? s.filter((x) => key(x) !== key(p)) : s.length >= MAX_PICTURES ? s : [...s, p])) }
  const finish = () => {
    if (mode === 'auto') return onDone(body.pictureMode === 'auto' ? null : { ...body, pictureMode: 'auto', pictures: [] })
    if (body.pictureMode === 'chosen' && sel.map(key).join() === start.map(key).join()) return onDone(null)
    const by = new Map(all.map((p) => [p.id, p]))
    onDone(choosePictures(body, sel, { seq: (m) => by.get(m)?.seq ?? null, caption: (m) => { const p = by.get(m); return p?.at ? formatDate(p.at) : p?.caption ?? '' } }))
  }
  const upload = (files: File[]) => run(async () => { for (const f of files.slice(0, MAX_PICTURES - sel.length)) { const m = await api<{ id: string }>(`/books/${id}/media?name=${encodeURIComponent(f.name)}`, 'POST', f); setAdded((a) => [{ id: m.id, caption: '', at: null, origin: 'upload', seq: null }, ...a]); setMode('chosen'); setSel((s) => [...s, { kind: 'photo' as const, ref: m.id }].slice(0, MAX_PICTURES)) } router.refresh() })
  const day = (p: Pic) => p.at?.slice(0, 10) ?? '', near = all.filter((p) => body.from && p.at && day(p) >= body.from.slice(0, 10) && day(p) <= (body.to ?? body.from).slice(0, 10)), rest = all.filter((p) => !near.includes(p)), ideas = suggestDrawings(text, 8)
  const photos = (title: string, list: Pic[]) => list.length > 0 && <section className="stack" style={{ gap: 10 }}><h3>{title}</h3><div className="pick">{list.map((p) => { const mine = on.has(`photo:${p.id}`); return <button type="button" key={p.id} aria-pressed={mine} disabled={full && !mine} aria-label={p.at ? `Photograph from ${formatDate(p.at)}` : p.caption || 'Photograph'} title={p.at ? formatDate(p.at) : p.caption} onClick={() => toggle({ kind: 'photo', ref: p.id })}><img src={`/api/books/${id}/media/${p.id}`} alt="" loading="lazy" /></button> })}</div></section>
  return <Modal open title={`Pictures in “${body.title}”`} onClose={finish}>
    <Seg label="Who chooses" value={mode} options={[['auto', 'Epistle adds photographs'], ['chosen', 'Only what I choose']]} onChange={setMode} />
    <p className="hint">{mode === 'auto' ? 'Epistle adds up to four photographs sent around this chapter’s messages. Pick anything below to choose for yourself.' : 'Photographs go beside the messages they were sent with, and drawings beside the words that mention them. You can move them in the manuscript. No AI is used, and your photographs are not sent anywhere.'}</p>
    {mode === 'chosen' && <div className="strip" aria-live="polite">{sel.map((p) => <button type="button" key={key(p)} className="take" title="Remove" aria-label={`Remove ${p.kind === 'photo' ? 'photograph' : drawingLabel(p.ref)}`} onClick={() => toggle(p)}><Thumb id={id} pic={p} size={60} /></button>)}<span className="small muted">{sel.length ? `${sel.length} of ${MAX_PICTURES}. Click one to remove it.` : 'Nothing chosen, so this chapter will have no pictures.'}</span></div>}
    <Seg label="Choose from" value={tab} options={[['photo', `Your photographs (${all.length})`], ['drawing', `Drawings (${DRAWINGS.length})`]]} onChange={setTab} />
    {error && <p className="error" role="alert">{error}</p>}
    {tab === 'photo' ? <>{photos('Sent during this chapter', near)}{photos(near.length ? 'From the rest of the conversation' : 'All photographs', rest)}{!all.length && <p className="muted">This book has no photographs yet.</p>}<div><input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = '' }} /><button type="button" className="btn quiet sm" disabled={pending || full} onClick={() => input.current?.click()}>{pending ? 'Adding…' : 'Add from this computer'}</button></div></>
      : <DrawingGrid ideas={ideas} chosen={(d) => on.has(`drawing:${d}`)} full={full} onPick={(d) => toggle({ kind: 'drawing', ref: d })} />}
    <div className="row done"><button type="button" className="btn" disabled={pending} onClick={finish}>Done</button></div>
  </Modal>
}
