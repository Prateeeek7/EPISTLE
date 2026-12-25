import { aiStatus } from '@epistle/ai'
import { env } from '@epistle/server'
import { Conversation } from '@/components/conversation'
import { estimate } from '@/server/estimate'
import { requireBook } from '@/server/session'
export const metadata = { title: 'Conversation' }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const book = await requireBook((await params).id); env()
  const ai = aiStatus(), insights = book.insights(), settings = book.settings()
  const [people, memories, media, est] = await Promise.all([book.people(), book.memories(), book.media(), estimate(insights, settings)])
  return <Conversation id={book.id} stage={book.row.stage} ready={ai.ready} label={ai.label} consent={ai.local || (book.row.consentAi && book.row.consentProvider === ai.provider)} people={people} insights={insights} memories={memories} depth={settings.depth} forgotten={!!book.row.conversationDeletedAt} estimate={est} photos={media.filter((m) => m.origin === 'import' && m.previewKey).map((m) => m.id)} report={book.report()} />
}
