import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'

function root() {
  let dir = process.cwd()
  while (!existsSync(join(dir, 'pnpm-workspace.yaml'))) {
    const up = dirname(dir)
    if (up === dir) return process.cwd()
    dir = up
  }
  return dir
}
export const ROOT = root()

const Env = z.object({
  APP_URL: z.url().default('http://localhost:3100'),
  MASTER_KEY: z.string().refine((s) => Buffer.from(s, 'base64').length === 32, 'MASTER_KEY must be 32 bytes, base64. Run `pnpm setup`.'),
  DATABASE_URL: z.string(), REDIS_URL: z.string(),
  S3_ENDPOINT: z.string(), S3_BUCKET: z.string().default('epistle'), S3_REGION: z.string().default('us-east-1'),
  S3_ACCESS_KEY: z.string().min(1), S3_SECRET_KEY: z.string().min(1),
  MAX_UPLOAD_MB: z.coerce.number().default(4096),
})
let cached: z.infer<typeof Env> | undefined
export function env() {
  if (cached) return cached
  const file = join(ROOT, '.env')
  if (existsSync(file)) process.loadEnvFile(file)
  const e: Record<string, string | undefined> = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ''))
  e.DATABASE_URL ??= `postgres://epistle:${e.POSTGRES_PASSWORD}@127.0.0.1:5544/epistle`
  e.REDIS_URL ??= `redis://:${e.REDIS_PASSWORD}@127.0.0.1:6390`
  const r = Env.safeParse(e)
  if (!r.success) throw new Error('Configuration problem: ' + r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '))
  return (cached = r.data)
}
