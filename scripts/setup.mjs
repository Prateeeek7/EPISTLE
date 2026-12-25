// Creates .env with generated secrets. Never overwrites an existing value:
// losing MASTER_KEY makes every stored conversation unreadable.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const hex = (n) => randomBytes(n).toString('hex')
const fill = {
  MASTER_KEY: () => randomBytes(32).toString('base64'),
  POSTGRES_PASSWORD: () => hex(16), REDIS_PASSWORD: () => hex(16),
  S3_ACCESS_KEY: () => hex(10), S3_SECRET_KEY: () => hex(20),
}
const src = readFileSync(existsSync('.env') ? '.env' : '.env.example', 'utf8')
const out = src.replace(/^([A-Z_0-9]+)=$/gm, (line, k) => (fill[k] ? `${k}=${fill[k]()}` : line))
writeFileSync('.env', out, { mode: 0o600 })
console.log('.env is ready. Add your OPENROUTER_API_KEY to it, then run: pnpm services && pnpm migrate && pnpm dev')
