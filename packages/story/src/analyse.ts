import { formatDate, type Insights } from '@epistle/domain'
import type { Msg, Person } from '@epistle/server'

const STOP = new Set(`a an the and or but if so to of in on at for with from by is are was were be been am i you he she it we they me him her us them my your his its our their this that these those not no yes ok okay do did does have has had will would can could just what when where how why who which there here then than too very also up out about as get got go going im i'm dont don't its it's u ur r n lol haha hai hain ho hu hun tha thi the ka ki ke ko se me mein mai main tu tum aap hum wo woh ye yeh kya kyu kyun nahi nhi na haan han hmm toh to bhi hi aur ya par pe kar karo karna raha rahi rahe gaya gayi ab abhi kuch koi sab bas acha accha theek thik mera meri tera teri ek jo jab tab fir phir le lo de do hoga hogi`.split(/\s+/))
const words = (t: string) => t.toLowerCase().normalize('NFC').replace(/https?:\/\/\S+/g, ' ').match(/[\p{L}\p{M}\p{N}'’]+/gu) ?? []
const EMOJI = /\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier}|\u200d\p{Extended_Pictographic})*/gu
const ms = (at: string) => Date.parse(`${at}Z`)
const DAY = 864e5

const DATES: [RegExp, string][] = [
  [/\b(happy|hbd)\s*(wala\s*)?(b'?day|birthday|budday|bday)|janam\s?din|\bhbd\b/i, 'Birthday wishes'],
  [/happy\s+(\w+\s+)?anniversary/i, 'Anniversary wishes'], [/happy\s+new\s+year|naya\s+saal/i, 'New Year'],
  [/happy\s+valentine/i, 'Valentine’s Day'], [/(happy|shubh)\s+(diwali|deepawali|deepavali)/i, 'Diwali'], [/happy\s+holi\b/i, 'Holi'],
  [/eid\s+mubarak/i, 'Eid'], [/(merry|happy)\s+(christmas|xmas)/i, 'Christmas'], [/raksha\s*bandhan|happy\s+rakhi/i, 'Raksha Bandhan'],
  [/\b(congratulations|congrats|mubarak ho)\b/i, 'Congratulations'],
]
const LOVE = /\b(i\s+love\s+(you|u)|love\s+(you|u)|ily|pyaa?r\s+(karta|karti|hai|ho)|मैं\s+तुमसे\s+प्यार)\b/i

const tops = (m: Map<string, number>, n: number, min: number) => [...m].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).slice(0, n).map(([text, count]) => ({ text, count }))

/** Whose birthday falls when, worked out from who sends the wishes. Models often mistake the sender for the one being wished. */
export function birthdays(messages: Msg[], people: Person[]): { name: string; from: string; day: string; years: string[] }[] {
  if (people.length !== 2) return []
  const found = new Map<string, { to: Person; by: Person; day: string; years: Set<string> }>(), wished = new Set<string>()
  for (const m of messages) {
    if (m.kind !== 'text' || !m.personId || !DATES[0]![0].test(m.text)) continue
    // A wish sent just before midnight is meant for the next day.
    const date = new Date(ms(m.at) + (Number(m.at.slice(11, 13)) >= 23 ? 36e5 : 0)).toISOString().slice(0, 10)
    if (wished.has(date)) continue
    wished.add(date)
    const by = people.find((p) => p.id === m.personId), to = people.find((p) => p.id !== m.personId)
    if (!by || !to) continue
    const k = `${date.slice(5)}|${to.id}`, e = found.get(k) ?? { to, by, day: date, years: new Set<string>() }
    e.years.add(date.slice(0, 4)); found.set(k, e)
  }
  // The same day in two different years is a birthday; a single wish might be for anyone.
  return people.flatMap((p) => {
    const best = [...found.values()].filter((e) => e.to.id === p.id && e.years.size > 1).sort((a, b) => b.years.size - a.years.size)[0]
    return best ? [{ name: p.alias, from: best.by.alias, day: formatDate(best.day).replace(/ \d{4}$/, ''), years: [...best.years].sort() }] : []
  })
}
type Birthday = { name: string; day: string }
const dayOf = (iso: string, shift = 0) => formatDate(new Date(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + shift * 864e5).toISOString()).replace(/ \d{4}$/, '')
/**
 * "Meera's birthday message" can mean the one she wrote or the one she received, and models mix the two up.
 * Where a text names the wrong person's birthday for its date, the name is put right.
 */
export function rightBirthdays(text: string, from: string | null, to: string | null, known: Birthday[]): string {
  if (known.length !== 2 || !from || !/birthday/i.test(text)) return text
  const [a, b] = known as [Birthday, Birthday], span = new Set<string>()
  for (let t = Date.parse(`${from.slice(0, 10)}T00:00:00Z`), end = Date.parse(`${(to ?? from).slice(0, 10)}T00:00:00Z`), n = 0; t <= end && n < 367; t += 864e5, n++) span.add(dayOf(new Date(t).toISOString()))
  if (to === null || from.slice(0, 10) === to.slice(0, 10)) span.add(dayOf(from, 1))
  return text.split(/(?<=[.!?])\s+(?=[\p{Lu}])|(?<=\n)/u).map((s) => {
    const says = (x: Birthday) => { const [d, m] = x.day.split(' ') as [string, string]; return new RegExp(`\\b(?:${d}(?:st|nd|rd|th)?(?:[–-]\\d+)?\\s+${m.slice(0, 3)}|${m.slice(0, 3)}[a-z]*\\s+${d}\\b)`, 'i').test(s) }
    const here = says(a) !== says(b) ? (says(a) ? a : b) : span.has(a.day) !== span.has(b.day) ? (span.has(a.day) ? a : b) : null
    if (!here) return s
    const other = here === a ? b : a
    return s.replace(new RegExp(`${other.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([’']s)(\\s+(?:\\w+\\s+)?birthday)`, 'gi'), (_, q: string, rest: string) => `${here.name}${q}${rest}`)
  }).join(' ').replace(/\n /g, '\n')
}
export function knownFacts(messages: Msg[], people: Person[]): string {
  const b = birthdays(messages, people)
  return b.length ? `FACTS WORKED OUT FROM THE MESSAGES (certain; they outrank any memory that says otherwise)\n${b.map((x) => `- ${x.name}'s birthday is ${x.day}. Birthday wishes on that day are sent by ${x.from} to ${x.name}.`).join('\n')}\n\n` : ''
}

/** Counting only. No model is involved, so none of this leaves the computer. */
export function analyse(messages: Msg[], people: Person[]): Insights {
  const talk = messages.filter((m) => m.personId)
  const byMonth = new Map<string, number>(), byDay = new Map<string, number>(), byHour = Array<number>(24).fill(0)
  const stat = new Map(people.map((p) => [p.id, { count: 0, words: 0, replies: [] as number[], starts: 0, phrases: new Map<string, number>(), emoji: new Map<string, number>() }]))
  const grams = new Map<string, { count: number; days: Set<string>; seqs: number[] }>()
  const special = new Map<string, { date: string; label: string; seqs: number[] }>()
  let prev: Msg | undefined, loved = false
  const mark = (date: string, label: string, seq: number) => { const k = `${date}|${label}`; const s = special.get(k) ?? { date, label, seqs: [] }; s.seqs.push(seq); special.set(k, s) }

  for (const m of talk) {
    const day = m.at.slice(0, 10), s = stat.get(m.personId!)
    byMonth.set(day.slice(0, 7), (byMonth.get(day.slice(0, 7)) ?? 0) + 1); byDay.set(day, (byDay.get(day) ?? 0) + 1); byHour[Number(m.at.slice(11, 13))]!++
    if (prev && s) {
      const gap = ms(m.at) - ms(prev.at)
      if (gap > 6 * 36e5) s.starts++
      else if (prev.personId !== m.personId) s.replies.push(gap / 6e4)
    } else if (s) s.starts++
    prev = m
    if (!s) continue
    s.count++
    if (m.kind !== 'text') continue
    const w = words(m.text); s.words += w.length
    for (const e of m.text.match(EMOJI) ?? []) s.emoji.set(e, (s.emoji.get(e) ?? 0) + 1)
    const seen = new Set<string>()
    for (let n = 1; n <= 4; n++) for (let i = 0; i + n <= w.length && i < 40; i++) {
      const g = w.slice(i, i + n)
      if (STOP.has(g[0]!) && (n === 1 || g.every((x) => STOP.has(x)))) continue
      if (n === 1 && (g[0]!.length < 4 || /^\d+$/.test(g[0]!))) continue
      seen.add(g.join(' '))
    }
    for (const g of seen) {
      const e = grams.get(g)
      if (e) { e.count++; e.days.add(day); if (e.seqs.length < 12) e.seqs.push(m.seq) } else grams.set(g, { count: 1, days: new Set([day]), seqs: [m.seq] })
      s.phrases.set(g, (s.phrases.get(g) ?? 0) + 1)
    }
    if (m.text.length < 400) for (const [re, label] of DATES) if (re.test(m.text)) mark(day, label, m.seq)
    if (!loved && LOVE.test(m.text)) { loved = true; mark(day, 'First “I love you” in the messages', m.seq) }
  }
  if (talk[0]) mark(talk[0].at.slice(0, 10), 'First message in the export', talk[0].seq)

  const min = Math.max(4, Math.round(talk.length / 4000))
  const cand = [...grams].filter(([, e]) => e.count >= min && e.days.size >= 3)
    .map(([text, e]) => ({ text, count: e.count, seqs: e.seqs, score: e.count * Math.log2(e.days.size + 1) * (text.split(' ').length ** 1.4) }))
    .sort((a, b) => b.score - a.score)
  const phrases: { text: string; count: number; seqs: number[] }[] = []
  for (const { text, count, seqs } of cand) {
    if (phrases.length >= 40) break
    if (!phrases.some((p) => ` ${p.text} `.includes(` ${text} `) && p.count > count * 0.6)) phrases.push({ text, count, seqs })
  }
  const keep = new Set(phrases.map((p) => p.text))
  const days = [...byDay.keys()].sort()
  let silence: Insights['longestSilence'] = null, streak: Insights['longestStreak'] = null, run = days[0]
  days.forEach((d, i) => {
    const next = days[i + 1], gap = next ? (Date.parse(next) - Date.parse(d)) / DAY : Infinity
    if (next && gap > 1 && gap - 1 > (silence?.days ?? 0)) silence = { from: d, to: next, days: gap - 1 }
    if (gap > 1) { const len = (Date.parse(d) - Date.parse(run!)) / DAY + 1; if (len > (streak?.days ?? 0)) streak = { from: run!, to: d, days: len }; run = next }
  })
  const busiest = [...byDay].sort((a, b) => b[1] - a[1])[0]
  const median = (a: number[]) => (a.length ? a.sort((x, y) => x - y)[a.length >> 1]! : null)
  const from = talk[0]?.at ?? '', to = talk.at(-1)?.at ?? ''
  return {
    total: talk.length, from, to, days: from ? Math.floor((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY) + 1 : 0, activeDays: byDay.size,
    byMonth: [...byMonth].sort().map(([month, count]) => ({ month, count })), byHour, longestSilence: silence, longestStreak: streak, busiestDay: busiest ? { date: busiest[0], count: busiest[1] } : null,
    people: [...stat].map(([id, s]) => ({ id, count: s.count, words: s.words, medianReplyMinutes: median(s.replies), startsConversation: s.starts, phrases: tops(new Map([...s.phrases].filter(([t]) => keep.has(t))), 8, 3), emoji: tops(s.emoji, 6, 3) })),
    phrases, dates: [...special.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 200), themes: [], jokes: [], phases: [], coverage: { read: 0, total: talk.length },
  }
}
