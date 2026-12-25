import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { fileURLToPath } from 'node:url'
import { closeDb, db } from './db'
import { ensureBucket } from './storage'
await migrate(db(), { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) })
await ensureBucket()
await closeDb()
console.log('Database and storage are ready.')
