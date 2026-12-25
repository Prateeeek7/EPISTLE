import { boolean, customType, doublePrecision, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'

/** Ciphertext. Everything a person wrote, or that was written about them, lives in one of these. */
const sealed = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' })
const now = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow()
const project = () => uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' })

export const users = pgTable('users', { id: uuid('id').primaryKey().defaultRandom(), email: text('email').notNull().unique(), name: text('name').notNull(), passwordHash: text('password_hash').notNull(), createdAt: now('created_at') })
export const sessions = pgTable('sessions', { tokenHash: text('token_hash').primaryKey(), userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }), expiresAt: timestamp('expires_at', { withTimezone: true }).notNull() })

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey(), userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  wrappedKey: text('wrapped_key').notNull(), stage: text('stage').notNull().default('empty'),
  settings: sealed('settings').notNull(), matter: sealed('matter'), cover: sealed('cover'), insights: sealed('insights'), report: sealed('report'),
  uploadKey: text('upload_key'), uploadName: sealed('upload_name'), dateOrder: text('date_order'),
  messageCount: integer('message_count').notNull().default(0),
  consentAt: timestamp('consent_at', { withTimezone: true }).notNull(), consentAi: boolean('consent_ai').notNull().default(false), consentImages: boolean('consent_images').notNull().default(false), consentProvider: text('consent_provider'),
  /** Days to keep the conversation after import; null keeps it until deleted. */
  retentionDays: integer('retention_days'), conversationDeletedAt: timestamp('conversation_deleted_at', { withTimezone: true }),
  createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [index('projects_user').on(t.userId)])

export const participants = pgTable('participants', { id: uuid('id').primaryKey().defaultRandom(), projectId: project(), name: sealed('name').notNull(), alias: sealed('alias').notNull(), count: integer('count').notNull(), isSelf: boolean('is_self').notNull().default(false) }, (t) => [index('participants_project').on(t.projectId)])

export const messages = pgTable('messages', {
  projectId: project(), seq: integer('seq').notNull(), at: text('at').notNull(),
  participantId: uuid('participant_id').references(() => participants.id, { onDelete: 'cascade' }), kind: text('kind').notNull(),
  body: sealed('body').notNull(), mediaId: uuid('media_id'), omitted: boolean('omitted').notNull().default(false), edited: boolean('edited').notNull().default(false), uncertain: boolean('uncertain').notNull().default(false),
}, (t) => [primaryKey({ columns: [t.projectId, t.seq] }), index('messages_at').on(t.projectId, t.at)])

export const media = pgTable('media', {
  id: uuid('id').primaryKey(), projectId: project(), name: sealed('name').notNull(), caption: sealed('caption'),
  origin: text('origin').notNull(), kind: text('kind').notNull(), mime: text('mime').notNull(), status: text('status').notNull(),
  bytes: doublePrecision('bytes').notNull().default(0), width: integer('width'), height: integer('height'), seconds: real('seconds'),
  objectKey: text('object_key'), previewKey: text('preview_key'), messageSeq: integer('message_seq'), at: text('at'), createdAt: now('created_at'),
}, (t) => [index('media_project').on(t.projectId)])

export const memories = pgTable('memories', {
  id: uuid('id').primaryKey().defaultRandom(), projectId: project(), body: sealed('body').notNull(), kind: text('kind').notNull(),
  from: text('from_at').notNull(), to: text('to_at').notNull(), significance: integer('significance').notNull(),
  seqs: integer('seqs').array().notNull(), excluded: boolean('excluded').notNull().default(false), byUser: boolean('by_user').notNull().default(false), batch: integer('batch'),
}, (t) => [index('memories_project').on(t.projectId, t.from)])

/** Passages of conversation for retrieval. Vectors are sealed too: embeddings can leak what they encode. */
export const passages = pgTable('passages', { projectId: project(), idx: integer('idx').notNull(), fromSeq: integer('from_seq').notNull(), toSeq: integer('to_seq').notNull(), vector: sealed('vector') }, (t) => [primaryKey({ columns: [t.projectId, t.idx] })])

export const chapters = pgTable('chapters', { id: uuid('id').primaryKey().defaultRandom(), projectId: project(), position: integer('position').notNull(), status: text('status').notNull().default('planned'), rev: integer('rev').notNull().default(1), body: sealed('body').notNull(), updatedAt: now('updated_at') }, (t) => [index('chapters_project').on(t.projectId, t.position)])
export const versions = pgTable('versions', { id: uuid('id').primaryKey().defaultRandom(), projectId: project(), label: sealed('label').notNull(), reason: text('reason').notNull(), snapshot: sealed('snapshot').notNull(), createdAt: now('created_at') }, (t) => [index('versions_project').on(t.projectId, t.createdAt)])

/** Progress text here must never quote the conversation: it is not encrypted. */
export const jobs = pgTable('jobs', {
  id: uuid('id').primaryKey(), projectId: project(), kind: text('kind').notNull(), status: text('status').notNull().default('queued'),
  progress: real('progress').notNull().default(0), step: text('step').notNull().default(''), error: text('error'), input: sealed('input'), result: sealed('result'), state: jsonb('state'),
  createdAt: now('created_at'), updatedAt: now('updated_at'),
}, (t) => [index('jobs_project').on(t.projectId, t.createdAt)])
export const aiCalls = pgTable('ai_calls', { id: uuid('id').primaryKey().defaultRandom(), projectId: project(), provider: text('provider').notNull(), model: text('model').notNull(), purpose: text('purpose').notNull(), messagesSent: integer('messages_sent').notNull().default(0), inputTokens: integer('input_tokens').notNull().default(0), outputTokens: integer('output_tokens').notNull().default(0), costUsd: doublePrecision('cost_usd'), createdAt: now('created_at') }, (t) => [index('ai_calls_project').on(t.projectId)])
export const bookExports = pgTable('book_exports', { id: uuid('id').primaryKey(), projectId: project(), kind: text('kind').notNull(), objectKey: text('object_key').notNull(), bytes: doublePrecision('bytes').notNull(), pages: integer('pages'), createdAt: now('created_at') }, (t) => [uniqueIndex('exports_key').on(t.objectKey)])
