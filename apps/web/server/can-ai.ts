import 'server-only'
import { aiStatus } from '@epistle/ai'
import { env, type Book } from '@epistle/server'
/** Why the AI cannot work on this book right now, in words for its owner. Empty when it can. */
export function whyNoAi(b: Book): string {
  env(); const a = aiStatus()
  if (b.row.conversationDeletedAt) return 'The conversation has been deleted, so the AI can no longer write from it.'
  if (!a.local && (!b.row.consentAi || b.row.consentProvider !== a.provider)) return `You have not allowed messages to be sent to ${a.label}. You can change that on the privacy page.`
  return a.ready ? '' : `${a.label} has no API key yet. Add it to the .env file, then restart Epistle.`
}
/** Offer AI pictures only when they were allowed and there is a service able to draw them. */
export const canDraw = (b: Book) => { env(); return b.row.consentImages && aiStatus().images.ready }
