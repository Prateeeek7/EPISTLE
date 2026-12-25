import { canDraw } from '@/server/can-ai'
import { CoverStudio } from '@/components/cover'
import { requireBook } from '@/server/session'
export const metadata = { title: 'Cover' }
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const b = await requireBook((await params).id), m = b.matter(); return <CoverStudio id={b.id} initial={{ ...b.cover(), blurb: b.cover().blurb || m.description.slice(0, 1500) }} matter={m} pics={(await b.media()).filter((x) => x.previewKey).map((x) => ({ id: x.id, caption: x.caption, at: x.at, origin: x.origin }))} aiPictures={canDraw(b)} mood={(await b.chapters())[0]?.body.mood ?? ''} /> }
