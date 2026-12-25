import type { Msg } from '@epistle/server'
import { parseChat } from '@epistle/whatsapp'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { isProse, marked, namedSpeakers, nameSpeakers, onlySpeech, readStory, storyBlocks, storyFindings, voices, type Voice } from '../src/index'
import { STORY, withNumbers } from './fixtures/story'

const cast: Voice[] = [{ id: 'a', name: 'Meera', also: [] }, { id: 'b', name: 'Kabir', also: [] }]
const msg = (seq: number, personId: string, text: string): Msg => ({ seq, at: `2023-07-08T23:${10 + seq}:00`, personId, text, kind: 'text', attachment: null, mediaId: null, omitted: false, edited: false, uncertain: false })
const chat = [msg(1, 'b', 'Jaag rahi ho?'), msg(2, 'a', 'Haan. Baarish ki awaaz sun rahi hoon'), msg(3, 'a', 'Papa ka operation hai Monday ko. Dar lag raha hai'), msg(4, 'b', 'Main aa jaunga hospital. Kaunsa hospital?'), msg(5, 'a', '')]
const page = (t: string) => storyBlocks(t, chat, cast).filter(isProse), wrong = (t: string) => storyFindings(page(t)[0]!, chat, '', cast)

it('reads a page of story and takes the marks out', () => {
  const p = readStory('# Rain\n\nIt was late. {1}\n“Are you awake?”[1] asked Kabir.\n\n“I am,”[2] said Meera. “I’m listening to the rain.”\n\n***\n***\n\n“Papa has his operation on Monday [3]”, said Meera. {3–4}\n\n***', cast)
  expect(p.map((x) => x.text)).toEqual(['It was late.', '“Are you awake?” asked Kabir.', '“I am,” said Meera. “I’m listening to the rain.”', '', '“Papa has his operation on Monday,” said Meera.'])
  expect(p.map((x) => x.sources)).toEqual([[1], [1], [2], [], [3, 4]])
  expect(p[2]!.speech).toEqual([{ said: 'I am,', seqs: [2] }, { said: 'I’m listening to the rain.', seqs: [2] }])
  expect(marked(p[1]!, () => 'Kabir')).toBe('“Are you awake?”[1 Kabir] asked Kabir.'); expect(readStory(marked(p[1]!, () => 'Kabir'))[0]).toEqual(p[1])
})
it('mends the punctuation of speech', () => {
  expect(readStory('“I’m awake.”[2] said Meera.\n“Kabir!!!”[2] she said. “Go.”[2]\n“I’ll come.”[4] Kabir told her.\n“I’m awake.”[2] Kabir was too.', cast).map((x) => x.text)).toEqual(['“I’m awake,” said Meera.', '“Kabir!” she said. “Go.”', '“I’ll come,” Kabir told her.', '“I’m awake.” Kabir was too.'])
})
it('turns the lines of a play into speech', () => {
  expect(readStory('Meera: I’m awake. [2]\nKabir: "Which hospital?"[4]', cast).map((x) => [x.text, x.sources])).toEqual([['“I’m awake,” said Meera.', [2]], ['“Which hospital?” said Kabir.', [4]]])
})
it('accepts a true line in English', () => {
  for (const t of ['“Are you awake?”[1] asked Kabir.', '“I’m scared,”[3] said Meera. “Papa’s operation is on Monday.”[3]', 'Kabir asked, “Which hospital?”[4]', '“I’ll come to the hospital,”[4] he said.', 'It was late. {1}']) expect(wrong(t), t).toEqual([])
})
it('lets one number stand for messages sent in one run', () => {
  const run = [msg(7, 'a', 'KABIR'), msg(8, 'a', 'Ruko'), msg(9, 'a', 'Laa rahi hoon. The ugly green one'), msg(10, 'b', 'Haan')], b = storyBlocks('“Kabir! Wait there. I’m bringing it, the ugly green one,”[7] said Meera.', run, cast).filter(isProse)[0]!
  expect(b.sources).toEqual([7, 8, 9]); expect(storyFindings(b, run, '', cast)).toEqual([])
})
it('catches a line nobody sent, or sent by somebody else', () => {
  expect(wrong('“I love you,” said Meera.')[0]).toMatch(/not tied/); expect(wrong('“I love you,”[99] said Meera.')[0]).toMatch(/not tied/)
  expect(wrong('“Are you awake?”[1] asked Meera.')[0]).toMatch(/Meera is given a line that Kabir sent/)
  expect(wrong('Kabir said quietly, “I’m scared.”[3]')[0]).toMatch(/Kabir is given/)
  expect(wrong('“Are you awake?”[1] “I am.”[2]')[0]).toMatch(/to one speaker/); expect(wrong('“Look at this.”[5]')[0]).toMatch(/no words in it/)
  expect(wrong(`“${'I have been thinking about you all night and all day '.repeat(3)}”[1] said Kabir.`)[0]).toMatch(/much more/)
  expect(wrong('“Papa ka operation hai Monday ko,”[3] said Meera.')[0]).toMatch(/still in Hindi/); expect(wrong('“Haan, yaar,”[2] said Meera. “I’m awake.”[2]')).toEqual([])
  expect(wrong(`${'The silence that followed was not empty at all. '.repeat(4)}`)[0]).toMatch(/rests on no message/)
  expect(wrong('Meera turned from her desk, and her eyes were wet. {3}')[0]).toMatch(/“desk”, “eyes”/); expect(storyFindings(page('She laughed. {2}')[0]!, [...chat, msg(6, 'b', 'You are laughing')], '', cast)).toEqual([]); expect(storyFindings(page('She laughed. {2}')[0]!, [...chat, msg(6, 'a', '😂😂')], '', cast)).toEqual([])
  // The next sentence may be about the other person.
  expect(wrong('“Are you awake?”[1] Meera had been awake for an hour. {2}')).toEqual([])
})
it('knows the narrator as I', () => {
  const v = voices({ people: [{ id: 'a', alias: 'Meera', isSelf: false }, { id: 'b', alias: 'Kabir', isSelf: true }], settings: { perspective: 'first', narratorId: null } } as any)
  expect(namedSpeakers('“Are you awake?” I asked.', v).map((x) => x.id)).toEqual(['b']); expect(storyFindings(page('“I’m scared,”[3] I said.')[0]!, chat, '', v)[0]).toMatch(/Kabir is given/)
})
it('passes a whole story that is told truly, and leaves its words alone', () => {
  const all = parseChat(readFileSync(new URL('./fixtures/chat.txt', import.meta.url), 'utf8')).messages.map((m, i): Msg => ({ ...msg(i, m.sender === 'Kabir' ? 'b' : 'a', m.text), at: m.at, kind: m.kind }))
  const find = (w: string) => all.findIndex((m) => `${m.personId === 'b' ? 'Kabir' : 'Meera'}: ${m.text}`.includes(w))
  for (const c of STORY) {
    expect([...c.text.matchAll(/\[\[(.+?)\]\]|\{\{(.+?)\}\}/g)].map((m) => m[1] ?? m[2]!).filter((w) => find(w) < 0)).toEqual([])
    const blocks = storyBlocks(withNumbers(c.text, find), all, cast)
    for (const b of blocks.filter(isProse)) expect(storyFindings(b, all, '', cast), b.text).toEqual([])
    expect(nameSpeakers(blocks, all, cast)).toEqual(blocks)
  }
})
it('names a speaker wherever a reader would guess wrong', () => {
  const say = (t: string) => nameSpeakers(storyBlocks(t, chat, cast), chat, cast).flatMap((b) => (isProse(b) ? [b.text] : []))
  expect(say('“Are you awake?”[1] asked Kabir.\n\n“I am.”[2]\n\n“I’m scared.”[3]\n\n“Which hospital?”[4]')).toEqual(['“Are you awake?” asked Kabir.', '“I am.”', '“I’m scared,” said Meera.', '“Which hospital?”'])
  expect(say('Meera held out for an hour. {2}\n\n“I’m scared.”[3]')[1]).toBe('“I’m scared.”'); expect(say('An hour went by. {2}\n\n“I’m scared”[3]')[1]).toBe('“I’m scared,” said Meera.')
})
it('keeps a true line when only the telling around it was invented', () => {
  const b = page('“I’m scared,”[3] said Meera, and she wiped her eyes.')[0]!
  expect(onlySpeech(b, ['she wiped her eyes'], chat, '', cast)?.text).toBe('“I’m scared.”'); expect(onlySpeech(b, ['I’m scared'], chat, '', cast)).toBeNull(); expect(onlySpeech(page('It rained. {2}')[0]!, ['rained'], chat, '', cast)).toBeNull()
})
