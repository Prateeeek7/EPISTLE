import Link from 'next/link'
import { currentUser } from '@/server/session'
const DESIGNS = [['classic', 'Classic romance'], ['minimal', 'Contemporary memoir'], ['scrapbook', 'Scrapbook journal'], ['cinematic', 'Cinematic'], ['hardcover', 'Library hardcover']]
const STEPS = [
  ['Bring the conversation', 'Export any chat from WhatsApp and drop the file in. Epistle reads the messages, matches each photograph to the moment it was sent, and tells you plainly what WhatsApp left out.'],
  ['Go through what it found', 'First messages, turning points, running jokes, the phrases only you two use. Keep what matters, strike out what is private, and add what never made it into the chat.'],
  ['Decide what kind of story it is', 'A romance, a friendship, a family. First person or third, restrained or full-hearted, a tidy ending or none. Each choice changes how the chapters are built.'],
  ['Edit every line', 'Rewrite one line or a whole chapter. Click any line to see the messages it rests on. Earlier versions are always there to go back to.'],
  ['Hold the book', 'Design the cover, turn the pages, then take away a finished PDF, an e-book, or files ready for a printer.'],
]
export default async function Page() {
  const user = await currentUser(), go = user ? '/library' : '/enter'
  return <><header className="top wrap"><Link href="/" className="mark">Epistle</Link><nav><a href="#privacy">Privacy</a><Link href={go}>{user ? 'Your books' : 'Sign in'}</Link></nav></header>
    <main>
      <section className="wrap hero"><div className="stack" style={{ gap: 26 }}><h1>You already wrote the book.</h1><p className="lede">It is in your WhatsApp, between the grocery lists and the good mornings. Epistle finds the story in a real conversation, and sets it as a book worth keeping on a shelf.</p><div><Link className="btn" href={user ? '/new' : '/enter'}>Begin a book</Link></div></div>
        <figure><div className="spread"><img src="/sample/story-1.webp" alt="First chapter of a sample storybook, titled The Ugly Green One" width={776} height={1200} /><img src="/sample/story-2.webp" alt="Second chapter, Near the Canteen, told as two scenes with dialogue" width={776} height={1200} /></div><figcaption className="muted small" style={{ marginTop: 16 }}>Pages from a sample book, made from an invented conversation.</figcaption></figure></section>
      <section className="band sec"><div className="wrap"><h2>Told from what was said</h2><p className="lede" style={{ marginTop: 14 }}>Your messages become what you say to each other, in scenes a stranger could follow. AI writes the telling, and every line anyone speaks has to point to the message it came from.</p>
        <div className="compare"><div className="raw">{'[08/07/2023, 11:55 PM] Meera: '}<mark>Papa ka operation hai Monday ko. Dar lag raha hai</mark>{'\n[08/07/2023, 11:56 PM] Kabir: Main aa jaunga hospital. Seriously. '}<mark>Kaunsa hospital?</mark>{'\n[08/07/2023, 11:58 PM] Meera: '}<mark>You don’t have to</mark>{'\n[08/07/2023, 11:58 PM] Kabir: '}<mark>I know. Kaunsa hospital</mark></div>
          <p className="told">“Papa has his operation on Monday,” said Meera. <u>“I’m scared.”</u><br />He didn’t need a whole minute.<br />“I’ll come to the hospital,” said Kabir. “Seriously. <u>Which hospital?</u>”<br /><u>“You don’t have to.”</u><br /><u>“I know,”</u> said Kabir. “Which hospital?”</p></div></div></section>
      <section className="wrap sec"><h2>From chat to shelf</h2><ol className="steps">{STEPS.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}</ol></section>
      <section className="band sec"><div className="wrap"><h2>Five ways to dress it</h2><div className="covers">{DESIGNS.map(([d, t]) => <figure key={d}><img src={`/sample/cover-${d}.svg`} alt={`${t} cover design`} width={396} height={612} /><figcaption>{t}</figcaption></figure>)}</div></div></section>
      <section id="privacy" className="dark sec"><div className="wrap" style={{ display: 'grid', gap: 20 }}><h2>It is still a private conversation</h2><p className="lede">Messages, photographs and manuscripts are encrypted, each book under its own key. Delete a book and the key goes with it. The AI service you choose sees message text only after you agree, never your photographs, and a record on each book shows what was sent and when.</p><p className="lede">If something was deleted or missing before you exported it, Epistle says so. It does not guess.</p><div style={{ marginTop: 12 }}><Link className="btn" href={user ? '/new' : '/enter'}>Begin a book</Link></div></div></section>
    </main></>
}
