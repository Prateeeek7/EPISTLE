import { Shape } from '@/components/shape'
import { requireBook } from '@/server/session'
export const metadata = { title: 'Shape' }
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const b = await requireBook((await params).id); return <Shape id={b.id} initial={b.settings()} people={(await b.people()).map(({ id, alias }) => ({ id, alias }))} planned={['planned', 'written'].includes(b.row.stage)} /> }
