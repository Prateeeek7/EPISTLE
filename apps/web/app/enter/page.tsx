import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Enter } from '@/components/account'
import { currentUser } from '@/server/session'
export const metadata = { title: 'Sign in' }
export default async function Page() {
  if (await currentUser()) redirect('/library')
  return <><header className="top"><Link href="/" className="mark">Epistle</Link></header><main className="wrap" style={{ maxWidth: 480, paddingTop: '6vh', paddingBottom: 60 }}><Enter /></main></>
}
