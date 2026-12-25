import { Book } from '@epistle/server'
import { guard, HttpError, sameOrigin } from '@/server/http'
import { match } from '@/server/routes'
import { currentUser } from '@/server/session'

export const dynamic = 'force-dynamic'
export const maxDuration = 800
const handle = (req: Request, { params }: { params: Promise<{ id: string; path?: string[] }> }) => guard(async () => {
  sameOrigin(req)
  const user = await currentUser()
  if (!user) throw new HttpError(401, 'Your session has ended. Sign in again.')
  const { id, path = [] } = await params, book = await Book.load(id, user.id)
  if (!book) throw new HttpError(404, 'That book no longer exists.')
  const [run, args] = match(req.method, path)
  return run(book, req, args)
})
export { handle as DELETE, handle as GET, handle as PATCH, handle as POST, handle as PUT }
