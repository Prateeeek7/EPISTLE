import { z } from 'zod'

/* ---------- Story settings ---------- */
export const NATURES = ['romance', 'friendship', 'family', 'long-distance', 'journey', 'custom'] as const
export const STYLES = ['poetic', 'romantic', 'emotional', 'nostalgic', 'cinematic', 'conversational', 'diary', 'memoir', 'novel'] as const
export const PERSPECTIVES = ['first', 'second', 'third', 'dual'] as const
export const STRUCTURES = ['chronological', 'framed', 'thematic', 'seasons'] as const
export const ENDINGS = ['happily', 'bittersweet', 'unfinished', 'separation', 'nostalgic', 'custom'] as const
export const LENGTHS = ['short', 'medium', 'long'] as const
/** 'scenes' tells the chat as a story in which people speak; 'excerpts' prints the messages with narration between them. */
export const TELLINGS = ['scenes', 'excerpts'] as const
export const PAGES = ['compact', 'spacious'] as const
export const DESIGNS = ['classic', 'minimal', 'scrapbook', 'cinematic', 'hardcover'] as const
export const TRIMS = ['5.5x8.5', '6x9', 'a5'] as const
export type Design = (typeof DESIGNS)[number]

const level = z.number().int().min(1).max(5)
export const StorySettings = z.object({
  nature: z.enum(NATURES).default('romance'),
  customNature: z.string().max(600).default(''),
  telling: z.enum(TELLINGS).default('scenes'),
  style: z.enum(STYLES).default('novel'),
  emotionalIntensity: level.default(3),
  romanticExpression: level.default(3),
  complexity: level.default(3),
  perspective: z.enum(PERSPECTIVES).default('third'),
  /** Participant who speaks as "I" (first) or is addressed as "you" (second). */
  narratorId: z.string().nullable().default(null),
  chapterLength: z.enum(LENGTHS).default('short'),
  /** 0 lets the planner decide. */
  chapterCount: z.number().int().min(0).max(30).default(0),
  structure: z.enum(STRUCTURES).default('chronological'),
  ending: z.enum(ENDINGS).default('unfinished'),
  customEnding: z.string().max(1200).default(''),
  excerpts: z.enum(['few', 'balanced', 'many']).default('balanced'),
  translations: z.boolean().default(true),
  extraContext: z.string().max(6000).default(''),
  avoid: z.string().max(2000).default(''),
  aiIllustrations: z.boolean().default(false),
  depth: z.enum(['complete', 'balanced', 'essential']).default('complete'),
  design: z.enum(DESIGNS).default('classic'),
  pages: z.enum(PAGES).default('compact'),
  trim: z.enum(TRIMS).default('5.5x8.5'),
})
export type StorySettings = z.infer<typeof StorySettings>
export const defaultSettings = (): StorySettings => StorySettings.parse({})

/* ---------- Manuscript ---------- */
export const CheckStatus = z.enum(['supported', 'reflection', 'unsupported', 'edited', 'unchecked'])
const blockId = z.string().min(1).max(40)
export const Block = z.discriminatedUnion('type', [
  z.object({ id: blockId, type: z.literal('prose'), text: z.string().max(12000), sources: z.array(z.number().int()).max(200).default([]),
    /** In scenes, each line somebody says and the messages it was made from. */
    speech: z.array(z.object({ said: z.string().max(4000), seqs: z.array(z.number().int()).max(40) })).max(40).default([]), check: z.object({ status: CheckStatus, note: z.string().max(1000).default('') }).default({ status: 'unchecked', note: '' }) }),
  /** Always rendered from the stored messages, so quotations cannot drift. */
  z.object({ id: blockId, type: z.literal('excerpt'), seqs: z.array(z.number().int()).min(1).max(40), glosses: z.record(z.string(), z.string()).default({}) }),
  z.object({ id: blockId, type: z.literal('photo'), mediaIds: z.array(z.string()).min(1).max(6), layout: z.enum(['full', 'inset', 'collage']).default('inset'), caption: z.string().max(400).default('') }),
  z.object({ id: blockId, type: z.literal('illustration'), motif: z.string().max(40).default(''), mediaId: z.string().nullable().default(null), caption: z.string().max(400).default('') }),
  z.object({ id: blockId, type: z.literal('note'), text: z.string().max(4000), author: z.string().max(120).default('') }),
  z.object({ id: blockId, type: z.literal('date'), at: z.string().max(30), label: z.string().max(200) }),
  z.object({ id: blockId, type: z.literal('break') }),
])
export type Block = z.infer<typeof Block>
export type ProseBlock = Extract<Block, { type: 'prose' }>

export const ChapterOverrides = z.object({ style: z.enum(STYLES).optional(), emotionalIntensity: level.optional(), context: z.string().max(3000).optional() })
export const ChapterPicture = z.object({ kind: z.enum(['photo', 'drawing']), ref: z.string().max(60) })
export type ChapterPicture = z.infer<typeof ChapterPicture>
export const ChapterBody = z.object({
  title: z.string().max(200),
  brief: z.string().max(4000).default(''),
  mood: z.string().max(200).default(''),
  motif: z.string().max(40).default('letter'),
  epigraphSeq: z.number().int().nullable().default(null),
  epigraphGloss: z.string().max(600).default(''),
  memoryIds: z.array(z.string()).default([]),
  from: z.string().nullable().default(null),
  to: z.string().nullable().default(null),
  summary: z.string().max(3000).default(''),
  openingMediaId: z.string().nullable().default(null),
  /** 'auto' lets Epistle add photographs sent around the chapter's messages; 'chosen' prints exactly `pictures`. */
  pictureMode: z.enum(['auto', 'chosen']).default('auto'),
  pictures: z.array(ChapterPicture).max(12).default([]),
  overrides: ChapterOverrides.default({}),
  blocks: z.array(Block).max(600).default([]),
})
export type ChapterBody = z.infer<typeof ChapterBody>

export const Matter = z.object({
  titles: z.array(z.object({ title: z.string(), subtitle: z.string() })).default([]),
  title: z.string().max(160).default(''),
  subtitle: z.string().max(240).default(''),
  author: z.string().max(160).default(''),
  dedications: z.array(z.string()).default([]),
  dedication: z.string().max(1000).default(''),
  openings: z.array(z.string()).default([]),
  opening: z.string().max(3000).default(''),
  description: z.string().max(3000).default(''),
  arc: z.string().max(4000).default(''),
  /** Dates printed at the back of the book. */
  calendar: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), title: z.string().max(200) })).max(60).default([]),
})
export type Matter = z.infer<typeof Matter>

export const PALETTES = {
  burgundy: { label: 'Burgundy & gold', ground: '#4a1521', ink: '#f1e4cb', accent: '#c09a54' },
  ivory: { label: 'Ivory & oxblood', ground: '#f1e9da', ink: '#3b2a26', accent: '#7a2433' },
  charcoal: { label: 'Charcoal & brass', ground: '#26262a', ink: '#ebe4d6', accent: '#b0935a' },
  forest: { label: 'Library green', ground: '#23372f', ink: '#efe6d2', accent: '#bf9d5e' },
  dusk: { label: 'Dusk blue', ground: '#2a3546', ink: '#eee6d8', accent: '#c4a072' },
  rosewood: { label: 'Rosewood blush', ground: '#e6d0c4', ink: '#4c2027', accent: '#8d3a45' },
} as const
export const COVER_FACES = { garamond: 'Cormorant Garamond', oldstandard: 'Old Standard TT', script: 'Pinyon Script' } as const
export const CoverSpec = z.object({
  layout: z.enum(['frame', 'plate', 'photograph', 'typographic', 'label']).default('frame'),
  palette: z.enum(Object.keys(PALETTES) as [keyof typeof PALETTES]).default('burgundy'),
  face: z.enum(Object.keys(COVER_FACES) as [keyof typeof COVER_FACES]).default('garamond'),
  motif: z.string().max(40).default('letter'),
  mediaId: z.string().nullable().default(null),
  titleScale: z.number().min(0.6).max(1.6).default(1),
  blurb: z.string().max(1500).default(''),
})
export type CoverSpec = z.infer<typeof CoverSpec>

/** Line-engraved vignettes the press can draw. */
export const MOTIFS = ['letter', 'moon', 'rain', 'window', 'train', 'cup', 'sea', 'rose', 'lamp', 'road', 'stars', 'bird', 'telephone', 'key', 'mountains', 'leaf'] as const

/* ---------- Memories ---------- */
export const MEMORY_KINDS = ['milestone', 'exchange', 'shared_experience', 'emotional_turn', 'inside_joke', 'recurring_expression', 'significant_date', 'everyday'] as const
export type MemoryKind = (typeof MEMORY_KINDS)[number]
export interface MemoryBody { title: string; summary: string; tone: string; themes: string[]; people: string[]; note?: string }

export interface Insights {
  total: number; from: string; to: string; days: number; activeDays: number
  byMonth: { month: string; count: number }[]
  byHour: number[]
  longestSilence: { from: string; to: string; days: number } | null
  longestStreak: { from: string; to: string; days: number } | null
  busiestDay: { date: string; count: number } | null
  people: { id: string; count: number; words: number; medianReplyMinutes: number | null; startsConversation: number; phrases: { text: string; count: number }[]; emoji: { text: string; count: number }[] }[]
  phrases: { text: string; count: number; seqs: number[] }[]
  dates: { date: string; label: string; seqs: number[] }[]
  themes: { name: string; description: string; memoryIds: string[] }[]
  jokes: { name: string; explanation: string; memoryIds: string[] }[]
  phases: { name: string; from: string; to: string; description: string }[]
  coverage: { read: number; total: number }
}

export const STAGES = ['empty', 'imported', 'remembered', 'planned', 'written'] as const
export type Stage = (typeof STAGES)[number]
export const JOB_KINDS = ['import', 'remember', 'plan', 'write', 'revise', 'illustrate', 'export'] as const
export type JobKind = (typeof JOB_KINDS)[number]

export const uid = () => {
  const b = crypto.getRandomValues(new Uint8Array(9))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, 'a').replace(/\//g, 'b')
}
/** Pretty-print a naive wall-clock stamp without applying any time zone. */
export function formatDate(at: string, style: 'long' | 'month' | 'short' | 'time' = 'long') {
  const d = new Date(at.length <= 10 ? `${at}T00:00:00Z` : at.endsWith('Z') ? at : `${at}Z`)
  const o: Intl.DateTimeFormatOptions = style === 'long' ? { day: 'numeric', month: 'long', year: 'numeric' }
    : style === 'month' ? { month: 'long', year: 'numeric' } : style === 'short' ? { day: 'numeric', month: 'short', year: 'numeric' } : { hour: 'numeric', minute: '2-digit' }
  return new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(d)
}
export * from './pictures'
