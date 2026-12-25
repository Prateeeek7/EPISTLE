'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
const ORDER = ['empty', 'imported', 'remembered', 'planned', 'written']
const STEPS = [['conversation', 'Conversation', 0], ['shape', 'Shape', 1], ['plan', 'Plan', 1], ['manuscript', 'Manuscript', 3], ['cover', 'Cover', 3], ['publish', 'Publish', 3]] as const
export function BookBar({ id, stage, title }: { id: string; stage: string; title: string }) {
  const at = usePathname().split('/')[3], level = ORDER.indexOf(stage), nav = useRef<HTMLElement>(null)
  useEffect(() => { const n = nav.current, a = n?.querySelector<HTMLElement>('[aria-current]'); if (n && a) n.scrollLeft = a.offsetLeft - n.offsetLeft - (n.clientWidth - a.offsetWidth) / 2 }, [at])
  return <header className="bar"><div className="row" style={{ flexWrap: 'nowrap', minWidth: 0, gap: 18 }}><Link href="/library" className="mark" style={{ fontSize: 23 }}>Epistle</Link><span className="t">{title}</span></div>
    <nav aria-label="Steps" ref={nav}>{STEPS.map(([p, t, need]) => level >= need ? <Link key={p} href={`/book/${id}/${p}`} aria-current={at === p ? 'page' : undefined}>{t}</Link> : <span key={p} title="Available once the earlier steps are done">{t}</span>)}</nav>
    <div className="end"><Link href={`/book/${id}/privacy`} aria-current={at === 'privacy' ? 'page' : undefined}>Privacy</Link></div></header>
}
