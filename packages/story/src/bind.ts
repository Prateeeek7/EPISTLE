import type { PressInput, PressMessage, PressPhoto } from '@epistle/press'
import { readObject, type Book } from '@epistle/server'

/** Gather a finished manuscript into the plain form the press understands. */
export async function pressInput(book: Book, only?: 'cover'): Promise<PressInput> {
  const chapters = only ? [] : await book.chapters(), cover = book.cover(), people = await book.people(), report = book.report()
  const ids = new Set([cover.mediaId, ...chapters.flatMap((c) => [c.body.openingMediaId, ...c.body.blocks.flatMap((b) => (b.type === 'photo' ? b.mediaIds : b.type === 'illustration' ? [b.mediaId] : []))])].filter((x): x is string => !!x))
  const photos = new Map<string, PressPhoto>()
  if (ids.size) for (const m of await book.media()) if (ids.has(m.id) && m.objectKey) photos.set(m.id, { bytes: await readObject(book.vault, m.objectKey), ext: 'jpg' })
  const seqs = chapters.flatMap((c) => [...(c.body.epigraphSeq === null ? [] : [c.body.epigraphSeq]), ...c.body.blocks.flatMap((b) => (b.type === 'excerpt' ? b.seqs : []))])
  const order = new Map(people.map((p, i) => [p.id, { ...p, i }]))
  const messages = new Map((await book.messages(seqs)).map((m): [number, PressMessage] => { const p = m.personId ? order.get(m.personId) : undefined; return [m.seq, { seq: m.seq, at: m.at, kind: m.kind, text: m.text, who: p?.alias ?? 'WhatsApp', side: (p?.i ?? 0) % 2, omitted: m.omitted }] }))
  const count = (c: string) => report?.issues.find((i) => i.code === c)?.count ?? 0
  return { settings: book.settings(), matter: book.matter(), cover, total: report?.total ?? 0, chapters, messages, photo: (id) => photos.get(id), missing: { omitted: count('omitted_media'), deleted: count('deleted_messages') }, span: { from: report?.from ?? '', to: report?.to ?? '' } }
}
