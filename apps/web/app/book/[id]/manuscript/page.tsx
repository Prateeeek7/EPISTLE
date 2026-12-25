import { Manuscript } from '@/components/manuscript'
import { canDraw, whyNoAi } from '@/server/can-ai'
import { requireBook } from '@/server/session'
export const metadata = { title: 'Manuscript' }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const b = await requireBook((await params).id), chapters = await b.chapters(), names = new Map((await b.people()).map((p) => [p.id, p.alias]))
  const seqs = chapters.flatMap((c) => [...(c.body.epigraphSeq === null ? [] : [c.body.epigraphSeq]), ...c.body.blocks.flatMap((x) => (x.type === 'excerpt' ? x.seqs : []))])
  const messages = (await b.messages(seqs)).map((m) => ({ seq: m.seq, at: m.at, kind: m.kind, text: m.text, omitted: m.omitted, mediaId: m.mediaId, who: (m.personId && names.get(m.personId)) || 'WhatsApp', cited: true }))
  const pics = (await b.media()).filter((m) => m.previewKey).map((m) => ({ id: m.id, caption: m.caption, at: m.at, origin: m.origin, seq: m.messageSeq }))
  return <Manuscript id={b.id} title={b.matter().title} chapters={chapters} messages={messages} pics={pics} canAi={whyNoAi(b)} aiPictures={canDraw(b)} author={(await b.people()).find((p) => p.isSelf)?.alias ?? ''} />
}
