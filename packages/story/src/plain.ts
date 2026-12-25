/** The simple page format that smaller writers use, and its reader. */
export interface Raw { type: 'prose' | 'excerpt' | 'break'; text: string; messages: number[]; translations: { message: number; english: string }[] }
export const PLAIN_FORMAT = `FORMAT
Plain paragraphs separated by blank lines. No headings, no notes, no lists.
End each paragraph with the numbers of the messages it rests on, like {15,16}. Never mention a message number anywhere else.
To print original messages, put a line of its own where they belong: PRINT 18-20
Print each message once at most.`

export function numbers(list: string): number[] {
  return list.split(/[,;\s]+(?![-–])/).flatMap((p) => {
    const m = /^\[?(\d+)\]?(?:\s*[-–]\s*\[?(\d+)\]?)?$/.exec(p.trim())
    if (!m) return []
    const a = Number(m[1]), b = Number(m[2] ?? a)
    return b >= a && b - a < 40 ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a]
  })
}
export function readPlain(text: string): Raw[] {
  const out: Raw[] = []
  const add = (type: Raw['type'], t = '', messages: number[] = []) => out.push({ type, text: t, messages, translations: [] })
  for (const chunk of text.replace(/\r/g, '').split(/\n\s*\n|\n(?=\W*PRINT\b)|(?<=PRINT[^\n]*)\n/)) {
    const c = chunk.trim()
    if (!c || /^#/.test(c)) continue
    const print = /^\W*PRINT\W+([\d\s,;\-–[\]]+)\W*$/i.exec(c)
    if (print) { const n = numbers(print[1]!); if (n.length) add('excerpt', '', n.slice(0, 12)); continue }
    if (/^[*\-_\s]{3,}$/.test(c)) { add('break'); continue }
    const cited = [...c.matchAll(/\{([^}]*)\}/g)].flatMap((m) => numbers(m[1]!))
    const prose = c.replace(/\s*\{[^}]*\}/g, '').replace(/\s*\n\s*/g, ' ').trim()
    if (prose) add('prose', prose, [...new Set(cited)])
  }
  // Printed messages belong beside the paragraph that speaks of them, wherever the writer put the line.
  for (const e of out.filter((x) => x.type === 'excerpt')) {
    const near = (i: number) => out[i]?.type === 'prose' && out[i]!.messages.some((n) => e.messages.includes(n))
    const at = out.indexOf(e)
    if (near(at - 1) || near(at + 1)) continue
    const home = out.findIndex((_, i) => near(i))
    if (home >= 0) { out.splice(at, 1); out.splice(out.findIndex((x) => x.type === 'prose' && x.messages.some((n) => e.messages.includes(n))) + 1, 0, e) }
  }
  return out
}

const bare = (t: string) => t.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
/**
 * Small writers forget the format: they paste chat lines, label paragraphs with a name, and leave out the numbers.
 * Pasted lines become printed messages, labels go, and a paragraph that quotes a message is tied to it.
 */
export function ground(raw: Raw[], messages: { seq: number; text: string }[], names: string[]): Raw[] {
  const texts = messages.map((m) => ({ seq: m.seq, t: bare(m.text) })).filter((m) => m.t), label = new Set(names.map(bare))
  const find = (q: string) => { const b = bare(q); return b ? texts.find((m) => m.t === b) ?? (b.length >= 8 ? texts.find((m) => m.t.includes(b)) : undefined) : undefined }
  const out: Raw[] = []
  for (const r of raw) {
    if (r.type !== 'prose') { out.push(r); continue }
    if (label.has(bare(r.text))) continue
    if (/^>/.test(r.text)) {
      const hits = r.text.split(/(?:^|\s)>\s*/).filter(Boolean).flatMap((l) => find(l.replace(/^.*?\d{1,2}:\d{2}\s+[^:]{1,40}:\s*/, ''))?.seq ?? [])
      const last = out.at(-1)
      if (hits.length && last?.type === 'excerpt') last.messages = [...new Set([...last.messages, ...hits])]
      else if (hits.length) out.push({ type: 'excerpt', text: '', messages: hits, translations: [] })
      continue
    }
    const quoted = [...r.text.matchAll(/\*([^*\n]+)\*|[“"]([^”"]+)[”"]/g)].flatMap((m) => find((m[1] ?? m[2])!)?.seq ?? [])
    // A paragraph that is nothing but one quoted message is a printed message.
    if (quoted.length === 1 && /^\*[^*]+\*$/.test(r.text)) { out.push({ type: 'excerpt', text: '', messages: quoted, translations: [] }); continue }
    out.push({ ...r, messages: r.messages.length ? r.messages : [...new Set(quoted)] })
  }
  return out.filter((r, i) => r.type !== 'break' || (i > 0 && out[i - 1]!.type !== 'break'))
}
