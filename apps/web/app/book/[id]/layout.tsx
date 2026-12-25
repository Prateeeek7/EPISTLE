import { BookBar } from '@/components/bar'
import { requireBook } from '@/server/session'
export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params, book = await requireBook(id), people = await book.people()
  return <><BookBar id={id} stage={book.row.stage} title={book.matter().title || people.slice(0, 2).map((p) => p.alias).join(' & ') || 'New book'} />{children}</>
}
