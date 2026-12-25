import { describe, expect, it } from 'vitest'
import { combineChats, decodeChat, parseChat, UnsupportedExportError } from '../src/index'

const issue = (c: ReturnType<typeof parseChat>, code: string) => c.issues.find((i) => i.code === code)?.count ?? 0

describe('formats', () => {
  it('reads iOS exports with seconds, narrow spaces and direction marks', () => {
    const c = parseChat([
      '[14/02/23, 9:41:05\u202fPM] Asha: \u200eMessages and calls are end-to-end encrypted. Only people in this chat can read them.',
      '[14/02/23, 9:41:09\u202fPM] Asha: kaisa hai?',
      'second line: with a colon',
      '\u200e[14/02/23, 12:05:00\u202fAM] Ravi: \u200e<attached: 00000012-PHOTO-2023-02-15-00-05-00.jpg>',
    ].join('\r\n'))
    expect(c.platform).toBe('ios')
    expect(c.participants.map((p) => p.name).sort()).toEqual(['Asha', 'Ravi'])
    const text = c.messages.find((m) => m.kind === 'text')!
    expect(text.at).toBe('2023-02-14T21:41:09')
    expect(text.text).toBe('kaisa hai?\nsecond line: with a colon')
    expect(c.messages.find((m) => m.kind === 'image')).toMatchObject({ attachment: '00000012-PHOTO-2023-02-15-00-05-00.jpg', omitted: false, at: '2023-02-14T00:05:00' })
    expect(c.messages.find((m) => m.kind === 'system')!.sender).toBeNull()
  })
  it('reads Android 24h, 12h and dotted dates', () => {
    expect(parseChat('25/12/2022, 21:41 - Ravi: hi').messages[0]).toMatchObject({ at: '2022-12-25T21:41:00', sender: 'Ravi' })
    expect(parseChat('12/25/22, 9:41 am - Ravi: hi').messages[0]!.at).toBe('2022-12-25T09:41:00')
    expect(parseChat('25.12.22, 21:41 - Ravi: hi').messages[0]!.at).toBe('2022-12-25T21:41:00')
    expect(parseChat('2022-12-25, 9:41 p. m. - Ravi: hi').messages[0]!.at).toBe('2022-12-25T21:41:00')
  })
  it('keeps captions with Android attachments', () => {
    const m = parseChat('25/12/2022, 21:41 - Ravi: IMG-20221225-WA0001.jpg (file attached)\nus at the beach').messages[0]!
    expect(m).toMatchObject({ kind: 'image', attachment: 'IMG-20221225-WA0001.jpg', text: 'us at the beach' })
  })
  it('decodes UTF-16', () => {
    const s = '25/12/2022, 21:41 - Ravi: नमस्ते'
    const b = new Uint8Array(2 + s.length * 2); b.set([0xff, 0xfe]); b.set(new Uint8Array(Uint16Array.from([...s].map((x) => x.charCodeAt(0))).buffer), 2)
    expect(parseChat(decodeChat(b).text).messages[0]!.text).toBe('नमस्ते')
  })
  it('rejects files that are not chats', () => expect(() => parseChat('dear diary\nnothing here')).toThrow(UnsupportedExportError))
})

describe('dates', () => {
  it('uses chronology when no day exceeds 12', () => {
    const mdy = ['1/11/23', '1/12/23', '2/1/23', '2/2/23', '3/1/23'].map((d) => `${d}, 10:00 - A: x`).join('\n')
    expect(parseChat(mdy)).toMatchObject({ dateOrder: 'MDY', dateOrderAmbiguous: false })
  })
  it('flags genuinely ambiguous dates and accepts an override', () => {
    const s = '03/04/2023, 10:00 - A: x\n03/05/2023, 10:00 - A: y'
    expect(parseChat(s).dateOrderAmbiguous).toBe(true)
    expect(parseChat(s, { dateOrder: 'MDY' }).messages[0]!.at).toBe('2023-03-04T10:00:00')
  })
  it('keeps the words of messages with impossible dates', () => {
    const c = parseChat('25/12/2022, 21:41 - A: one\n45/19/2022, 21:42 - A: two\n25/12/2022, 21:43 - A: three')
    expect(c.messages.map((m) => m.text)).toEqual(['one', 'two', 'three'])
    expect(c.messages[1]).toMatchObject({ uncertainTime: true, at: '2022-12-25T21:41:00' })
    expect(issue(c, 'malformed_timestamp')).toBe(1)
  })
})

describe('honesty about what is missing', () => {
  it('records omitted, deleted and edited messages', () => {
    const c = parseChat([
      '25/12/2022, 21:41 - A: <Media omitted>', '25/12/2022, 21:42 - A: This message was deleted',
      '25/12/2022, 21:43 - B: hello <This message was edited>', '25/12/2022, 21:44 - B: Missed voice call', '25/12/2022, 21:45 - B: null',
    ].join('\n'))
    expect(c.messages.map((m) => m.kind)).toEqual(['image', 'deleted', 'text', 'call', 'image'])
    expect(c.messages[1]!.text).toBe('')
    expect(c.messages[2]).toMatchObject({ text: 'hello', edited: true })
    expect(issue(c, 'omitted_media')).toBe(2)
    expect(issue(c, 'deleted_messages')).toBe(1)
  })
})

describe('duplicates', () => {
  const day = (d: number, t: string) => `${d}/12/2022, 21:41 - A: ${t}`
  it('keeps real repeats inside one export', () => expect(parseChat([day(25, 'ok'), day(25, 'ok')].join('\n')).messages).toHaveLength(2))
  it('drops overlap when an export is pasted twice', () => {
    const a = [day(13, 'one'), day(14, 'ok'), day(14, 'ok')], b = [day(14, 'ok'), day(14, 'ok'), day(15, 'new')]
    const pasted = parseChat([...a, ...a, day(15, 'new')].join('\n'))
    expect(pasted.messages.map((m) => m.text)).toEqual(['one', 'ok', 'ok', 'new'])
    expect(issue(pasted, 'duplicate_messages')).toBe(3)
    expect(combineChats([parseChat(a.join('\n')), parseChat(b.join('\n'))]).messages).toHaveLength(4)
  })
})

it('handles 200k messages quickly', () => {
  const lines = Array.from({ length: 200_000 }, (_, i) => { const d = new Date(Date.UTC(2020, 0, 1) + i * 300_000); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}, ${d.toISOString().slice(11, 16)} - ${i % 2 ? 'A' : 'B'}: message ${i}` })
  const t = performance.now()
  expect(parseChat(lines.join('\n')).messages).toHaveLength(200_000)
  expect(performance.now() - t).toBeLessThan(8000)
})
