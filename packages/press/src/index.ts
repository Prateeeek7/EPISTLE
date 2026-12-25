import { COVER_FACES, formatDate, PALETTES } from '@epistle/domain'
import { NodeCompiler } from '@myriaddreamin/typst-ts-node-compiler'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'
import { chapterWord, colophon, epigraph, monthSpan, resolveBlocks, smart, type PressInput } from './model'
import { fleuronSvg, motifSvg } from './motifs'
export * from './model'
export { fleuronSvg, motifSvg } from './motifs'
import { makeEpub as epub } from './epub'

export const TRIM = { '5.5x8.5': [5.5, 8.5], '6x9': [6, 9], a5: [5.83, 8.27] } as const
const BLEED = 0.125
/** Cream 60 lb book paper, two pages to a leaf. */
export const spineInches = (pages: number) => Math.max(0.06, Math.round(pages * 0.0025 * 1000) / 1000)

function home() {
  // Bundlers rewrite import.meta.url, so fall back to walking up from the working directory.
  const here = join(dirname(fileURLToPath(import.meta.url)), '..')
  if (existsSync(join(here, 'templates/book.typ'))) return here
  let d = process.cwd()
  while (!existsSync(join(d, 'packages/press/templates/book.typ'))) { const up = dirname(d); if (up === d) throw new Error('Press templates not found'); d = up }
  return join(d, 'packages/press')
}
let compiler: NodeCompiler | undefined
function press() { const root = home(); return (compiler ??= NodeCompiler.create({ workspace: join(root, 'templates'), fontArgs: [{ fontPaths: [join(root, 'fonts')] }] })) }
export class PressError extends Error {}

/** Compiles are synchronous, so shadow files from one book can never meet another's. */
function compile<T>(main: string, files: Record<string, Buffer>, out: (c: NodeCompiler, doc: any) => T): T {
  const c = press(), dir = join(home(), 'templates')
  try {
    for (const [n, b] of Object.entries(files)) c.mapShadow(join(dir, n), b)
    const r = c.compile({ mainFilePath: join(dir, main), resetRead: true })
    if (!r.result) { const e = r.takeError(); const d = e ? c.fetchDiagnostics(e) : []; throw new PressError(`The page layout failed: ${d.map((x: any) => x.message).join('; ').slice(0, 400) || 'unknown reason'}`) }
    return out(c, r.result)
  } finally { c.resetShadow(); c.evictCache(4) }
}

function coverFiles(p: PressInput, mode: 'front' | 'back' | 'wrap', spine = 0): Record<string, Buffer> {
  const pal = PALETTES[p.cover.palette], [w, h] = TRIM[p.settings.trim], photo = p.cover.mediaId ? p.photo(p.cover.mediaId) : undefined
  const file = photo ? `cover-photo.${photo.ext}` : null
  return {
    'cover.json': Buffer.from(JSON.stringify({ mode, w, h, spine, title: smart(p.matter.title || 'Untitled'), subtitle: smart(p.matter.subtitle), author: p.matter.author, blurb: smart(p.cover.blurb || p.matter.description), span: monthSpan(p.span.from, p.span.to), layout: p.cover.layout, face: COVER_FACES[p.cover.face], titleScale: p.cover.titleScale, ground: pal.ground, ink: pal.ink, accent: pal.accent, motifFile: 'cover-motif.svg', fleuron: 'cover-fleuron.svg', fleuronLabel: 'cover-fleuron-label.svg', photo: file })),
    'cover-motif.svg': Buffer.from(motifSvg(p.cover.motif, pal.accent, pal.ground)), 'cover-fleuron.svg': Buffer.from(fleuronSvg(pal.accent)), 'cover-fleuron-label.svg': Buffer.from(fleuronSvg('#7a2433')),
    ...(file ? { [file]: photo!.bytes } : {}),
  }
}
export const coverSvg = (p: PressInput) => compile('covers.typ', coverFiles(p, 'front'), (c, d) => c.plainSvg(d))
export const coverPdf = (p: PressInput) => compile('covers.typ', coverFiles(p, 'front'), (c, d) => c.pdf(d))
export async function coverWrapPdf(p: PressInput, pages: number) {
  const raw = compile('covers.typ', coverFiles(p, 'wrap', spineInches(pages)), (c, d) => c.pdf(d))
  return boxes(raw)
}

export async function bookPdf(p: PressInput, mode: 'digital' | 'print'): Promise<{ pdf: Buffer; pages: number }> {
  const [w, h] = TRIM[p.settings.trim], accent = p.settings.design === 'minimal' ? '#4a4640' : p.settings.design === 'scrapbook' ? '#8a5a34' : p.settings.design === 'cinematic' ? '#8a6a35' : '#6d1f2e'
  // The drawings hide lines behind them with the colour of the page.
  const paper = mode === 'print' ? '#ffffff' : { classic: '#fbf6ec', minimal: '#fdfbf7', scrapbook: '#f6ecd9', cinematic: '#faf6ee', hardcover: '#fbf6ec' }[p.settings.design]
  const files: Record<string, Buffer> = {}, names = new Map<string, string>()
  const file = (id: string | null) => {
    const ph = id ? p.photo(id) : undefined
    if (!ph) return null
    if (!names.has(id!)) { const n = `photo-${names.size}.${ph.ext}`; names.set(id!, n); files[n] = ph.bytes }
    return names.get(id!)!
  }
  const motifs = new Set<string>()
  const chapters = p.chapters.map(({ body }, i) => {
    motifs.add(body.motif)
    const blocks = resolveBlocks(body, p).map((b) => { if (b.type === 'illustration') { motifs.add(b.motif); return { ...b, file: file(b.id) } } return b.type === 'photo' ? { ...b, files: b.ids.map(file) } : b })
    return { label: chapterWord(i + 1), title: smart(body.title), motif: body.motif, image: file(body.openingMediaId), dates: monthSpan(body.from, body.to), epigraph: epigraph(body, p), blocks, firstProse: blocks.findIndex((b) => b.type === 'prose') }
  })
  for (const m of motifs) { files[`motif-${m}.svg`] = Buffer.from(motifSvg(m, accent, paper)); files[`motif-${m}-light.svg`] = Buffer.from(motifSvg(m, '#c9a45f', '#1d1a1a')) }
  files['motif-title.svg'] = Buffer.from(motifSvg(p.cover.motif, accent, paper)); files['fleuron.svg'] = Buffer.from(fleuronSvg(accent))
  files['book.json'] = Buffer.from(JSON.stringify({
    mode, w, h, compact: p.settings.pages === 'compact', design: p.settings.design, title: smart(p.matter.title || 'Untitled'), subtitle: smart(p.matter.subtitle), author: p.matter.author, description: p.matter.description, dedication: smart(p.matter.dedication), span: monthSpan(p.span.from, p.span.to), chapters,
    chapterLabels: Object.fromEntries(chapters.map((c, i) => [c.title, String(i + 1)])), timeline: p.matter.calendar.map((t) => ({ date: formatDate(t.date), title: smart(t.title) })), colophon: colophon(p),
    imprint: [`Text © ${new Date().getUTCFullYear()} ${p.matter.author || 'the author'}. The messages belong to the people who wrote them.`, 'Made privately with Epistle. Please ask everyone who appears in it before sharing this book.', 'Set in EB Garamond and Cormorant Garamond.'],
  }))
  const { pdf, n } = compile('book.typ', files, (c, d) => ({ pdf: c.pdf(d, { creationTimestamp: Math.floor(Date.now() / 1000) }), n: d.numOfPages as number }))
  if (mode === 'digital') return { pdf: await bind(pdf, p), pages: n }
  return { pdf: await boxes(pdf, true), pages: n + (n % 2) }
}
/** Covers go on after typesetting, so page numbers and left/right pages match the printed book exactly. */
async function bind(raw: Buffer, p: PressInput) {
  const doc = await PDFDocument.load(raw, { updateMetadata: false })
  for (const side of ['front', 'back'] as const) {
    const [pg] = await doc.copyPages(await PDFDocument.load(compile('covers.typ', coverFiles(p, side), (c, d) => c.pdf(d))), [0])
    if (side === 'front') doc.insertPage(0, pg!); else doc.addPage(pg!)
  }
  return Buffer.from(await doc.save())
}
/** Tell the printer where the finished page ends and where the bleed begins. */
async function boxes(raw: Buffer, even = false) {
  const doc = await PDFDocument.load(raw, { updateMetadata: false }), b = BLEED * 72
  if (even && doc.getPageCount() % 2) { const { width, height } = doc.getPage(0).getSize(); doc.addPage([width, height]) }
  for (const pg of doc.getPages()) { const { width, height } = pg.getSize(); pg.setBleedBox(0, 0, width, height); pg.setTrimBox(b, b, width - 2 * b, height - 2 * b) }
  return Buffer.from(await doc.save())
}
export const makeEpub = (p: PressInput, id: string) => epub(p, coverSvg(p), { fonts: join(home(), 'fonts') }, id)
