import { Plan } from '@/components/plan'
import { whyNoAi } from '@/server/can-ai'
import { estimate } from '@/server/estimate'
import { requireBook } from '@/server/session'
export const metadata = { title: 'Plan' }
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const b = await requireBook((await params).id), chapters = await b.chapters(), e = await estimate(b.insights(), b.settings(), chapters.filter((c) => c.status !== 'written').length); const pics = (await b.media()).filter((m) => m.previewKey && m.kind === 'image').map((m) => ({ id: m.id, caption: m.caption, at: m.at, origin: m.origin, seq: m.messageSeq })); return <Plan id={b.id} pics={pics} stage={b.row.stage} matter={b.matter()} chapters={chapters} memories={await b.memories()} canAi={whyNoAi(b)} estimate={e?.write ?? null} /> }
