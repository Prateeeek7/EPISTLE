import { Book, db, schema } from '@epistle/server'
import { desc, eq } from 'drizzle-orm'
import Link from 'next/link'
import { SignOut } from '@/components/account'
import { requireUser } from '@/server/session'
export const metadata = { title: 'Your books' }
const WHERE: Record<string, [string, string]> = { empty: ['conversation', 'Waiting for a conversation'], imported: ['conversation', 'Conversation imported'], remembered: ['shape', 'Memories gathered'], planned: ['plan', 'Story planned'], written: ['manuscript', 'Manuscript ready'] }
export default async function Page() {
  const user = await requireUser(), rows = await db().select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.userId, user.id)).orderBy(desc(schema.projects.updatedAt))
  const books = (await Promise.all(rows.map((r) => Book.load(r.id, user.id)))).filter((b) => !!b)
  const people = await Promise.all(books.map((b) => b.people()))
  return <><header className="top"><Link href="/" className="mark">Epistle</Link><nav><span className="muted">{user.name}</span><SignOut /></nav></header>
    <main className="wrap" style={{ paddingBottom: 96 }}><div className="pagehead"><h1>{books.length ? 'Your books' : 'Your shelf is empty'}</h1>{!books.length && <p className="lede">Every book here starts with one conversation. Bring yours, and decide later what kind of story it is.</p>}</div>
      <ul className="shelf">{books.map((b, i) => { const [step, label] = WHERE[b.row.stage]!, m = b.matter(), names = people[i]!.slice(0, 2).map((p) => p.alias).join(' & '); return <li key={b.id}><Link href={`/book/${b.id}/${step}`}><div className="cov">{m.title ? <img src={`/api/books/${b.id}/cover.svg?v=${b.row.updatedAt.getTime()}`} alt={`Cover of ${m.title}`} /> : <div className="blank" style={{ height: '100%' }}>{names || 'Untitled'}</div>}</div><p style={{ marginTop: 14, fontWeight: 500 }}>{m.title || names || 'New book'}</p><p className="muted small">{label}</p></Link></li> })}
        <li><Link href="/new"><div className="cov blank">Begin a new book</div></Link></li></ul></main></>
}
