// Prints the chapters of the most recent fictional try-model book. Test accounts only.
import { Book, closeDb, db, schema } from '@epistle/server'
import { desc, eq, like } from 'drizzle-orm'
const [r] = await db().select({ id: schema.projects.id }).from(schema.projects).innerJoin(schema.users, eq(schema.users.id, schema.projects.userId)).where(like(schema.users.email, 'try-%@example.test')).orderBy(desc(schema.projects.createdAt)).limit(1)
if (r) { const b = (await Book.load(r.id))!, all = new Map((await b.messages()).map((m) => [m.seq, m.text])); console.log(b.id); for (const c of await b.chapters()) { console.log(`\n### ${c.body.title} [${c.status}]`); for (const x of c.body.blocks) console.log(x.type === 'prose' ? `[${x.check.status}] ${x.text}${x.check.note ? `\n    !! ${x.check.note}` : ''}` : x.type === 'excerpt' ? x.seqs.map((s) => `    > ${all.get(s)} ${x.glosses[s] ? `(${x.glosses[s]})` : ''}`).join('\n') : x.type) } }
await closeDb()
