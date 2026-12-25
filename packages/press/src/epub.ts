import { formatDate, PALETTES } from '@epistle/domain'
import JSZip from 'jszip'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { chapterWord, colophon, epigraph, monthSpan, resolveBlocks, smart, type PressInput, type Resolved } from './model'
import { fleuronSvg, motifSvg } from './motifs'

const x = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const page = (title: string, body: string, type = 'bodymatter') => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en"><head><title>${x(title)}</title><link rel="stylesheet" type="text/css" href="book.css"/></head><body epub:type="${type}">${body}</body></html>`
const CSS = `@font-face{font-family:"EB Garamond";src:url(fonts/EBGaramond-Regular.ttf)}@font-face{font-family:"EB Garamond";font-style:italic;src:url(fonts/EBGaramond-Italic.ttf)}
body{font-family:"EB Garamond",serif;line-height:1.5;margin:0 5%}h1{font-weight:normal;text-align:center;font-size:1.9em;line-height:1.15;margin:.4em 0 .6em}p{margin:0;text-indent:1.4em}p.first,.center p{text-indent:0}.center{text-align:center}.label{text-align:center;font-variant:small-caps;letter-spacing:.12em;color:#6d1f2e;text-indent:0;margin-top:2em}
.motif{display:block;margin:1.5em auto;width:45%}.fleuron{display:block;margin:1.4em auto;width:28%}.epigraph{font-style:italic;margin:1.5em 12% 3em;text-align:center}.epigraph p{text-indent:0}.by{font-style:normal;font-variant:small-caps;font-size:.85em}
.excerpt{margin:1.5em 0;padding-left:1em;border-left:1px solid #b08a90}.excerpt p{text-indent:0;margin:.35em 0}.date{font-variant:small-caps;letter-spacing:.08em;color:#6d1f2e;font-size:.85em}.who{font-variant:small-caps;letter-spacing:.06em;color:#6d1f2e}.gloss,.absent{font-style:italic;color:#6b615a;font-size:.92em}
figure{margin:1.6em 0;text-align:center}figure img{max-width:100%;max-height:80vh}figcaption{font-style:italic;font-size:.88em;color:#6b615a;margin-top:.4em}.note{margin:1.6em 8%;padding:1em 1.2em;background:#f4ead4;color:#3a3350}.note p{text-indent:0}nav ol{list-style:none;padding:0}nav li{margin:.5em 0}`

export async function makeEpub(p: PressInput, coverSvgText: string, press: { fonts: string }, id: string): Promise<Buffer> {
  const zip = new JSZip(), items: { id: string; href: string; type: string; props?: string; spine?: boolean }[] = [], imgs = new Map<string, string>()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  const put = (href: string, data: string | Buffer, type: string, o: { props?: string; spine?: boolean } = {}) => { zip.file(`OEBPS/${href}`, data); items.push({ id: `i${items.length}`, href, type, ...o }) }
  const img = (mid: string) => { const ph = p.photo(mid); if (!ph) return null; if (!imgs.has(mid)) { const n = `images/p${imgs.size}.${ph.ext}`; imgs.set(mid, n); put(n, ph.bytes, ph.ext === 'png' ? 'image/png' : 'image/jpeg') } return imgs.get(mid)! }
  const art = (m: string) => { const n = `images/m-${m}.svg`; if (!items.some((i) => i.href === n)) put(n, motifSvg(m, '#6d1f2e'), 'image/svg+xml'); return n }

  put('book.css', CSS, 'text/css')
  for (const f of ['EBGaramond-Regular.ttf', 'EBGaramond-Italic.ttf']) put(`fonts/${f}`, readFileSync(join(press.fonts, f)), 'font/ttf')
  put('images/cover.jpg', await sharp(Buffer.from(coverSvgText), { density: 220 }).resize({ width: 1600 }).flatten({ background: PALETTES[p.cover.palette].ground }).jpeg({ quality: 88 }).toBuffer(), 'image/jpeg', { props: 'cover-image' })
  put('images/fleuron.svg', fleuronSvg('#6d1f2e'), 'image/svg+xml')
  const title = smart(p.matter.title || 'Untitled'), fl = '<img class="fleuron" src="images/fleuron.svg" alt=""/>'
  put('cover.xhtml', page('Cover', `<img src="images/cover.jpg" alt="Cover of ${x(title)}" style="width:100%"/>`, 'cover'), 'application/xhtml+xml', { spine: true })
  put('title.xhtml', page(title, `<div class="center" style="margin-top:20%"><h1>${x(title)}</h1><p><em>${x(smart(p.matter.subtitle))}</em></p>${fl}<p>${x(p.matter.author)}</p></div>${p.matter.dedication ? `<div class="center" style="margin-top:4em"><p><em>${x(smart(p.matter.dedication))}</em></p></div>` : ''}`, 'frontmatter'), 'application/xhtml+xml', { spine: true })
  const toc: [string, string][] = []
  p.chapters.forEach(({ body }, i) => {
    let fresh = true
    const render = (b: Resolved): string => {
      if (b.type === 'prose') { const c = fresh ? ' class="first"' : ''; fresh = false; return `<p${c}>${b.runs.map((r) => (r.i ? `<em>${x(r.t)}</em>` : x(r.t))).join('')}</p>` }
      fresh = true
      switch (b.type) {
        case 'excerpt': return `<blockquote class="excerpt"><p class="date">${x(b.date)}</p>${b.messages.map((m) => `<p>${m.first ? `<span class="who">${x(m.who)}</span> ` : ''}${m.media ? `<span class="absent">${x(m.media)}</span> ` : ''}${x(m.text).replace(/\n/g, '<br/>')}${m.gloss ? `<br/><span class="gloss">${x(m.gloss)}</span>` : ''}</p>`).join('')}</blockquote>`
        case 'photo': return `<figure>${b.ids.map((q) => `<img src="${img(q)}" alt="${x(b.caption || 'Photograph')}"/>`).join('')}${b.caption ? `<figcaption>${x(b.caption)}</figcaption>` : ''}</figure>`
        case 'illustration': return `<figure><img src="${b.id ? img(b.id) : art(b.motif)}" alt="Illustration"/>${b.caption ? `<figcaption>${x(b.caption)}</figcaption>` : ''}</figure>`
        case 'note': return `<aside class="note"><p>${x(b.text).replace(/\n/g, '<br/>')}</p>${b.author ? `<p style="text-align:right">${x(b.author)}</p>` : ''}</aside>`
        case 'date': return `<p class="label">${x(b.date)}</p>${b.label ? `<p class="center"><em>${x(b.label)}</em></p>` : ''}`
        default: return fl
      }
    }
    const ep = epigraph(body, p), open = body.openingMediaId ? img(body.openingMediaId) : null, href = `chapter-${i + 1}.xhtml`, t = smart(body.title)
    put(href, page(t, `<section epub:type="chapter"><img class="motif" src="${open ?? art(body.motif)}" alt=""/><p class="label">${chapterWord(i + 1)}</p><h1>${x(t)}</h1>${ep ? `<div class="epigraph"><p>“${x(ep.text)}”</p>${ep.gloss ? `<p>“${x(ep.gloss)}”</p>` : ''}<p class="by">${x(ep.by)}</p></div>` : ''}${resolveBlocks(body, p).map(render).join('\n')}</section>`), 'application/xhtml+xml', { spine: true })
    toc.push([href, t])
  })
  if (p.matter.calendar.length) { put('calendar.xhtml', page('A calendar', `<h1>A calendar</h1>${p.matter.calendar.map((t) => `<p class="first"><span class="date">${x(formatDate(t.date))}</span> ${x(smart(t.title))}</p>`).join('')}`, 'backmatter'), 'application/xhtml+xml', { spine: true }); toc.push(['calendar.xhtml', 'A calendar']) }
  put('colophon.xhtml', page('How this book was made', `<h1>How this book was made</h1>${colophon(p).map((t) => `<p class="first" style="margin-bottom:.8em">${x(t)}</p>`).join('')}`, 'backmatter'), 'application/xhtml+xml', { spine: true }); toc.push(['colophon.xhtml', 'How this book was made'])
  put('nav.xhtml', page('Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${toc.map(([h, t]) => `<li><a href="${h}">${x(t)}</a></li>`).join('')}</ol></nav>`, 'frontmatter'), 'application/xhtml+xml', { props: 'nav', spine: true })
  const order = items.filter((i) => i.spine), nav = order.pop()!; order.splice(2, 0, nav)
  zip.file('OEBPS/book.opf', `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="en"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:${id}</dc:identifier><dc:title>${x(title)}</dc:title><dc:creator>${x(p.matter.author || 'Unknown')}</dc:creator><dc:language>en</dc:language><dc:description>${x(p.matter.description)}</dc:description><dc:coverage>${x(monthSpan(p.span.from, p.span.to))}</dc:coverage><meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta><meta name="cover" content="${items.find((i) => i.props === 'cover-image')!.id}"/></metadata><manifest>${items.map((i) => `<item id="${i.id}" href="${i.href}" media-type="${i.type}"${i.props ? ` properties="${i.props}"` : ''}/>`).join('')}</manifest><spine>${order.map((i) => `<itemref idref="${i.id}"/>`).join('')}</spine></package>`)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', mimeType: 'application/epub+zip' })
}
