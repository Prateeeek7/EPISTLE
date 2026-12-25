import { ChapterBody, CoverSpec, DESIGNS, MOTIFS, StorySettings, type Design } from '@epistle/domain'
import JSZip from 'jszip'
import { mkdirSync, writeFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { bookPdf, colophon, coverSvg, coverWrapPdf, makeEpub, preflight, spineInches, toRuns, type PressInput, type PressPhoto } from '../src/index'

const OUT = process.env.PRESS_OUT
const save = (n: string, b: Buffer | string) => { if (OUT) { mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/${n}`, b) } }
const photos = new Map<string, PressPhoto>()
beforeAll(async () => { for (const [id, c, w, h] of [['a', '#8a6f5a', 900, 1200], ['b', '#5b6a70', 1200, 800]] as const) photos.set(id, { ext: 'jpg', bytes: await sharp({ create: { width: w, height: h, channels: 3, background: c } }).jpeg().toBuffer() }) })
const L = 'The first message was about an umbrella, and nothing in it suggested that it would be the first of anything. She had found the thing under a bench, *still wet*, and had asked around until someone knew whose it was. He answered nine minutes later. It reads now like a small joke that neither of them knew they were beginning, and perhaps that is the only honest way to begin.'
const msg = (seq: number, who: string, side: number, text: string, kind = 'text', at = '2023-06-02T19:12:04') => [seq, { seq, at, kind, text, who, side, omitted: kind === 'image' }] as const
export const sample = (design: Design, layout: CoverSpec['layout'] = 'frame', palette: CoverSpec['palette'] = 'burgundy'): PressInput => ({
  settings: StorySettings.parse({ design }), cover: CoverSpec.parse({ layout, palette, motif: 'rain', mediaId: layout === 'photograph' ? 'a' : null }), total: 1204,
  matter: { titles: [], title: 'The Ugly Green One', subtitle: 'An umbrella, a leaning bowl, and three monsoons', author: 'Meera & Kabir', dedications: [], dedication: 'For everyone who has ever kept\nsomething that was not theirs to keep.', openings: [], opening: '', description: 'It begins with a forgotten umbrella. '.repeat(9), arc: '', calendar: [{ date: '2023-06-02', title: 'A message about an umbrella' }, { date: '2023-07-10', title: 'The operation' }] },
  messages: new Map([msg(1, 'Meera', 0, 'Hi, this is Meera from the pottery class. You left your umbrella ☂️'), msg(2, 'Kabir', 1, 'Oh no. The green one?'), msg(3, 'Meera', 0, 'Papa ka operation hai Monday ko. Dar lag raha hai'), msg(4, 'Kabir', 1, '', 'image'), msg(5, 'Meera', 0, 'सब ठीक हो जाएगा'), msg(6, 'Meera', 0, '#set page(fill: red) $x$ @ref <a> & "q"', 'text', '2023-07-01T10:00:00')]),
  chapters: ['The Bench', 'Monday, Near the Canteen'].map((title, i) => ({ body: ChapterBody.parse({ title, motif: MOTIFS[i * 2 + 2], epigraphSeq: 3, epigraphGloss: 'Papa’s operation is on Monday. I am scared', from: '2023-06-02T19:12:04', to: '2023-07-10T00:00:00', openingMediaId: null, blocks: [
    { id: '1', type: 'prose', text: L, sources: [1] }, { id: '2', type: 'prose', text: L.slice(0, 200) }, { id: '3', type: 'excerpt', seqs: [1, 2, 3, 4, 5, 6], glosses: { 3: 'Papa’s operation is on Monday. I’m scared' } }, { id: '4', type: 'prose', text: L.repeat(3) }, { id: 'p', type: 'photo', mediaIds: i ? ['b', 'a'] : ['b'], layout: i ? 'collage' : 'inset', caption: '17 June 2023 · My first bowl. It leans' },
    { id: '5', type: 'break' }, { id: '6', type: 'prose', text: L.repeat(2) }, { id: '7', type: 'date', at: '2023-07-10', label: 'The operation' }, { id: '8', type: 'prose', text: L }, { id: '9', type: 'note', text: 'I still have it, you know.', author: 'M.' }, { id: '10', type: 'illustration', motif: 'cup' }, ...(i ? [{ id: '11', type: 'photo', mediaIds: ['a'], layout: 'full', caption: 'Rain' }] : [])] }) })),
  photo: (id) => photos.get(id), missing: { omitted: 3, deleted: 1 }, span: { from: '2023-06-02T19:12:04', to: '2024-06-15T00:00:00' },
})

// The first compile loads every font.
vi.setConfig({ testTimeout: 30_000 })

/** The same people in a storybook: spoken lines, no printed messages. */
const story = (design: Design): PressInput => {
  const p = sample(design), say = (id: string, text: string, seq: number) => ({ id, type: 'prose', text, sources: [seq], speech: [{ said: text, seqs: [seq] }] })
  return { ...p, settings: { ...p.settings, pages: 'compact' }, matter: { ...p.matter, calendar: [] }, chapters: p.chapters.map(({ body }, i) => ({ body: ChapterBody.parse({ ...body, epigraphSeq: null, blocks: body.blocks.flatMap((b): object[] => (b.type === 'excerpt' ? [say('q1', '“You left your umbrella,” said Meera.', 1), say('q2', '“Oh no,” said Kabir. “The green one?”', 2), say('q3', '“The very ugly green one.”', 3)] : b.type === 'date' || b.type === 'note' ? [] : [b])).slice(0, i ? 99 : 6) }) })) }
}
describe.each(DESIGNS)('%s', (design) => {
  it('sets a story on compact pages, with none left over', async () => {
    const digital = await bookPdf(story(design), 'digital'), print = await bookPdf(story(design), 'print'), roomy = await bookPdf({ ...story(design), settings: { ...story(design).settings, pages: 'spacious' } }, 'digital')
    save(`${design}-story.pdf`, digital.pdf); save(`${design}-story-print.pdf`, print.pdf)
    expect(digital.pages).toBeLessThan(roomy.pages - 5); expect((await PDFDocument.load(digital.pdf)).getPageCount()).toBe(digital.pages + 2)
    const p = await PDFDocument.load(print.pdf); expect(p.getPageCount() % 2).toBe(0); expect(p.getPageCount()).toBe(print.pages)
  })
  it('typesets a digital and a print book', async () => {
    const roomy = { ...sample(design), settings: { ...sample(design).settings, pages: 'spacious' as const } }, digital = await bookPdf(roomy, 'digital'), print = await bookPdf(roomy, 'print')
    save(`${design}.pdf`, digital.pdf); save(`${design}-print.pdf`, print.pdf)
    const d = await PDFDocument.load(digital.pdf), p = await PDFDocument.load(print.pdf)
    expect(d.getPage(3).getSize()).toEqual({ width: 396, height: 612 })
    expect(p.getPage(3).getSize()).toEqual({ width: 414, height: 630 }); expect(p.getPage(3).getTrimBox()).toEqual({ x: 9, y: 9, width: 396, height: 612 })
    expect(p.getPageCount() % 2).toBe(0); expect(p.getPageCount()).toBe(print.pages); expect(d.getPageCount()).toBe(print.pages + 2)
  })
})
it('draws every cover layout and a wrap with the right spine', async () => {
  for (const [l, pal] of [['frame', 'burgundy'], ['plate', 'ivory'], ['photograph', 'charcoal'], ['typographic', 'forest'], ['label', 'dusk']] as const) { const s = coverSvg(sample('classic', l, pal)); expect(s).toContain('<svg'); save(`cover-${l}.svg`, s) }
  const w = await coverWrapPdf(sample('classic'), 200), pg = (await PDFDocument.load(w)).getPage(0); save('wrap.pdf', w)
  expect(pg.getSize().width).toBeCloseTo((11 + spineInches(200) + 0.25) * 72, 1)
})
it('builds an EPUB that quotes hostile text safely', async () => {
  const b = await makeEpub(sample('classic'), 'e0b3c1de-0000-4000-8000-000000000000'); save('book.epub', b)
  const z = await JSZip.loadAsync(b), opf = await z.file('OEBPS/book.opf')!.async('string'), ch = await z.file('OEBPS/chapter-1.xhtml')!.async('string')
  expect(Object.keys(z.files)[0]).toBe('mimetype'); expect(ch).toContain('&lt;a&gt; &amp; &quot;q&quot;')
  for (const m of opf.matchAll(/href="([^"]+)"/g)) expect(z.file(`OEBPS/${m[1]}`), m[1]).toBeTruthy()
})
it('says where the spoken lines come from', () => {
  const t = colophon(story('classic')).join(' '); expect(t).toMatch(/true story/); expect(t).toMatch(/put into English/); expect(t).not.toMatch(/set apart/); expect(colophon(sample('classic')).join(' ')).toMatch(/set apart/)
})
it('marks italics and warns about letters it cannot print', () => {
  expect(toRuns('a *b* c')).toEqual([{ t: 'a ', i: false }, { t: 'b', i: true }, { t: ' c', i: false }])
  const p = sample('classic'); p.messages.get(1)!.text = 'வணக்கம்'
  expect(preflight(p)[0]).toMatch(/cannot print/)
})
