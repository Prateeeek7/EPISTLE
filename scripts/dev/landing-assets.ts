// Typesets the fictional sample shown on the landing page. Usage: tsx landing-assets.ts <outdir>
import { ChapterBody, CoverSpec, Matter, StorySettings, type Design } from '@epistle/domain'
import { bookPdf, coverSvg, type PressInput } from '@epistle/press'
import type { Msg } from '@epistle/server'
import { storyBlocks } from '@epistle/story'
import { parseChat } from '@epistle/whatsapp'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { STORY, withNumbers } from '../../packages/story/test/fixtures/story'
const out = process.argv[2]!; mkdirSync(out, { recursive: true })
const chat = parseChat(readFileSync('packages/story/test/fixtures/chat.txt', 'utf8'))
const people = [{ id: 'Meera Rao', name: 'Meera', also: [] }, { id: 'Kabir', name: 'Kabir', also: [] }], msgs = chat.messages.map((m, i) => ({ seq: i, at: m.at, personId: m.sender, text: m.text, kind: m.kind }) as Msg)
const find = (w: string) => chat.messages.findIndex((m) => `${m.sender}: ${m.text}`.includes(w))
const chapters = STORY.map((c) => ({ body: ChapterBody.parse({ title: c.title, motif: c.motif, blocks: storyBlocks(withNumbers(c.text, find), msgs, people) }) }))
const input = (design: Design, layout: CoverSpec['layout'], palette: CoverSpec['palette'], title: string, subtitle: string, author: string, motif: string): PressInput => ({ settings: StorySettings.parse({ design }), cover: CoverSpec.parse({ layout, palette, motif, face: design === 'hardcover' ? 'oldstandard' : 'garamond' }), total: chat.messages.length, matter: Matter.parse({ title, subtitle, author, description: 'x' }), chapters, messages: new Map(chat.messages.map((m, i) => [i, { seq: i, at: m.at, kind: m.kind, text: m.text, who: (m.sender ?? 'WhatsApp').split(' ')[0]!, side: m.sender === 'Kabir' ? 1 : 0, omitted: m.omitted }])), photo: () => undefined, missing: { omitted: 1, deleted: 1 }, span: { from: chat.messages[0]!.at, to: chat.messages.at(-1)!.at } })
const covers = [['classic', 'frame', 'burgundy', 'The Ugly Green One', 'An umbrella, a leaning bowl, and three monsoons', 'Meera & Kabir', 'rain'], ['minimal', 'typographic', 'ivory', 'Reached Home', 'Eleven years of telling Amma', 'Ananya Iyer', 'window'], ['scrapbook', 'label', 'forest', 'Back Bench', 'Four friends, one group, no plans that worked', 'The Back Bench', 'cup'], ['cinematic', 'plate', 'charcoal', 'Three Hours by Train', 'A year between two cities', 'Kabir', 'train'], ['hardcover', 'plate', 'rosewood', 'Tell Me When You Land', 'Letters from my father', 'Sana Qureshi', 'bird']] as const
for (const [d, l, p, t, s, a, m] of covers) writeFileSync(`${out}/cover-${d}.svg`, coverSvg(input(d, l, p, t, s, a, m)))
writeFileSync(`${out}/sample.pdf`, (await bookPdf(input(...covers[0]), 'digital')).pdf)
