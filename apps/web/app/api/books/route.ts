import { currentProvider } from '@epistle/ai'
import { Book } from '@epistle/server'
import { z } from 'zod'
import { body, guard, HttpError, json, sameOrigin } from '@/server/http'
import { currentUser } from '@/server/session'

const Input = z.object({ right: z.literal(true, 'Confirm that you may use this conversation.'), ai: z.boolean(), images: z.boolean(), retentionDays: z.number().int().min(1).max(3650).nullable() })
export const POST = (req: Request) => guard(async () => {
  sameOrigin(req)
  const user = await currentUser()
  if (!user) throw new HttpError(401, 'Sign in to continue.')
  const i = await body(req, Input)
  const book = await Book.create(user.id, { consentAi: i.ai, consentImages: i.images, provider: currentProvider().id, retentionDays: i.retentionDays })
  return json({ id: book.id }, 201)
})
