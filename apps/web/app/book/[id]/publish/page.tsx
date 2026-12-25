import { PALETTES } from '@epistle/domain'
import { TRIM } from '@epistle/press'
import { db, schema } from '@epistle/server'
import { desc, eq } from 'drizzle-orm'
import { Publish } from '@/components/publish'
import { requireBook } from '@/server/session'
export const metadata = { title: 'Publish' }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const b = await requireBook((await params).id), m = b.matter(), pal = PALETTES[b.cover().palette], ex = await db().select().from(schema.bookExports).where(eq(schema.bookExports.projectId, b.id)).orderBy(desc(schema.bookExports.createdAt)), [w, h] = TRIM[b.settings().trim]
  return <Publish id={b.id} title={m.title} author={m.author} stamp={b.row.updatedAt.getTime()} ground={pal.ground} ink={pal.ink} written={(await b.chapters()).every((c) => c.status === 'written')} trim={[w, h]} exports={ex.map((e) => ({ id: e.id, kind: e.kind, bytes: e.bytes, pages: e.pages, createdAt: e.createdAt.toISOString() }))} />
}
