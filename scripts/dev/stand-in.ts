/**
 * A scripted model for trying Epistle without an AI key. It speaks Ollama's protocol and only knows
 * the invented Meera and Kabir chat in packages/story/test/fixtures. It makes no network requests.
 *   pnpm --filter @epistle/scripts exec tsx dev/stand-in.ts
 *   LLM_PROVIDER=ollama OLLAMA_URL=http://127.0.0.1:11500 pnpm dev
 */
import { createServer } from 'node:http'
import { STORY, withNumbers } from '../../packages/story/test/fixtures/story'

type P = ['prose', string, string[]] | ['excerpt', string[], string[]?] | ['break']
const CHAPTERS: { title: string; brief: string; mood: string; motif: string; memories: string[]; epigraph: string; p: P[] }[] = [
  { title: 'The Ugly Green One', brief: 'A forgotten umbrella starts a conversation.', mood: 'light and wry', motif: 'leaf', memories: ['A forgotten umbrella', 'The first bowl'], epigraph: '', p: [
    ['prose', 'It began with lost property. On 2 June 2023 Meera wrote to a man she knew from a pottery class to say that he had left something behind, and it was not the kind of message that asks to be kept.', ['left your umbrella']],
    ['excerpt', ['The green one?', 'very ugly green one', 'survived three monsoons', 'Survived is a strong word']],
    ['prose', 'He defended it. She did not concede. By the end of the evening he had thanked her by the only full name he had for her, which was Meera from pottery.', ['Thank you Meera from pottery']],
    ['break'],
    ['prose', 'The umbrella came home eight days later, and there was chai. They could not agree about the chai. They agreed, more or less, about the company.', ['Umbrella rescued', 'Terrible chai']],
    ['excerpt', ['Chai was terrible', 'Terrible chai', 'Theek hai umbrella man'], ['', '“Terrible chai, good company. All right?”', '“All right, umbrella man”']],
    ['prose', 'A week after that she sent him her first bowl. It leaned. He told her it had character, as his umbrella did, and she pointed out that with him everything was umbrella. She was not wrong.', ['My first bowl', 'It has character', 'Everything is umbrella']] ] },
  { title: 'Near the Canteen', brief: 'Her father’s operation, and a question asked twice.', mood: 'quiet, held', motif: 'rain', memories: ['The hospital'], epigraph: 'You actually came', p: [
    ['prose', 'Close to midnight on 8 July 2023 it was raining on both of them. He asked whether she was awake. She was listening to the rain.', ['Jaag rahi ho', 'Baarish ki awaaz']],
    ['excerpt', ['Papa ka operation', 'Main aa jaunga', 'have to', 'I know. Kaunsa'], ['“Papa’s operation is on Monday. I’m scared”', '“I’ll come to the hospital. Seriously. Which hospital?”', '', '“I know. Which hospital”']],
    ['prose', 'He asked the same question twice. Between the two askings she had offered him a way out, and he had read it, agreed that it was one, and not taken it.', ['Kaunsa hospital?', 'have to', 'I know. Kaunsa']],
    ['prose', 'On the Monday, at a quarter past nine, he was downstairs near the canteen. He had brought the umbrella too.', ['Neeche hoon']],
    ['excerpt', ['Operation ho gaya', 'Ab kuch kha lo', 'Thank you for today'], ['“The operation is done. Doctor said it went well”', '“Thank god. Now eat something”', '']],
    ['prose', 'She held his hand in the corridor until the doctor came.', ['Operation ho gaya']] ] },
  { title: 'Three Hours by Train', brief: 'A birthday, a job in another city, and a missing umbrella.', mood: 'tender', motif: 'train', memories: ['His birthday', 'The job in Pune', 'She has the umbrella', 'The train'], epigraph: 'Pune is far', p: [
    ['prose', 'She stayed up for his birthday. The wish arrived five seconds into 3 September 2023, and when he noticed, she treated it as the most ordinary thing in the world.', ['Happy birthday umbrella man', 'You stayed up', 'Obviously']],
    ['prose', 'In October he had news. The job was his, the city was Pune, and it would begin in January. Her congratulations took thirty-nine seconds. The rest took her a few minutes more.', ['Got the job', 'Congratulations', 'Pune is far']],
    ['excerpt', ['Three hours by train', 'far for bad chai']],
    ['break'],
    ['prose', 'On Christmas Eve he could not find his umbrella. She had it. She had had it, it turned out, for two months.', ['nahi mil rahi', 'I have it', 'Since you said Pune']],
    ['excerpt', ['Kya? Since when', 'Since you said Pune', 'Ab tumhe wapas'], ['“What? Since when”', '', '“Now you’ll have to come back”']],
    ['prose', 'The train left on the morning of 6 January 2024. She asked for one thing, which was a message when he arrived. He sent it, and said the sun was out, and that no umbrella was needed.', ['Train is moving', 'Pahunch ke', 'Pahunch gaya']] ] },
  { title: 'Laa Rahi Hoon', brief: 'Months of distance, and then rain.', mood: 'open, glad', motif: 'window', memories: ['The third bowl', 'Rain at the window'], epigraph: '', p: [
    ['prose', 'By March her bowls had stopped leaning. She sent him the third one, perfectly level. He missed the others.', ['Third bowl', 'miss the leaning ones']],
    ['prose', 'It was the nearest either of them had come to saying it, and they said it about pottery.', ['miss the leaning ones', 'Me too']],
    ['excerpt', ['Look out of your window', 'why', 'standing in it', 'KABIR', 'Ruko'], ['', '“It’s raining, why”', '', '', '“Wait. I’m bringing it. The ugly green one”']] ] },
]
const MEM: [string, string, string, number, string[], string[]][] = [
  ['A forgotten umbrella', 'Meera writes to Kabir about the umbrella he left at pottery class. He calls it a survivor. She disputes the word.', 'milestone', 9, ['left your umbrella', 'very ugly green one', 'survived three monsoons'], ['umbrella']],
  ['The first bowl', 'Meera sends a picture of her first bowl, which leans. Kabir says it has character.', 'shared_experience', 6, ['My first bowl', 'It has character'], ['pottery']],
  ['The hospital', 'Meera is afraid before her father’s operation. Kabir asks which hospital, twice, and comes.', 'emotional_turn', 10, ['Papa ka operation', 'Main aa jaunga', 'I know. Kaunsa', 'You actually came', 'Thank you for today'], ['care']],
  ['His birthday', 'Meera stays up to wish him at midnight and gives him a leaning bowl.', 'shared_experience', 7, ['Happy birthday umbrella man', 'You stayed up', 'leaning bowl'], ['pottery']],
  ['The job in Pune', 'Kabir gets a job three hours away by train.', 'milestone', 8, ['Got the job', 'Pune is far', 'far for bad chai'], ['distance']],
  ['She has the umbrella', 'Kabir cannot find his umbrella. Meera has kept it since he said Pune.', 'emotional_turn', 10, ['nahi mil rahi', 'Since you said Pune', 'Ab tumhe wapas'], ['umbrella', 'distance']],
  ['The train', 'Kabir leaves for Pune and messages when he arrives.', 'milestone', 7, ['Train is moving', 'Pahunch ke', 'Pahunch gaya'], ['distance']],
  ['The third bowl', 'Meera’s third bowl does not lean. Kabir misses the ones that did.', 'exchange', 6, ['Third bowl', 'miss the leaning ones', 'Me too'], ['pottery']],
  ['Rain at the window', 'Kabir stands outside her window in the rain without an umbrella.', 'emotional_turn', 10, ['Look out of your window', 'standing in it', 'Ruko'], ['umbrella']],
]
function reply(system: string, prompt: string, schema: { properties: Record<string, any> }) {
  const has = (k: string) => k in schema.properties
  const lines = [...prompt.matchAll(/^\[(\d+)(?:-\d+)?\] (.+)$/gm)].map((m) => ({ n: Number(m[1]), t: m[2]! })), find = (s: string) => lines.find((l) => l.t.includes(s))?.n ?? -1
  const ids = [...prompt.matchAll(/^(M\d+)\b(.*)$/gm)].map((m) => ({ id: m[1]!, t: m[2]! })), mem = (t: string) => ids.find((i) => i.t.includes(t))?.id ?? 'M0'
  const passages = (p: P[]) => p.map((x) => (x[0] === 'prose' ? { type: 'prose', text: x[1], messages: x[2].map(find), translations: [] } : x[0] === 'excerpt' ? { type: 'excerpt', text: '', messages: x[1].map(find), translations: x[1].flatMap((s, i) => (x[2]?.[i] ? [{ message: find(s), english: x[2][i] }] : [])) } : { type: 'break', text: '', messages: [], translations: [] }))
  if (has('memories')) return { memories: MEM.filter((m) => m[4].some((s) => find(s) >= 0)).map(([title, summary, kind, significance, ev, themes]) => ({ title, summary, kind, tone: 'warm', themes, people: [], significance, evidence: ev.map(find) })) }
  if (has('duplicates')) return { themes: [['The umbrella', 'It is lost, returned, kept and brought back.', ['A forgotten umbrella', 'She has the umbrella', 'Rain at the window']], ['Bowls that lean', 'Her pottery improves. He preferred it before.', ['The first bowl', 'His birthday', 'The third bowl']]].map(([name, description, m]) => ({ name, description, memories: (m as string[]).map(mem) })), jokes: [{ name: 'Umbrella man', explanation: 'What Meera calls Kabir, after the umbrella he left at pottery class.', memories: [mem('A forgotten umbrella')] }], phases: [{ name: 'Meeting', first: 'M1', last: 'M3', description: 'Pottery, chai and a hospital.' }], duplicates: [] }
  const front = { titles: [['The Ugly Green One', 'A true story, with weather'], ['Good Company', 'And terrible chai'], ['Bowls That Lean', 'A story in clay and rain'], ['Three Hours by Train', 'What the distance kept'], ['Umbrella Man', 'From a year of messages']].map(([title, subtitle]) => ({ title, subtitle })), dedications: ['For everyone who left something behind on purpose.', 'For Meera, from pottery.', 'For the third monsoon.'], openings: ['Some stories begin with a look across a room. This one began with lost property.', 'There was an umbrella, and it was very ugly, and nobody has ever disputed the second part.', 'If he had remembered his umbrella, there would be no book.'], description: 'A man leaves an ugly green umbrella at a pottery class. A woman writes to tell him so. Over a year of messages there are bowls that lean, chai that nobody will defend, a hospital, a train to Pune, and the question of who has had the umbrella all this time.', arc: 'Lost property becomes a joke, the joke becomes a habit, and the habit becomes a reason to come back.' }
  if (has('chapters')) return { ...front, chapters: CHAPTERS.map((c, i) => ({ title: STORY[i]!.title, brief: c.brief, mood: c.mood, motif: c.motif, memories: c.memories.map(mem), epigraph: c.epigraph ? String(find(c.epigraph)) : '' })) }
  if (has('dedications')) return { ...front, titles: front.titles.map((t) => ({ ...t, subtitle: `${t.subtitle}, again` })) }
  if (has('verdicts')) return { verdicts: [...prompt.split('PARAGRAPHS')[1]!.matchAll(/^(\d+)\. (.*)$/gm)].map((m) => { const bad = /held (?:his|her) hand/.test(m[2]!); return { passage: Number(m[1]), verdict: bad ? 'unsupported' : m[2]!.includes('nearest either') ? 'reflection' : 'supported', problem: bad ? 'No message mentions a corridor or holding hands.' : '', rewrite: '' } }) }
  if (has('titles')) return { titles: ['A Way Out, Declined', 'Which Hospital', 'Quarter Past Nine', 'You Actually Came'] }
  // The storybook. One line is invented on purpose, so that the editor has something to flag.
  if (has('story')) {
    const i = Math.max(0, STORY.findIndex((x) => prompt.includes(`"${x.title}"`) && /THIS CHAPTER\nNumber \d+ of \d+, "(.+?)"/.exec(prompt)?.[1] === x.title)), told = withNumbers(STORY[i]!.text, find)
    return prompt.includes('<<REWRITE>>') ? { story: `“You left your umbrella,”[${find('left your umbrella')}] said Meera, and that was how it began.`, summary: '' } : { story: i === 1 ? `${told}\n\nHe held her hand in the corridor until the doctor came. {${find('Operation ho gaya')}}` : told, summary: STORY[i]!.brief }
  }
  if (has('summary')) { const t = /THIS CHAPTER\nNumber \d+ of \d+, "(.+?)"/.exec(prompt)?.[1], c = CHAPTERS[STORY.findIndex((x) => x.title === t)] ?? CHAPTERS[0]!; return { passages: passages(c.p), summary: c.brief, epigraph_english: '' } }
  if (has('passages')) return { passages: [{ type: 'prose', text: 'A rewritten passage, shorter than before, and resting on the same messages.', messages: lines.slice(0, 2).map((l) => l.n), translations: [] }] }
  throw new Error(`no script for ${Object.keys(schema.properties)}`)
}
createServer((q, s) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => setTimeout(() => {
  try { const r = JSON.parse(b), out = JSON.stringify(reply(r.messages[0].content, r.messages[1].content, r.format)); console.log(Object.keys(r.format.properties).join(','), b.length, '→', out.length); s.setHeader('content-type', 'application/json').end(JSON.stringify({ message: { content: out }, done_reason: 'stop', prompt_eval_count: Math.round(b.length / 4), eval_count: Math.round(out.length / 4) })) } catch (e) { console.error(e); s.writeHead(500).end() }
}, 700)) }).listen(11500, '127.0.0.1', () => console.log('Scripted model on 127.0.0.1:11500'))
