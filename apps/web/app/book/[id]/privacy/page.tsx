import { aiStatus } from '@epistle/ai'
import { db, env, schema } from '@epistle/server'
import { count, desc, eq, sum } from 'drizzle-orm'
import { PrivacyControls } from '@/components/privacy'
import { requireBook } from '@/server/session'
export const metadata = { title: 'Privacy' }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const b = await requireBook((await params).id); env(); const a = aiStatus(), t = schema.aiCalls
  const calls = await db().select().from(t).where(eq(t.projectId, b.id)).orderBy(desc(t.createdAt)).limit(100), [all] = await db().select({ n: count(), cost: sum(t.costUsd) }).from(t).where(eq(t.projectId, b.id)), n = (x: number) => x.toLocaleString('en-GB')
  return <main className="wrap" style={{ paddingBottom: 96 }}><div className="pagehead"><h1>Who has seen this</h1><p className="lede">Everything you bring here is encrypted under a key that belongs to this book alone. This page shows what has left Epistle. You can stop anything more from being sent, or delete it all here.</p></div>
    <PrivacyControls id={b.id} ai={b.row.consentAi && b.row.consentProvider === a.provider} images={b.row.consentImages} retention={b.row.retentionDays} forgotten={!!b.row.conversationDeletedAt} provider={a.label} imageProvider={a.images.label} local={a.local} />
    <div className="sect"><h2>What has been sent</h2><div className="stack">{calls.length ? <><p>{n(all!.n)} {all!.n === 1 ? 'request' : 'requests'}{all!.cost ? `, costing $${Number(all!.cost).toFixed(2)} in total` : ''}. The most recent are listed first.</p><div className="scroll"><table className="ledger num"><thead><tr><th>When</th><th>For</th><th>Sent to</th><th>Messages</th><th>Words, roughly</th></tr></thead><tbody>{calls.map((c) => <tr key={c.id}><td>{new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(c.createdAt)}</td><td>{c.purpose[0]!.toUpperCase() + c.purpose.slice(1)}</td><td>{c.model}</td><td>{n(c.messagesSent)}</td><td>{n(Math.round(c.inputTokens * 0.7))}</td></tr>)}</tbody></table></div></> : <p>Nothing has been sent.</p>}</div></div></main>
}
