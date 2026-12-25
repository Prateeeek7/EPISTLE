import { aiStatus } from '@epistle/ai'
import { env } from '@epistle/server'
import Link from 'next/link'
import { Begin } from '@/components/begin'
import { requireUser } from '@/server/session'
export const metadata = { title: 'Begin a book' }
export default async function Page() {
  await requireUser(); env(); const s = aiStatus()
  return <><header className="top"><Link href="/library" className="mark">Epistle</Link><nav><Link href="/library">Your books</Link></nav></header><main className="wrap" style={{ paddingBottom: 96 }}><div className="pagehead"><h1>Before you begin</h1><p className="lede">Your conversation is encrypted with a key of its own as soon as it arrives. These choices decide who else may see it, and you can change them at any time.</p></div><Begin ai={{ label: s.label, local: s.local, images: s.images.label }} /></main></>
}
