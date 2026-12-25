#import "cover.typ": balanced
#let d = json("book.json")
#let W = d.w * 1in
#let H = d.h * 1in
#let print = d.mode == "print"
#let B = if print { 0.125in } else { 0in }
#let D = d.design
#let C = d.compact
#let looks = (
  classic: (body: "EB Garamond", head: "Cormorant Garamond", size: 11pt, accent: rgb("#6d1f2e"), paper: rgb("#fbf6ec"), cap: true, just: true),
  minimal: (body: "EB Garamond", head: "EB Garamond", size: 10.8pt, accent: rgb("#4a4640"), paper: rgb("#fdfbf7"), cap: false, just: false),
  scrapbook: (body: "EB Garamond", head: "Caveat", size: 11pt, accent: rgb("#8a5a34"), paper: rgb("#f6ecd9"), cap: false, just: false),
  cinematic: (body: "EB Garamond", head: "Inter Tight", size: 11pt, accent: rgb("#8a6a35"), paper: rgb("#faf6ee"), cap: false, just: true),
  hardcover: (body: "Old Standard TT", head: "Old Standard TT", size: 10.4pt, accent: rgb("#6d1f2e"), paper: rgb("#fbf6ec"), cap: true, just: true),
)
#let L = looks.at(D)
#let INK = rgb("#26211e")
#let SOFT = rgb("#6b615a")
#let AC = L.accent
#let fam(f) = (f, "EB Garamond", "Noto Serif Devanagari", "Noto Emoji")
#set document(title: d.title, author: d.author, description: d.description)
#set page(width: W + 2 * B, height: H + 2 * B, fill: if print { none } else { L.paper }, margin: if C and not print { (x: 0.72in, top: 0.78in, bottom: 0.76in) } else { (inside: 0.82in + B, outside: 0.64in + B, top: 0.82in + B, bottom: 0.84in + B) })
#let full-w = W - if C and not print { 1.44in } else { 1.46in }
#set text(font: fam(L.body), size: L.size, fill: INK, lang: "en", region: "gb", number-type: "old-style", costs: (widow: 200%, orphan: 200%))
#set par(leading: 0.66em, spacing: 0.66em, justify: L.just, first-line-indent: if D == "minimal" { 0pt } else { 1.35em })
#show heading: it => text(weight: if D == "cinematic" { 600 } else { 400 }, it.body)
// Old Standard has no small capitals, so its labels are set in spaced capitals.
#let label-font = if D in ("minimal", "cinematic") { "Inter Tight" } else { L.body }
#let upper-labels = D in ("minimal", "cinematic", "hardcover")
#let caps(t, size: 8.5pt, fill: SOFT) = text(font: fam(label-font), size: if D == "hardcover" { size * 0.82 } else { size }, fill: fill, tracking: 0.14em, if upper-labels { upper(t) } else { smallcaps(lower(t)) })
#let fleuron(w: 1in) = align(center, image("fleuron.svg", width: w))
#let runs(rs) = for r in rs { if r.i { emph(r.t) } else { r.t } }
#let bare(body) = page(header: none, footer: none, body)

// Three-line initial. Finds how many words sit beside the letter, then lets the rest run on.
#let dropcap(rs, words) = layout(size => {
  let whole = rs.map(r => r.t).join("")
  let first = whole.clusters().first()
  if whole.len() < 260 or not first.contains(regex("[A-Z]")) { return { set par(first-line-indent: 0pt); par(runs(rs)) } }
  let ws = words
  ws.at(0).at(0).t = ws.at(0).at(0).t.slice(first.len())
  let show-words(ws) = ws.map(runs).join(" ")
  let line-h = measure(par(leading: 0.66em, [Hg])).height
  let pitch = L.size * 0.66 + line-h
  let cap = text(font: fam(L.head), size: L.size * 4.15, fill: AC, top-edge: "cap-height", bottom-edge: "baseline", number-type: "lining", first)
  let cw = measure(cap).width + 5pt
  let lead(n) = { set par(first-line-indent: 0pt); show-words(ws.slice(0, n)); linebreak(justify: L.just) }
  let n = 1
  while n < ws.len() and measure(block(width: size.width - cw, lead(n + 1))).height <= pitch * 3 - L.size * 0.5 { n += 1 }
  block(width: 100%, above: 0pt, below: 0.66em, grid(columns: (cw, 1fr), box(height: pitch * 2 + line-h, align(top, cap)), lead(n)))
  if n < ws.len() { set par(first-line-indent: 0pt); par(show-words(ws.slice(n))) }
})

#let excerpt(x) = block(width: 100%, above: 1.35em, below: 1.35em, breakable: true, {
  set par(first-line-indent: 0pt, justify: false, leading: 0.55em)
  set text(size: L.size * 0.93)
  block(width: 100%, sticky: true, above: 0pt, below: 0.6em, align(center, caps(x.date, size: 7.8pt, fill: AC)))
  let row(m) = {
    let who = caps(m.who, size: 7.8pt, fill: if m.side == 0 { AC } else { SOFT })
    let body = {
      if m.media != "" { text(style: "italic", fill: SOFT, m.media); if m.text != "" { linebreak() } }
      if m.text != "" { m.text }
      if m.gloss != "" { linebreak(); text(size: 0.88em, style: "italic", fill: SOFT, m.gloss) }
    }
    if D == "scrapbook" {
      align(if m.side == 0 { left } else { right }, box(width: auto, inset: (x: 9pt, y: 6pt), fill: if m.side == 0 { rgb("#fffaf0") } else { rgb("#efe0c6") }, stroke: 0.4pt + AC.transparentize(60%), align(left, context box(width: calc.min(3in, measure(body).width + 1pt), body))))
    } else { grid(columns: (0.82in, 1fr), column-gutter: 0.11in, align: (right, left), box(inset: (top: 1.5pt), if m.first { who }), body) }
  }
  pad(x: if D == "minimal" { 0pt } else { 0.08in }, block(breakable: true, stroke: if D == "scrapbook" { none } else { (left: 0.7pt + AC.transparentize(45%)) }, inset: (left: 0pt, y: 1pt), width: 100%, { for (i, m) in x.messages.enumerate() { block(width: 100%, above: if i == 0 { 0pt } else { 0.62em }, below: 0pt, breakable: m.text.len() > 400, sticky: x.messages.len() > 1 and (i == 0 or i == x.messages.len() - 2), row(m)) } }))
})
#let taped(file, w, turn) = rotate(turn, box(fill: white, inset: (x: 6pt, top: 6pt, bottom: 18pt), stroke: 0.3pt + luma(200), { place(top + center, dy: -14pt, rotate(-3deg, rect(width: 50pt, height: 14pt, fill: rgb("#e3d3a8").transparentize(25%)))); image(file, width: w) }))
#let caption(t) = if t != "" { v(5pt); align(center, block(width: 86%, { set par(first-line-indent: 0pt, justify: false); if D == "scrapbook" { text(font: fam("Caveat"), size: 13pt, fill: SOFT, t) } else { text(size: 8.8pt, style: "italic", fill: SOFT, t) } })) }
// A picture that does not fit moves to the head of the next page, and the text closes up behind it.
#let settle(tight, body) = context {
  let w = full-w
  let h = measure(block(width: w, body)).height
  let left = page.height - page.margin.bottom - here().position().y
  if h + 24pt > left and h < page.height * 0.62 {
    // The empty block holds the measuring point here; without it, the point moves on with the next paragraph.
    block(height: 0pt, above: if tight { par.spacing } else { 0pt }, below: 0pt)
    place(top, float: true, clearance: 25pt, block(width: 100%, body))
  } else { block(height: 0pt, above: 1.5em, below: 0pt); block(breakable: false, above: 0pt, below: 1.5em, width: 100%, body) }
}
#let photo(x, tight) = {
  let n = x.files.len()
  if x.layout == "full" and n == 1 and C {
    // A page of its own, but the story runs on underneath it, so nothing is left half empty.
    place(top, float: true, clearance: 0pt, block(width: 100%, height: H - 1.62in, align(center + horizon, { image(x.files.first(), width: 100%, height: H - if x.caption != "" { 2.05in } else { 1.66in }, fit: "contain"); caption(x.caption) })))
  } else if x.layout == "full" and n == 1 {
    page(margin: 0pt, header: none, footer: none, fill: none, { place(image(x.files.first(), width: 100%, height: 100%, fit: "cover")); if x.caption != "" { place(bottom, block(width: 100%, fill: rgb("#1c1816").transparentize(28%), inset: (x: 0.5in + B, y: 9pt), align(center, text(fill: white, size: 9pt, style: "italic", x.caption)))) } })
  } else {
    settle(tight, align(center, {
      if D == "scrapbook" { if n == 1 { taped(x.files.first(), if C { 1.9in } else { 2.5in }, -1.6deg) } else { grid(columns: 2, gutter: 14pt, ..x.files.enumerate().map(((i, f)) => taped(f, 1.55in, (-2deg, 1.5deg, 1deg, -1.2deg).at(calc.rem(i, 4))))) } }
      else if n == 1 { layout(s => { let im = image(x.files.first(), width: if D == "cinematic" { s.width } else { s.width * 0.8 }); let most = if C { 3.1in } else { 4.6in }; if measure(im).height > most { image(x.files.first(), height: most) } else { im } }) }
      else { let cols = if n == 2 or n == 4 { 2 } else { 3 }; grid(columns: (1fr,) * cols, gutter: 6pt, ..x.files.map(f => image(f, width: 100%, height: if cols == 2 { 2.1in } else { 1.5in }, fit: "cover"))) }
      caption(x.caption)
    }))
  }
}
#let note(x) = block(breakable: false, above: 1.5em, below: 1.5em, width: 100%, align(center, rotate(if D == "scrapbook" { -0.8deg } else { 0deg }, box(width: 84%, inset: (x: 18pt, y: 15pt), fill: rgb("#f4ead4"), stroke: 0.4pt + AC.transparentize(55%), align(left, { set par(first-line-indent: 0pt, justify: false, leading: 0.5em); text(font: fam("Caveat"), size: 15pt, fill: rgb("#3a3350"), x.text); if x.author != "" { v(4pt); align(right, text(font: fam("Caveat"), size: 14pt, fill: AC, x.author)) } })))))
#let dateline(x) = block(breakable: false, above: 1.6em, below: 1.3em, width: 100%, align(center, { set par(first-line-indent: 0pt); line(length: 24%, stroke: 0.4pt + AC); v(5pt); text(font: fam(L.head), size: 15pt, fill: AC, number-type: "lining", x.date); if x.label != "" { linebreak(); text(style: "italic", size: 9.6pt, fill: SOFT, x.label) }; v(4pt); line(length: 24%, stroke: 0.4pt + AC) }))
#let scene-break = block(above: 1.4em, below: 1.4em, width: 100%, if D == "minimal" { v(0.6em) } else if D == "cinematic" { align(center, line(length: 0.5in, stroke: 0.6pt + AC)) } else { fleuron(w: 0.95in) })

#let contents(gap, width) = context for h in query(heading.where(level: 1)) {
  let n = counter(page).at(h.location()).first()
  link(h.location(), block(width: width, above: 0pt, below: gap, grid(columns: (0.34in, 1fr, auto), column-gutter: 5pt, align: (left, left, right + bottom), caps(d.chapterLabels.at(h.body.text, default: ""), size: 8.4pt, fill: AC), align(left, h.body), text(number-type: "old-style", str(n)))))
}
// The first few words of a chapter, for a page that has no room for a large initial.
#let lead-in(ws) = { set par(first-line-indent: 0pt); let k = calc.min(3, ws.len()); par(text(tracking: 0.05em, smallcaps(ws.slice(0, k).map(runs).join(" "))) + " " + ws.slice(k).map(runs).join(" ")) }

// ---------------------------------------------------------------- front matter
#if C {
  // One page: the title, whom it is for, and the contents.
  bare(align(if D == "minimal" { left } else { center }, {
    set par(first-line-indent: 0pt, justify: false)
    let many = d.chapters.len() > 15
    v(if many { 0in } else { 0.3in })
    balanced(full-w, align(if D == "minimal" { left } else { center }, par(leading: 0.42em, text(font: fam(L.head), size: if d.title.len() > 26 { 25pt } else { 32pt }, weight: if D == "cinematic" { 600 } else { 400 }, hyphenate: false, fill: if D == "minimal" { INK } else { AC }, d.title))))
    if d.subtitle != "" { v(5pt); text(style: "italic", size: 12.5pt, d.subtitle) }
    v(7pt); caps(d.author, size: 9pt, fill: INK)
    if not many and D != "minimal" { v(0.12in); image("motif-title.svg", width: 1.3in) }
    if d.dedication != "" { v(0.14in); block(width: 80%, text(style: "italic", size: 10.5pt, fill: SOFT, d.dedication)) }
    v(if many { 0.2in } else { 0.3in }); contents(if many { 0.45em } else { 0.62em }, if D == "minimal" { 100% } else { 78% })
  }))
  // In a printed book the back of that page carries the small print, so the story starts on the right.
  if print { bare({ set par(first-line-indent: 0pt, justify: false, spacing: 0.9em); set text(size: 8.6pt, fill: SOFT); v(1fr); for p in d.imprint { par(p) } }) }
} else {
[#bare(align(center, { v(2.1in); set par(first-line-indent: 0pt, justify: false); text(font: fam(L.head), size: 17pt, d.title) }))
#bare([])
#bare(align(center, {
  set par(first-line-indent: 0pt, justify: false)
  v(0.85in); balanced(W - 1.6in, align(center, par(leading: 0.42em, text(font: fam(L.head), size: if d.title.len() > 26 { 27pt } else { 34pt }, weight: if D == "cinematic" { 600 } else { 400 }, hyphenate: false, fill: if D == "minimal" { INK } else { AC }, d.title))))
  if d.subtitle != "" { v(12pt); balanced(W - 2.1in, align(center, text(size: 12.5pt, style: "italic", d.subtitle))) }
  v(0.32in); if D != "minimal" { image("motif-title.svg", width: 1.75in) }
  v(1fr); caps(d.author, size: 10.5pt, fill: INK); v(0.3in); caps(d.span, size: 8pt)
}))
#bare({ set par(first-line-indent: 0pt, justify: false, spacing: 0.9em); set text(size: 8.6pt, fill: SOFT); v(1fr); for p in d.imprint { par(p) } })
#if d.dedication != "" { bare(align(center, { set par(first-line-indent: 0pt, justify: false); v(1.9in); block(width: 74%, text(style: "italic", size: 12.5pt, d.dedication)) })); bare([]) }
#bare({
  set par(first-line-indent: 0pt, justify: false)
  align(if D == "minimal" { left } else { center }, text(font: fam(L.head), size: 20pt, fill: AC, "Contents")); v(0.3in)
  contents(0.95em, 100%)
})]
}

// ---------------------------------------------------------------- chapters
// Openers carry no running head, and neither do blanks left before a right-hand page.
#let quiet() = {
  let p = here().page()
  let opens = query(<opener>).map(o => o.location().page())
  let ends = query(<close>).map(o => o.location().page())
  p in opens or ends.any(e => e < p and not opens.any(o => o > e and o <= p))
}
#let running = context {
  if quiet() { return }
  let p = here().page()
  let prior = query(selector(heading.where(level: 1)).before(here()))
  let t = if calc.even(counter(page).get().first()) { d.title } else if prior.len() > 0 { prior.last().body } else { "" }
  align(if D == "minimal" { if calc.even(p) { left } else { right } } else { center }, caps(t, size: 7.8pt))
}
#let folio = context { if quiet() and not C { return }; let n = counter(page).get().first(); align(if D in ("minimal", "cinematic") { if calc.even(n) { left } else { right } } else { center }, text(size: 9pt, fill: SOFT, str(n))) }
#if C { pagebreak(weak: true) } else { pagebreak(to: "odd", weak: true) }
#counter(page).update(1)
#set page(header: running, footer: folio)

#for (i, ch) in d.chapters.enumerate() {
  if C { pagebreak(weak: true) } else { pagebreak(to: "odd", weak: true) }
  let dark = D == "cinematic"
  let hd = { show heading: it => none; [#metadata(none) <opener>]; }
  let epi(fill) = if ch.epigraph != none { block(width: 78%, { set par(first-line-indent: 0pt, justify: false, leading: 0.55em); text(size: 10.6pt, style: "italic", fill: fill, "“" + ch.epigraph.text + "”"); if ch.epigraph.gloss != "" { v(3pt); text(size: 9pt, fill: fill.transparentize(22%), "“" + ch.epigraph.gloss + "”") }; v(5pt); caps(ch.epigraph.by, size: 7.6pt, fill: fill.transparentize(15%)) }) }
  if C {
    // The heading stands at the top of the page and the story begins right under it.
    hd
    let side = if D in ("minimal", "cinematic") { left } else { center }
    block(width: 100%, above: 0pt, below: 1.5em, align(side, {
      set par(first-line-indent: 0pt, justify: false)
      if ch.image != none { if D == "scrapbook" { taped(ch.image, 1.4in, 1.4deg) } else { image(ch.image, height: 1.7in) }; v(8pt) } else if D != "minimal" { image("motif-" + ch.motif + ".svg", height: 0.95in); v(4pt) }
      balanced(full-w, align(side, { set par(leading: 0.5em); text(font: fam(L.head), weight: if dark { 600 } else { 400 }, size: if D == "scrapbook" { 28pt } else if D in ("classic", "minimal") { 25pt } else { 21pt }, fill: if D == "minimal" { INK } else { AC }, hyphenate: false, heading(level: 1, supplement: [Chapter], ch.title)) }))
      if D == "hardcover" { v(5pt); line(length: 0.9in, stroke: 0.6pt + AC) }
      if ch.epigraph != none { v(9pt); block(width: 84%, text(size: 9.8pt, style: "italic", fill: SOFT, "“" + if ch.epigraph.gloss != "" { ch.epigraph.gloss } else { ch.epigraph.text } + "”")) }
    }))
  } else if dark {
    page(margin: 0pt, header: none, footer: none, fill: rgb("#1d1a1a"), {
      hd
      if ch.image != none { place(image(ch.image, width: 100%, height: 100%, fit: "cover")); place(rect(width: 100%, height: 100%, fill: gradient.linear(rgb("#1d1a1a").transparentize(60%), rgb("#1d1a1a").transparentize(8%), angle: 90deg))) } else { place(center + horizon, dy: -0.9in, image("motif-" + ch.motif + "-light.svg", width: 2.6in)) }
      place(bottom + left, dx: 0.64in + B, dy: -(0.8in + B), block(width: W - 1.3in, { set par(first-line-indent: 0pt, justify: false); caps(ch.label, fill: rgb("#c9a45f")); v(9pt); { set par(leading: 0.55em); text(font: fam(L.head), weight: 600, size: 25pt, fill: rgb("#f3ead8"), hyphenate: false, heading(level: 1, supplement: [Chapter], ch.title)) }; v(12pt); epi(rgb("#e4d9c4")) }))
    })
  } else {
    hd
    set par(first-line-indent: 0pt, justify: false)
    if D == "minimal" { v(1.7in); caps(ch.label, fill: SOFT); v(8pt); { set par(leading: 0.55em); text(size: 25pt, hyphenate: false, heading(level: 1, supplement: [Chapter], ch.title)) }; v(0.35in); epi(SOFT) }
    else {
      align(center, {
        v(0.42in)
        if ch.image != none { if D == "scrapbook" { taped(ch.image, 2.3in, 1.4deg) } else { box(stroke: 0.5pt + AC, inset: 4pt, image(ch.image, height: 2.9in)) } } else { image("motif-" + ch.motif + ".svg", width: 2.15in) }
        v(0.24in); caps(ch.label, size: 9pt, fill: AC); v(7pt)
        balanced(W - 1.7in, align(center, { set par(leading: 0.58em); text(font: fam(L.head), size: if D == "scrapbook" { 33pt } else { 28pt }, hyphenate: false, heading(level: 1, supplement: [Chapter], ch.title)) }))
        v(7pt); if D == "hardcover" { line(length: 1.1in, stroke: 0.9pt + AC); v(-7pt); line(length: 1.1in, stroke: 0.3pt + AC) } else if D == "classic" { fleuron(w: 1.15in) }
        if ch.dates != "" { v(6pt); text(size: 9.4pt, style: "italic", fill: SOFT, ch.dates) }
        v(1fr); align(center, epi(SOFT)); v(0.25in)
      })
    }
    pagebreak()
  }
  let fresh = true
  let indent = (amount: 1.35em, all: true)
  for (k, b) in ch.blocks.enumerate() {
    if b.type == "prose" {
      if k == ch.firstProse and D == "classic" and C { lead-in(b.words) } else if k == ch.firstProse and L.cap { dropcap(b.runs, b.words) } else if fresh { par(first-line-indent: 0pt, runs(b.runs)) } else { par(first-line-indent: if D == "minimal" { 0pt } else { indent }, runs(b.runs)) }
      if D == "minimal" { v(0.35em) }
      fresh = false
    } else { fresh = true; if b.type == "excerpt" { excerpt(b) } else if b.type == "photo" { photo(b, k > 0 and ch.blocks.at(k - 1).type == "prose") } else if b.type == "illustration" { block(breakable: false, above: 1.5em, below: 1.5em, width: 100%, align(center, { if b.file != none { image(b.file, height: 4.2in) } else { image("motif-" + b.motif + ".svg", width: if C { 1.25in } else { 1.7in }) }; caption(b.caption) })) } else if b.type == "note" { note(b) } else if b.type == "date" { dateline(b) } else { scene-break } }
  }
  [#metadata(none) <close>]
}

// ---------------------------------------------------------------- back matter
#if d.timeline.len() > 0 {
  if C { pagebreak(weak: true) } else { pagebreak(to: "odd", weak: true) }
  set par(first-line-indent: 0pt, justify: false)
  [#metadata(none) <opener>]
  align(center, { text(font: fam(L.head), size: 22pt, fill: AC, heading(level: 1, supplement: [Section], "A calendar")); v(4pt); text(style: "italic", size: 10pt, fill: SOFT, "Dates taken from the messages themselves") }); v(0.24in)
  for t in d.timeline { block(breakable: false, above: 0pt, below: 0pt, grid(columns: (1.32in, 1fr), box(width: 100%, inset: (right: 11pt), align(right, text(size: 9pt, fill: AC, t.date))), box(width: 100%, stroke: (left: 0.4pt + AC.transparentize(50%)), inset: (left: 11pt, bottom: 11pt), { place(dx: -13.2pt, dy: 3pt, circle(radius: 2.2pt, fill: AC)); t.title }))) }
  [#metadata(none) <close>]
}
// In a compact book the note about its making stands at the foot of the last page.
#if C { v(1fr); block(breakable: false, above: 2.2em, width: 100%, align(center, block(width: 90%, { set par(first-line-indent: 0pt, justify: false, spacing: 0.7em); set text(size: 8.4pt, fill: SOFT); for p in d.colophon { par(p) }; if not print { par(d.imprint.at(1)) } }))) }
#if not C [
  #pagebreak(to: "odd", weak: true)
  #set par(first-line-indent: 0pt, spacing: 0.85em)
  #metadata(none) <opener>
  #v(0.7in)
  #align(center, text(font: fam(L.head), size: 20pt, fill: AC, heading(level: 1, supplement: [Section], "How this book was made"))) #v(0.18in)
  #for p in d.colophon { par(p) }
  #v(0.2in) #if D != "minimal" { fleuron() }
  #metadata(none) <close>
]
// A bound book has an even number of pages. A compact one is evened out after typesetting.
#if not C { context if calc.odd(here().page()) { page(header: none, footer: none, [#metadata(none) <opener>]) } }
