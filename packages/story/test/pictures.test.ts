import { ChapterBody, choosePictures, DRAWINGS, followPage, MAX_PICTURES, MOTIFS, picturesIn, placePictures, suggestDrawings, type Block } from '@epistle/domain'
import { DRAWN, motifSvg } from '@epistle/press/motifs'
import { expect, it } from 'vitest'
import { mendThread, openingDrawings, renderScenes, sameMoment, sittings } from '../src/index'

const prose = (id: string, text: string, ...sources: number[]): Block => ({ id, type: 'prose', speech: [], text, sources, check: { status: 'supported', note: '' } })
const page = [prose('a', 'They began to talk.', 10), prose('b', 'She asked for *chai* again.', 40), prose('c', 'Three days went by.', 80), prose('d', 'He came.', 120)]
const info = { seq: (id: string) => ({ early: 12, late: 119, late2: 121 })[id] ?? null, caption: (id: string) => `sent ${id}` }
const order = (b: Block[]) => b.map((x) => (x.type === 'photo' ? x.mediaIds.join('+') : x.type === 'illustration' ? x.motif : x.id))

it('has sixty drawings, each with a picture behind it', () => {
  expect(DRAWINGS).toHaveLength(60); expect(new Set(DRAWINGS.map((d) => d.id)).size).toBe(60)
  expect(DRAWINGS.map((d) => d.id).sort()).toEqual([...DRAWN].sort()); for (const m of MOTIFS) expect(DRAWN).toContain(m)
  for (const d of DRAWN) { const s = motifSvg(d, '#111111', '#fbf6ec'); expect(s).not.toMatch(/NaN|undefined|currentColor|var\(/); expect(new Set([...s.matchAll(/id="([^"]+)"/g)].map((m) => m[1])).size).toBe([...s.matchAll(/id="/g)].length) }
})
it('suggests drawings from what was said, in either language', () => {
  expect(suggestDrawings('Chai pe milte hain. Baarish ho rahi hai, chhata lana. chai!')).toEqual(['cup', 'rain', 'umbrella']); expect(suggestDrawings('nothing here')).toEqual([])
})
it('opens every chapter with a different drawing', () => {
  expect(openingDrawings([{ motif: 'letter', text: '' }, { motif: 'letter', text: 'her guitar, and chai' }, { motif: 'rain', text: '' }, { motif: 'letter', text: '' }])).toEqual(['letter', 'cup', 'rain', 'moon'])
})
it('puts photographs beside their messages and drawings beside their words', () => {
  const out = placePictures(page, [{ kind: 'photo', ref: 'late' }, { kind: 'photo', ref: 'early' }, { kind: 'drawing', ref: 'cup' }, { kind: 'photo', ref: 'late2' }], info)
  expect(order(out)).toEqual(['a', 'early', 'b', 'cup', 'c', 'd', 'late+late2']); expect(out[1]).toMatchObject({ caption: 'sent early', layout: 'inset' }); expect(out.at(-1)).toMatchObject({ layout: 'collage' })
  const many = placePictures(page, ['kite', 'cat', 'sea'].map((ref) => ({ kind: 'drawing' as const, ref })), info); expect(many).toHaveLength(7); expect(many[0]!.type).toBe('prose')
  expect(placePictures([], [{ kind: 'drawing', ref: 'cup' }], info)).toEqual([])
})
it('changes only the pictures that changed', () => {
  const one = choosePictures(ChapterBody.parse({ title: 'T', blocks: page }), [{ kind: 'photo', ref: 'late' }, { kind: 'photo', ref: 'late2' }, { kind: 'drawing', ref: 'cup' }], info)
  const moved = { ...one, blocks: [one.blocks.at(-1)!, ...one.blocks.slice(0, -1)] }
  const two = choosePictures(moved, [{ kind: 'photo', ref: 'late' }, { kind: 'drawing', ref: 'moon' }], info)
  expect(two.blocks[0]).toMatchObject({ type: 'photo', mediaIds: ['late'], layout: 'inset' }); expect(order(two.blocks)).not.toContain('cup'); expect(order(two.blocks)).toContain('moon'); expect(two.blocks.filter((b) => b.type === 'prose')).toEqual(page)
  expect(followPage({ ...two, blocks: two.blocks.slice(1) }).pictures).toEqual([{ kind: 'drawing', ref: 'moon' }]); expect(picturesIn(two.blocks)).toHaveLength(2)
  expect(choosePictures(ChapterBody.parse({ title: 'T' }), DRAWINGS.map((d) => ({ kind: 'drawing' as const, ref: d.id })), info).pictures).toHaveLength(MAX_PICTURES)
})

const people = [{ id: 'a', alias: 'Meera' }, { id: 'b', alias: 'Kabir' }] as any
const say = (seq: number, at: string, personId: string, text: string, kind = 'text') => ({ seq, at, personId, text, kind, omitted: false, uncertain: false }) as any
const chat = [say(1, '2023-07-08T23:48:00', 'b', 'Jaag rahi ho?'), say(2, '2023-07-08T23:48:30', 'b', 'sun'), say(3, '2023-07-08T23:49:00', 'b', 'Meera'), say(4, '2023-07-09T00:20:00', 'a', 'Haan'), say(5, '2023-07-09T00:21:00', 'a', '', 'image'), say(6, '2023-07-11T09:15:00', 'b', 'Neeche hoon')]
it('turns a log into scenes: runs joined, waits and gaps written out', () => {
  expect(sittings(chat).map((s) => s.map((m) => m.seq))).toEqual([[1, 2, 3, 4, 5], [6]]); const t = renderScenes(chat, people)
  expect(t).toContain('Jaag rahi ho? / sun / Meera'); expect(t).toMatch(/^\[1-3\] /m); expect(t).toContain('(31 minutes pass)'); expect(t).toMatch(/^\[5\] .*photo/m); expect(t).toMatch(/\(2 days later, Tuesday .*morning; Kabir writes first\)/)
  expect(sameMoment(chat[4], chat[0])).toBe(true); expect(sameMoment(chat[4], chat[5])).toBe(false); expect(sameMoment(chat[5], undefined)).toBe(false)
  for (const m of chat) if (m.text) expect(t).toContain(m.text)
})
it('keeps only beats that stand on real messages, and never loses an important memory', () => {
  const beat = (happens: string, ...messages: number[]) => ({ happens, link: '', messages }), mem = (summary: string, significance: number, ...seqs: number[]) => ({ summary, significance, seqs, byUser: false }) as any
  const t = mendThread({ pull: 'p', returns: '', open: '', beats: [beat('second', 6, 6, 99), beat('invented', 500), beat('first', 1)] }, [mem('passed over', 8, 4), mem('small', 3, 5)], (q) => q <= 6, true)
  expect(t.beats.map((b) => [b.happens, b.messages])).toEqual([['first', [1]], ['passed over', [4]], ['second', [6]]])
})
