'use client'
import { COVER_FACES, PALETTES, type CoverSpec, type Matter } from '@epistle/domain'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { active, api, useAction, useWork } from '@/lib/client'
import { MotifPicker, PicturePicker, type Pic } from './pictures'
import { Grow, Seg } from './ui'
export function CoverStudio({ id, initial, matter, pics, aiPictures, mood }: { id: string; initial: CoverSpec; matter: Matter; pics: Pic[]; aiPictures: boolean; mood: string }) {
  const [c, setC] = useState(initial), [t, setT] = useState({ title: matter.title, subtitle: matter.subtitle, author: matter.author }), [url, setUrl] = useState(''), [saved, setSaved] = useState(true), [pick, setPick] = useState(false), { error, run, setError } = useAction(), router = useRouter(), first = useRef(true), seq = useRef(0)
  const work = useWork(id, (j) => (j.status === 'failed' ? setError(j.error ?? '') : location.reload())), up = (d: Partial<CoverSpec>) => setC((x) => ({ ...x, ...d }))
  useEffect(() => {
    const n = ++seq.current, h = setTimeout(() => void run(async () => {
      const blob = await api<Blob>(`/books/${id}/cover.svg`, 'POST', { cover: c, ...t })
      if (n !== seq.current) return
      setUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(blob) })
      if (first.current) { first.current = false; return }
      await api(`/books/${id}`, 'PATCH', { cover: c, matter: t }); if (n === seq.current) { setSaved(true); router.refresh() }
    }), first.current ? 0 : 350)
    if (!first.current) setSaved(false)
    return () => clearTimeout(h)
  }, [c, t, id, run, router])
  return <main className="studio"><div className="stage"><div>{url ? <img src={url} alt={`Cover preview: ${t.title}`} style={{ width: 'min(100%, 50vh, 490px)', height: 'auto', boxShadow: '0 1px 2px #3a2a1a55, 0 30px 50px -24px #3a2a1acc' }} /> : <p className="muted">Drawing the cover…</p>}</div></div>
    <aside className="panel"><div className="row between"><h2>The cover</h2><span className="muted small" role="status">{active(work.job) && work.job!.kind === 'illustrate' ? 'Drawing…' : saved ? 'Saved' : 'Saving…'}</span></div>{error && <p className="error" role="alert">{error}</p>}
      <Seg label="Layout" value={c.layout} options={[['frame', 'Gilt frame'], ['plate', 'Centre plate'], ['photograph', 'Photograph'], ['typographic', 'Large type'], ['label', 'Cloth and label']]} onChange={(v) => { up({ layout: v }); if (v === 'photograph' && !c.mediaId) setPick(true) }} />
      <div className="stack" style={{ gap: 10 }}><span className="label">Colour: <span className="muted" style={{ fontWeight: 400 }}>{PALETTES[c.palette].label}</span></span><div className="swatches">{(Object.keys(PALETTES) as (keyof typeof PALETTES)[]).map((k) => <button key={k} aria-label={PALETTES[k].label} title={PALETTES[k].label} aria-pressed={k === c.palette} style={{ background: `linear-gradient(135deg, ${PALETTES[k].ground} 64%, ${PALETTES[k].accent} 65%)` }} onClick={() => up({ palette: k })} />)}</div></div>
      <div className="stack" style={{ gap: 8 }}><span className="label">Title lettering</span><div className="seg">{(Object.keys(COVER_FACES) as (keyof typeof COVER_FACES)[]).map((k) => <button key={k} aria-pressed={k === c.face} style={{ font: `400 ${k === 'script' ? 22 : 18}px "${COVER_FACES[k]}"` }} onClick={() => up({ face: k })}>{{ garamond: 'Garamond', oldstandard: 'Old Standard', script: 'Pinyon' }[k]}</button>)}</div></div>
      <label className="scale"><span className="label">Title size</span><input type="range" min={0.6} max={1.6} step={0.05} value={c.titleScale} onChange={(e) => up({ titleScale: Number(e.target.value) })} /></label>
      <label className="field"><span>Title</span><Grow value={t.title} maxLength={160} onChange={(e) => setT({ ...t, title: e.target.value })} /></label><label className="field"><span>Subtitle</span><Grow value={t.subtitle} maxLength={240} onChange={(e) => setT({ ...t, subtitle: e.target.value })} /></label><label className="field"><span>Author line</span><input type="text" value={t.author} maxLength={160} onChange={(e) => setT({ ...t, author: e.target.value })} /></label>
      {(c.layout === 'photograph' || c.layout === 'plate') && <div className="stack" style={{ gap: 4, justifyItems: 'start' }}><span className="label">Picture</span><button className="link" onClick={() => setPick(true)}>{c.mediaId ? 'Change the picture' : 'Choose a picture'}</button>{c.mediaId && <button className="link" onClick={() => up({ mediaId: null })}>Use a drawing instead</button>}</div>}
      {aiPictures && <button className="link" style={{ justifySelf: 'start' }} disabled={work.busy} onClick={() => void run(() => work.start('illustrate', { where: 'cover', motif: c.motif, mood }))}>Illustrate the cover with AI</button>}
      {!(c.mediaId && c.layout !== 'frame' && c.layout !== 'typographic' && c.layout !== 'label') && <div className="stack"><span className="label">Drawing</span><MotifPicker value={c.motif} onChange={(m) => up({ motif: m })} /></div>}
      <label className="field"><span>Back cover text</span><Grow value={c.blurb} maxLength={1500} onChange={(e) => up({ blurb: e.target.value })} /></label>
    </aside><PicturePicker id={id} open={pick} pics={pics} chosen={c.mediaId ? [c.mediaId] : []} onClose={() => setPick(false)} onChoose={(ids) => { up({ mediaId: ids[0] ?? null, ...(c.layout === 'photograph' || c.layout === 'plate' ? {} : { layout: 'plate' as const }) }); setPick(false) }} /></main>
}
