/**
 * WhatsApp export parser.
 *
 * Exports carry wall-clock times with no zone, so timestamps are kept as naive
 * "YYYY-MM-DDTHH:mm:ss" strings and never converted. Nothing is invented: a
 * line whose date cannot be read keeps its text, borrows the previous time and
 * is marked `uncertainTime`; absent media is recorded as absent.
 */

export type MessageKind =
  | 'text' | 'image' | 'video' | 'audio' | 'sticker' | 'gif' | 'document'
  | 'contact' | 'location' | 'call' | 'poll' | 'deleted' | 'system'

export type DateOrder = 'DMY' | 'MDY' | 'YMD'

export interface ParsedMessage {
  at: string
  uncertainTime: boolean
  sender: string | null
  kind: MessageKind
  text: string
  /** File name named by the export, when it names one. */
  attachment: string | null
  /** The export says media existed here but did not include it. */
  omitted: boolean
  edited: boolean
}

export type IssueCode =
  | 'malformed_timestamp' | 'duplicate_messages' | 'leading_text' | 'ambiguous_dates'
  | 'omitted_media' | 'deleted_messages' | 'missing_attachment' | 'unused_files' | 'unsupported_file' | 'encoding'

export interface ImportIssue { code: IssueCode; count: number; detail: string }

export interface ParsedChat {
  messages: ParsedMessage[]
  participants: { name: string; count: number }[]
  dateOrder: DateOrder
  /** True when no date in the file settles day/month order. */
  dateOrderAmbiguous: boolean
  platform: 'ios' | 'android'
  issues: ImportIssue[]
}

export class UnsupportedExportError extends Error {
  constructor(message: string) { super(message); this.name = 'UnsupportedExportError' }
}

const INVISIBLE = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g
const DATE = String.raw`(\d{1,4})[./\-](\d{1,2})[./\-](\d{2,4})`
const TIME = String.raw`(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\s*([ap])\.?\s?m\.?)?`
const IOS = new RegExp(String.raw`^\[${DATE},?\s+${TIME}\]\s?(.*)$`, 'i')
const ANDROID = new RegExp(String.raw`^${DATE},?\s+${TIME}\s+[-–]\s(.*)$`, 'i')

interface RawLine { a: number; b: number; c: number; yearFirst: boolean; h: number; mi: number; s: number; rest: string; ios: boolean; ampmBad: boolean }

function matchHeader(line: string): RawLine | null {
  const ios = IOS.exec(line)
  const m = ios ?? ANDROID.exec(line)
  if (!m) return null
  let h = Number(m[4])
  const half = m[7]?.toLowerCase()
  const ampmBad = !!half && (h < 1 || h > 12)
  if (half === 'p' && h < 12) h += 12
  if (half === 'a' && h === 12) h = 0
  return {
    a: Number(m[1]), b: Number(m[2]), c: Number(m[3]), yearFirst: m[1]!.length === 4,
    h, mi: Number(m[5]), s: Number(m[6] ?? 0), rest: m[8] ?? '', ios: !!ios, ampmBad,
  }
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0')

function toStamp(r: RawLine, order: DateOrder): string | null {
  let [y, m, d] = order === 'YMD' ? [r.a, r.b, r.c] : order === 'DMY' ? [r.c, r.b, r.a] : [r.c, r.a, r.b]
  if (y < 100) y += 2000
  if (r.ampmBad || r.h > 23 || r.mi > 59 || r.s > 59 || y < 2009 || y > 2100) return null
  const probe = new Date(Date.UTC(y, m - 1, d))
  if (probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null
  return `${y}-${pad(m)}-${pad(d)}T${pad(r.h)}:${pad(r.mi)}:${pad(r.s)}`
}

/** Decide day/month order from evidence: impossible dates first, then which reading runs forwards in time. */
export function detectDateOrder(headers: RawLine[]): { order: DateOrder; ambiguous: boolean } {
  if (headers.length && headers.filter((h) => h.yearFirst).length > headers.length / 2) return { order: 'YMD', ambiguous: false }
  let dmy = 0, mdy = 0
  for (const h of headers) {
    if (h.a > 12 && h.a <= 31 && h.b <= 12) dmy++
    else if (h.b > 12 && h.b <= 31 && h.a <= 12) mdy++
  }
  if (dmy !== mdy) return { order: dmy > mdy ? 'DMY' : 'MDY', ambiguous: false }
  const cost = (order: DateOrder) => {
    let back = 0, span = 0, prev = 0
    for (const h of headers) {
      const s = toStamp(h, order)
      if (!s) continue
      const t = Date.parse(s + 'Z')
      if (prev) { if (t < prev - 60_000) back++; span += Math.abs(t - prev) }
      prev = t
    }
    return { back, span }
  }
  const d = cost('DMY'), m = cost('MDY')
  if (d.back !== m.back) return { order: d.back < m.back ? 'DMY' : 'MDY', ambiguous: false }
  return { order: 'DMY', ambiguous: d.span !== m.span || headers.some((h) => h.a !== h.b) }
}

const MEDIA_EXT: Record<string, MessageKind> = {
  jpg: 'image', jpeg: 'image', png: 'image', heic: 'image', heif: 'image', webp: 'sticker', gif: 'gif',
  mp4: 'video', mov: 'video', '3gp': 'video', mkv: 'video', webm: 'video', avi: 'video',
  opus: 'audio', ogg: 'audio', m4a: 'audio', mp3: 'audio', aac: 'audio', wav: 'audio', amr: 'audio',
  vcf: 'contact',
}

export function kindOfFile(name: string): MessageKind {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (/sticker/i.test(name)) return 'sticker'
  if (/-GIF-/i.test(name)) return 'gif'
  return MEDIA_EXT[ext] ?? 'document'
}

const OMITTED: [RegExp, MessageKind][] = [
  [/^<media omitted>$/i, 'image'],
  [/^(image|photo) omitted$/i, 'image'],
  [/^(video|video note) omitted$/i, 'video'],
  [/^(audio|voice message|ptt) omitted$/i, 'audio'],
  [/^sticker omitted$/i, 'sticker'],
  [/^gif omitted$/i, 'gif'],
  [/^contact card omitted$/i, 'contact'],
  [/^(.*\s)?document omitted$/i, 'document'],
]
const DELETED = /^(this message was deleted( by admin.*)?|you deleted this message( as admin)?|this message was deleted\.)\.?$/i
const EDITED = /\s*<this message was edited>\s*$/i
const CALL = /^(missed (group )?(voice|video) call|(voice|video) call|silenced (voice|video) call)\b.*$/i
const VIEW_ONCE = /view once (photo|video|voice message|message)/i
const SYSTEM = /(messages and calls are end-to-end encrypted|messages to this (chat|group) .*encrypted|security code (with .+ )?changed|created (this )?group|changed (the|this) (subject|group|settings|description)|changed their phone number|changed to \+|added you|was added|joined using|left$|turned (on|off) disappearing messages|updated the message timer|(un)?blocked this contact|is a contact|pinned a message|started a call|this chat is with a business|disappearing messages)/i

function classify(rawBody: string, hadMark: boolean): Pick<ParsedMessage, 'kind' | 'text' | 'attachment' | 'omitted' | 'edited'> {
  let body = rawBody.trim()
  const edited = EDITED.test(body)
  if (edited) body = body.replace(EDITED, '')
  const base = { attachment: null as string | null, omitted: false, edited }

  const ios = /^([\s\S]*?)<attached:\s*([^>]+)>\s*([\s\S]*)$/i.exec(body)
  if (ios) return { ...base, kind: kindOfFile(ios[2]!), attachment: ios[2]!.trim(), text: [ios[1], ios[3]].map((s) => s!.trim()).filter(Boolean).join('\n') }
  const android = /^(\S.*\.[a-z0-9]{2,5}) \(file attached\)(?:\n([\s\S]*))?$/i.exec(body)
  if (android) return { ...base, kind: kindOfFile(android[1]!), attachment: android[1]!.trim(), text: (android[2] ?? '').trim() }

  const [first = '', ...more] = body.split('\n')
  for (const [re, kind] of OMITTED) if (re.test(first.trim())) return { ...base, kind, omitted: true, text: more.join('\n').trim() }
  // iOS appends the marker after a caption: "look at this ‎image omitted"
  if (hadMark) {
    const tail = /^([\s\S]+?)\s*(image|video|audio|sticker|gif) omitted$/i.exec(body)
    if (tail) return { ...base, kind: tail[2]!.toLowerCase() as MessageKind, omitted: true, text: tail[1]!.trim() }
  }
  if (DELETED.test(body)) return { ...base, kind: 'deleted', text: '' }
  if (VIEW_ONCE.test(body) && (hadMark || body.length < 160)) return { ...base, kind: 'image', omitted: true, text: '' }
  if (body === 'null' || body === '') return { ...base, kind: 'image', omitted: true, text: '' }
  if (CALL.test(body)) return { ...base, kind: 'call', text: body }
  if (/^(live location shared|location: https?:\/\/)/i.test(body) || /^https:\/\/maps\.google\.com\/\?q=\S+$/i.test(body)) return { ...base, kind: 'location', text: body }
  if (/^POLL:/i.test(body)) return { ...base, kind: 'poll', text: body }
  return { ...base, kind: 'text', text: body }
}

/** Decode bytes from an export, honouring UTF-16 byte-order marks. */
export function decodeChat(bytes: Uint8Array): { text: string; damaged: boolean } {
  const enc = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  const text = new TextDecoder(enc).decode(bytes)
  return { text, damaged: text.includes('\ufffd') }
}

interface Draft { header: RawLine; sender: string | null; body: string[]; marked: boolean }

export function parseChat(input: string, opts: { dateOrder?: DateOrder } = {}): ParsedChat {
  const issues: ImportIssue[] = []
  const issue = (code: IssueCode, count: number, detail: string) => { if (count) issues.push({ code, count, detail }) }

  const drafts: Draft[] = []
  let leading = 0
  for (const rawLine of input.split(/\r\n|\n|\r/)) {
    const line = rawLine.replace(INVISIBLE, '').replace(/[\u202f\u00a0]/g, ' ')
    const header = matchHeader(line)
    if (!header) {
      if (drafts.length) drafts[drafts.length - 1]!.body.push(line)
      else if (line.trim()) leading++
      continue
    }
    const marked = /[\u200e\u200f]/.test(rawLine.slice(1))
    const split = /^([^:]{1,120}?):(?:\s|$)([\s\S]*)$/.exec(header.rest)
    const isSystem = !split || (!header.ios && SYSTEM.test(header.rest) && SYSTEM.test(split[1]!))
    drafts.push(isSystem
      ? { header, sender: null, body: [header.rest], marked }
      : { header, sender: split[1]!.replace(/^~\s?/, '').trim(), body: [split[2]!], marked })
  }
  if (!drafts.length) {
    throw new UnsupportedExportError('No WhatsApp messages were found in this file. Export the chat again from WhatsApp (Chat info → Export chat) and upload the .txt or .zip it creates.')
  }
  issue('leading_text', leading, 'Lines before the first message were not part of any message and were skipped.')

  const detected = detectDateOrder(drafts.map((d) => d.header))
  const dateOrder = opts.dateOrder ?? detected.order
  const dateOrderAmbiguous = !opts.dateOrder && detected.ambiguous

  let malformed = 0
  const firstGood = drafts.map((d) => toStamp(d.header, dateOrder)).find(Boolean)
  if (!firstGood) throw new UnsupportedExportError('The dates in this export could not be read.')
  let last = firstGood
  const stamped: ParsedMessage[] = drafts.map((d) => {
    const at = toStamp(d.header, dateOrder)
    if (at) last = at; else malformed++
    const content = classify(d.body.join('\n'), d.marked)
    const isSystem = d.sender === null || (content.kind === 'text' && d.header.ios && d.marked && SYSTEM.test(content.text) && content.text.length < 300)
    return { at: at ?? last, uncertainTime: !at, sender: isSystem ? null : d.sender, ...content, ...(isSystem ? { kind: 'system' as const, omitted: false } : {}) }
  })
  issue('malformed_timestamp', malformed, 'These messages had unreadable dates. Their words are kept and placed after the message before them.')
  if (dateOrderAmbiguous) issue('ambiguous_dates', 1, 'Nothing in this export proves whether 03/04 means 3 April or 4 March. It was read as day first.')

  const { messages, removed } = mergeSegments(splitRestarts(stamped))
  issue('duplicate_messages', removed, 'Messages repeated by overlapping exports were counted once.')
  issue('omitted_media', messages.filter((m) => m.omitted).length, 'WhatsApp left this media out of the export. Epistle cannot recover it.')
  issue('deleted_messages', messages.filter((m) => m.kind === 'deleted').length, 'These messages were deleted before the export. Their contents are unknown.')

  return { messages, participants: tally(messages), dateOrder, dateOrderAmbiguous, platform: drafts[0]!.header.ios ? 'ios' : 'android', issues }
}

export function tally(messages: ParsedMessage[]) {
  const counts = new Map<string, number>()
  for (const m of messages) if (m.sender) counts.set(m.sender, (counts.get(m.sender) ?? 0) + 1)
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
}

/** A jump back of over an hour means a second export was pasted on; treat it as its own source. */
function splitRestarts(messages: ParsedMessage[]): ParsedMessage[][] {
  const out: ParsedMessage[][] = [[]]
  let high = -Infinity
  for (const m of messages) {
    const t = Date.parse(m.at + 'Z')
    if (!m.uncertainTime && t < high - 3_600_000) { out.push([]); high = -Infinity }
    if (!m.uncertainTime) high = Math.max(high, t)
    out[out.length - 1]!.push(m)
  }
  return out
}

/**
 * Merge overlapping exports. Within one source, two identical "ok"s in the same
 * minute are both real, so each distinct message is kept as many times as the
 * single source that has the most copies of it.
 */
export function mergeSegments(segments: ParsedMessage[][]): { messages: ParsedMessage[]; removed: number } {
  if (segments.length === 1) return { messages: stableSort(segments[0]!), removed: 0 }
  const kept = new Map<string, number>()
  const messages: ParsedMessage[] = []
  let removed = 0
  for (const seg of segments) {
    const here = new Map<string, number>()
    for (const m of seg) {
      const key = [m.at.slice(0, 16), m.sender, m.kind === 'text' ? 'text' : 'other', m.text, m.attachment].join('\u0001')
      const n = (here.get(key) ?? 0) + 1
      here.set(key, n)
      if (n > (kept.get(key) ?? 0)) { kept.set(key, n); messages.push(m) } else removed++
    }
  }
  return { messages: stableSort(messages), removed }
}

const stableSort = (ms: ParsedMessage[]) =>
  ms.map((m, i) => [m, i] as const).sort((x, y) => (x[0].at < y[0].at ? -1 : x[0].at > y[0].at ? 1 : x[1] - y[1])).map(([m]) => m)

/** Combine several .txt files of the same conversation. */
export function combineChats(chats: ParsedChat[]): ParsedChat {
  if (chats.length === 1) return chats[0]!
  const { messages, removed } = mergeSegments(chats.map((c) => c.messages))
  const byCode = new Map<IssueCode, ImportIssue>()
  for (const i of chats.flatMap((c) => c.issues)) {
    if (i.code === 'omitted_media' || i.code === 'deleted_messages') continue
    const cur = byCode.get(i.code)
    byCode.set(i.code, cur ? { ...cur, count: cur.count + i.count } : { ...i })
  }
  const add = (code: IssueCode, count: number, detail: string) => { if (count) byCode.set(code, { code, detail, count: count + (code === 'duplicate_messages' ? byCode.get(code)?.count ?? 0 : 0) }) }
  add('duplicate_messages', removed, 'Messages repeated by overlapping exports were counted once.')
  add('omitted_media', messages.filter((m) => m.omitted).length, 'WhatsApp left this media out of the export. Epistle cannot recover it.')
  add('deleted_messages', messages.filter((m) => m.kind === 'deleted').length, 'These messages were deleted before the export. Their contents are unknown.')
  return { ...chats[0]!, messages, participants: tally(messages), dateOrderAmbiguous: chats.some((c) => c.dateOrderAmbiguous), issues: [...byCode.values()] }
}
