import { ChapterBody, CoverSpec, defaultSettings, Matter, StorySettings, type Insights, type MemoryBody, type Stage } from '@epistle/domain'
import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { Vault } from './crypto'
import { db } from './db'
import { chapters, jobs, media, memories, messages, participants, passages, projects, versions } from './schema'
import { deletePrefix } from './storage'

export type ProjectRow = typeof projects.$inferSelect
export interface Person { id: string; name: string; alias: string; count: number; isSelf: boolean }
export interface Msg { seq: number; at: string; personId: string | null; kind: string; text: string; attachment: string | null; mediaId: string | null; omitted: boolean; edited: boolean; uncertain: boolean }
export interface Memory extends MemoryBody { id: string; kind: string; from: string; to: string; significance: number; seqs: number[]; excluded: boolean; byUser: boolean }
export interface Chapter { id: string; position: number; status: string; rev: number; body: ChapterBody }
export interface Snapshot { matter: Matter; cover: CoverSpec; settings: StorySettings; chapters: { id: string; position: number; status: string; body: ChapterBody }[] }

export class ConflictError extends Error { constructor() { super('This chapter changed somewhere else. Reload to see the latest text.') } }

/** One opened book: the row plus the key that reads it. */
export class Book {
  constructor(public row: ProjectRow, readonly vault: Vault) {}
  get id() { return this.row.id }

  static async create(userId: string, c: { consentAi: boolean; consentImages: boolean; provider: string; retentionDays: number | null }) {
    const id = randomUUID()
    const { vault, wrapped } = Vault.create(id)
    const [row] = await db().insert(projects).values({ id, userId, wrappedKey: wrapped, settings: vault.seal('settings', { ...defaultSettings(), aiIllustrations: c.consentImages }), consentAt: new Date(), consentAi: c.consentAi, consentImages: c.consentImages, consentProvider: c.provider, retentionDays: c.retentionDays }).returning()
    return new Book(row!, vault)
  }
  static async load(id: string, userId?: string): Promise<Book | null> {
    if (!/^[0-9a-f-]{36}$/.test(id)) return null
    const [row] = await db().select().from(projects).where(userId ? and(eq(projects.id, id), eq(projects.userId, userId)) : eq(projects.id, id))
    return row ? new Book(row, Vault.open(row.id, row.wrappedKey)) : null
  }

  settings() { return StorySettings.parse(this.vault.open('settings', this.row.settings)) }
  matter() { return Matter.parse(this.vault.maybe('matter', this.row.matter) ?? {}) }
  cover() { return CoverSpec.parse(this.vault.maybe('cover', this.row.cover) ?? {}) }
  insights() { return this.vault.maybe<Insights>('insights', this.row.insights) }
  report() { return this.vault.maybe<{ issues: { code: string; count: number; detail: string }[]; platform: string; dateOrder: string; ambiguous: boolean; from: string; to: string; total: number }>('report', this.row.report) }

  async save(p: Partial<{ settings: StorySettings; matter: Matter; cover: CoverSpec; insights: Insights; report: unknown; stage: Stage }>) {
    const set: Partial<typeof projects.$inferInsert> = { updatedAt: new Date() }
    for (const k of ['settings', 'matter', 'cover', 'insights', 'report'] as const) if (p[k] !== undefined) set[k] = this.vault.seal(k, p[k])
    if (p.stage) set.stage = p.stage
    const [row] = await db().update(projects).set(set).where(eq(projects.id, this.id)).returning()
    if (row) this.row = row
  }
  async patchRow(set: Partial<typeof projects.$inferInsert>) { const [row] = await db().update(projects).set({ ...set, updatedAt: new Date() }).where(eq(projects.id, this.id)).returning(); if (row) this.row = row }

  async people(): Promise<Person[]> {
    const rows = await db().select().from(participants).where(eq(participants.projectId, this.id)).orderBy(desc(participants.count))
    return rows.map((r) => ({ id: r.id, name: this.vault.open<string>('person', r.name), alias: this.vault.open<string>('person', r.alias), count: r.count, isSelf: r.isSelf }))
  }
  private msg = (r: typeof messages.$inferSelect): Msg => {
    const b = this.vault.open<{ t: string; a?: string }>('message', r.body)
    return { seq: r.seq, at: r.at, personId: r.participantId, kind: r.kind, text: b.t, attachment: b.a ?? null, mediaId: r.mediaId, omitted: r.omitted, edited: r.edited, uncertain: r.uncertain }
  }
  async messages(seqs?: number[]): Promise<Msg[]> {
    if (seqs && !seqs.length) return []
    const rows = await db().select().from(messages).where(seqs ? and(eq(messages.projectId, this.id), inArray(messages.seq, [...new Set(seqs)])) : eq(messages.projectId, this.id)).orderBy(asc(messages.seq))
    return rows.map(this.msg)
  }
  async memories(): Promise<Memory[]> {
    const rows = await db().select().from(memories).where(eq(memories.projectId, this.id)).orderBy(asc(memories.from), asc(memories.id))
    return rows.map((r) => ({ id: r.id, kind: r.kind, from: r.from, to: r.to, significance: r.significance, seqs: r.seqs, excluded: r.excluded, byUser: r.byUser, ...this.vault.open<MemoryBody>('memory', r.body) }))
  }
  async media() {
    const rows = await db().select().from(media).where(eq(media.projectId, this.id)).orderBy(asc(media.at), asc(media.createdAt))
    return rows.map((r) => ({ ...r, name: this.vault.open<string>('media', r.name), caption: this.vault.maybe<string>('media', r.caption) ?? '' }))
  }
  async chapters(): Promise<Chapter[]> {
    const rows = await db().select().from(chapters).where(eq(chapters.projectId, this.id)).orderBy(asc(chapters.position))
    return rows.map((r) => ({ id: r.id, position: r.position, status: r.status, rev: r.rev, body: ChapterBody.parse(this.vault.open('chapter', r.body)) }))
  }
  /** `rev` guards against a stale tab overwriting newer text. */
  async saveChapter(id: string, body: ChapterBody, opts: { rev?: number; status?: string } = {}): Promise<number> {
    return db().transaction(async (tx) => {
      const [cur] = await tx.select({ rev: chapters.rev }).from(chapters).where(and(eq(chapters.id, id), eq(chapters.projectId, this.id))).for('update')
      if (!cur || (opts.rev !== undefined && cur.rev !== opts.rev)) throw new ConflictError()
      await tx.update(chapters).set({ body: this.vault.seal('chapter', ChapterBody.parse(body)), rev: cur.rev + 1, updatedAt: new Date(), ...(opts.status ? { status: opts.status } : {}) }).where(eq(chapters.id, id))
      await tx.update(projects).set({ updatedAt: new Date() }).where(eq(projects.id, this.id))
      return cur.rev + 1
    })
  }
  async replaceChapters(list: Snapshot['chapters']) {
    await db().transaction(async (tx) => {
      await tx.delete(chapters).where(eq(chapters.projectId, this.id))
      if (list.length) await tx.insert(chapters).values(list.map((c) => ({ id: c.id, projectId: this.id, position: c.position, status: c.status, body: this.vault.seal('chapter', ChapterBody.parse(c.body)) })))
    })
  }

  async snapshot(label: string, reason: 'auto' | 'manual' | 'before-ai' | 'restore') {
    const list = await this.chapters()
    if (!list.length) return
    const snap: Snapshot = { matter: this.matter(), cover: this.cover(), settings: this.settings(), chapters: list.map(({ id, position, status, body }) => ({ id, position, status, body })) }
    await db().insert(versions).values({ projectId: this.id, label: this.vault.seal('version', label), reason, snapshot: this.vault.seal('snapshot', snap) })
    // Automatic versions are thinned; ones the writer named are kept.
    const autos = await db().select({ id: versions.id }).from(versions).where(and(eq(versions.projectId, this.id), inArray(versions.reason, ['auto', 'before-ai']))).orderBy(desc(versions.createdAt)).offset(60)
    if (autos.length) await db().delete(versions).where(inArray(versions.id, autos.map((a) => a.id)))
  }
  /** Autosave point: at most one every ten minutes. */
  async autoSnapshot() {
    const [last] = await db().select({ at: versions.createdAt }).from(versions).where(eq(versions.projectId, this.id)).orderBy(desc(versions.createdAt)).limit(1)
    if (!last || Date.now() - last.at.getTime() > 600_000) await this.snapshot('Autosaved', 'auto')
  }
  async versions() {
    const rows = await db().select({ id: versions.id, label: versions.label, reason: versions.reason, createdAt: versions.createdAt }).from(versions).where(eq(versions.projectId, this.id)).orderBy(desc(versions.createdAt))
    return rows.map((r) => ({ ...r, label: this.vault.open<string>('version', r.label) }))
  }
  async readVersion(id: string): Promise<Snapshot | null> {
    const [r] = await db().select().from(versions).where(and(eq(versions.id, id), eq(versions.projectId, this.id)))
    return r ? this.vault.open<Snapshot>('snapshot', r.snapshot) : null
  }
  async restore(id: string) {
    const snap = await this.readVersion(id)
    if (!snap) return false
    await this.snapshot('Before restoring an earlier version', 'restore')
    await this.replaceChapters(snap.chapters)
    await this.save({ matter: snap.matter, cover: snap.cover, settings: snap.settings })
    return true
  }

  /** Remove the source conversation but keep the finished book. */
  async forgetConversation() {
    const all = await db().select({ id: media.id, objectKey: media.objectKey }).from(media).where(and(eq(media.projectId, this.id), eq(media.origin, 'import')))
    const used = new Set((await this.chapters()).flatMap((c) => [c.body.openingMediaId, ...c.body.pictures.map((q) => q.ref), ...c.body.blocks.flatMap((b) => (b.type === 'photo' ? b.mediaIds : b.type === 'illustration' ? [b.mediaId] : []))]).filter(Boolean))
    used.add(this.cover().mediaId)
    const quoted = new Set((await this.chapters()).flatMap((c) => [c.body.epigraphSeq, ...c.body.blocks.flatMap((b) => (b.type === 'excerpt' ? b.seqs : []))]).filter((s): s is number => s !== null))
    if (this.row.uploadKey) await deletePrefix(this.row.uploadKey)
    for (const m of all) if (!used.has(m.id)) { if (m.objectKey) await deletePrefix(`${this.id}/media/${m.id}`); await db().delete(media).where(eq(media.id, m.id)) }
    const seqs = await db().select({ seq: messages.seq }).from(messages).where(eq(messages.projectId, this.id))
    const drop = seqs.map((s) => s.seq).filter((s) => !quoted.has(s))
    for (let i = 0; i < drop.length; i += 5000) await db().delete(messages).where(and(eq(messages.projectId, this.id), inArray(messages.seq, drop.slice(i, i + 5000))))
    await db().delete(passages).where(eq(passages.projectId, this.id))
    await db().delete(memories).where(eq(memories.projectId, this.id))
    await this.patchRow({ conversationDeletedAt: new Date(), uploadKey: null, insights: null })
  }
  /** Delete everything, key included. */
  async destroy() {
    await db().update(jobs).set({ status: 'cancelled' }).where(and(eq(jobs.projectId, this.id), inArray(jobs.status, ['queued', 'running'])))
    await db().delete(projects).where(eq(projects.id, this.id))
    await deletePrefix(`${this.id}/`)
  }
}
