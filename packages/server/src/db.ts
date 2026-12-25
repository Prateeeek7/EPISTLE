import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { env } from './env'
import * as schema from './schema'

const g = globalThis as unknown as { __epistleDb?: PostgresJsDatabase<typeof schema>; __epistleSql?: postgres.Sql }
export function db() {
  if (!g.__epistleDb) { g.__epistleSql = postgres(env().DATABASE_URL, { max: 10, onnotice: () => {} }); g.__epistleDb = drizzle(g.__epistleSql, { schema }) }
  return g.__epistleDb
}
export const closeDb = async () => { await g.__epistleSql?.end(); g.__epistleDb = undefined }
