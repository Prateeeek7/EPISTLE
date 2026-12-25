import type { Book } from '@epistle/server'
import type { Ctx } from './context'

const LOOK: Record<string, string> = {
  classic: 'nineteenth-century steel engraving, fine cross-hatched line work, sepia ink on cream paper', minimal: 'restrained pencil and pale wash drawing with a great deal of empty paper', scrapbook: 'loose ink and watercolour sketch from a travel journal',
  cinematic: 'moody, softly lit painted landscape in deep burgundy, charcoal and amber', hardcover: 'two-colour woodcut in oxblood and charcoal on ivory paper',
}
/** Describes objects and atmosphere only. No names, messages or photographs are included, and no people are drawn. */
export function picturePrompt(motif: string, mood: string, design: string, ask = '') {
  return `Book illustration, ${LOOK[design] ?? LOOK.classic}. Subject: a still, atmospheric scene built around this object or place: ${motif}. Mood: ${mood.replace(/[^\p{L}\p{N} ,'-]/gu, '').slice(0, 120)}. ${ask.slice(0, 300)} No people, no faces, no text, no lettering, no border, no signature. Portrait format, quiet composition with space around the subject.`
}
export async function drawFor(book: Book, ctx: Ctx, r: { motif: string; mood: string; ask?: string }) {
  if (!book.row.consentImages) throw new Error('AI pictures are switched off for this book. You can allow them on its privacy page.')
  return ctx.ai.image(picturePrompt(r.motif, r.mood, book.settings().design, r.ask))
}
