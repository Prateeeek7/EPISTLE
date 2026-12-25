// Cover art. `c` holds the cover specification; every panel draws to an exact size.
#let ink(c) = rgb(c.ink)
#let accent(c) = rgb(c.accent)
#let ground(c) = rgb(c.ground)
#let cfont(c) = (c.face, "Cormorant Garamond", "Noto Serif Devanagari", "Noto Emoji")
#let sfont = ("EB Garamond", "Noto Serif Devanagari", "Noto Emoji")

// Even out line lengths: the narrowest measure that needs no extra line.
#let balanced(width, body) = context {
  let tall = measure(block(width: width, body)).height
  let w = width
  while w > width * 0.45 and measure(block(width: w - 4pt, body)).height <= tall + 0.1pt { w -= 4pt }
  block(width: w, body)
}
#let fit-title(c, width, max, body: none, min: 18pt) = context {
  // Shrink until the longest word fits and the title takes at most four lines.
  let size = max * c.titleScale
  let mk(s) = {
    set par(leading: 0.32em, justify: false)
    set text(font: cfont(c), size: s, fill: ink(c), hyphenate: false, weight: if c.face == "Cormorant Garamond" { 500 } else { 400 })
    align(center, if body == none { c.title } else { body })
  }
  while size > min and (measure(block(width: width, mk(size))).height > size * 4.4 or c.title.split(" ").map(w => measure(text(font: cfont(c), size: size, w)).width).fold(0pt, calc.max) > width) { size = size * 0.94 }
  block(width: width, align(center, balanced(width, mk(size))))
}
#let sub(c, width, size: 12pt) = if c.subtitle != "" { block(width: width, align(center, balanced(width, align(center, par(leading: 0.5em, justify: false, text(font: sfont, style: "italic", size: size, fill: ink(c), hyphenate: false, c.subtitle)))))) }
#let by(c, size: 11pt) = text(font: sfont, size: size, fill: accent(c), tracking: 0.12em, smallcaps(lower(c.author)))
#let art(c, w) = image(c.motifFile, width: w)

#let front(c, w, h) = box(width: w, height: h, fill: ground(c), clip: true, {
  let m = 0.42in
  if c.layout == "photograph" and c.photo != none {
    place(top, image(c.photo, width: w, height: h * 0.64, fit: "cover"))
    place(top, dy: h * 0.64, line(length: w, stroke: 1.2pt + accent(c)))
    place(bottom, block(width: w, height: h * 0.36, inset: (x: m), align(center + horizon, stack(spacing: 17pt, fit-title(c, w - 2 * m, 38pt), sub(c, w - 2.4 * m), by(c)))))
  } else if c.layout == "typographic" {
    place(top + left, dx: m, dy: m * 1.3, line(length: w - 2 * m, stroke: 0.8pt + accent(c)))
    place(top, dy: m * 1.9, block(width: w, inset: (x: m), fit-title(c, w - 2 * m, 64pt)))
    place(bottom, dy: -m * 1.3, block(width: w, inset: (x: m), align(center, stack(spacing: 16pt, art(c, 1.1in), sub(c, w - 3 * m), line(length: w - 2 * m, stroke: 0.8pt + accent(c)), by(c)))))
  } else if c.layout == "label" {
    // Book cloth: two fine crossed weaves.
    place(rect(width: w, height: h, fill: tiling(size: (3pt, 3pt), { place(line(start: (0pt, 0pt), end: (3pt, 0pt), stroke: 0.35pt + ink(c).transparentize(86%))); place(line(start: (0pt, 0pt), end: (0pt, 3pt), stroke: 0.35pt + black.transparentize(84%))) })))
    place(left, rect(width: 0.36in, height: h, fill: black.transparentize(78%)))
    let paper = (..c, ink: "#3b2a26", accent: "#7a2433")
    place(top + center, dy: h * 0.17, box(fill: rgb("#f3ead8"), width: w * 0.68, inset: 7pt, box(width: 100%, stroke: 0.8pt + rgb("#7a2433"), inset: 3pt, box(width: 100%, stroke: 0.35pt + rgb("#7a2433"), inset: (x: 12pt, y: 20pt), align(center, stack(spacing: 15pt, fit-title(paper, w * 0.68 - 46pt, 32pt, min: 14pt), sub(paper, w * 0.68 - 50pt, size: 10.5pt), image(c.fleuronLabel, width: 0.9in), by(paper, size: 10pt)))))))
    place(bottom + center, dy: -h * 0.1, art(c, 1.5in))
  } else if c.layout == "plate" {
    place(top + center, dy: h * 0.1, block(width: w - 2 * m, align(center, stack(spacing: 20pt, fit-title(c, w - 2 * m, 42pt), sub(c, w - 3 * m)))))
    place(top + center, dy: h * 0.43, box(width: w * 0.62, height: h * 0.36, stroke: 0.9pt + accent(c), inset: 4pt, if c.photo != none { image(c.photo, width: 100%, height: 100%, fit: "cover") } else { box(width: 100%, height: 100%, stroke: 0.35pt + accent(c), align(center + horizon, art(c, w * 0.42))) }))
    place(bottom + center, dy: -h * 0.08, by(c))
  } else {
    place(center + horizon, rect(width: w - 2 * 0.3in, height: h - 2 * 0.3in, stroke: 1.5pt + accent(c)))
    place(center + horizon, rect(width: w - 2 * 0.37in, height: h - 2 * 0.37in, stroke: 0.4pt + accent(c)))
    for (a, x, y) in ((top + left, 1, 1), (top + right, -1, 1), (bottom + left, 1, -1), (bottom + right, -1, -1)) {
      place(a, dx: x * 0.43in, dy: y * 0.43in, scale(x: x * 100%, y: y * 100%, box(width: 34pt, height: 34pt, {
        for r in (30pt, 24pt, 9pt) { place(curve(stroke: (if r == 24pt { 0.35pt } else { 0.8pt }) + accent(c), curve.move((0pt, r)), curve.quad((r * 0.15, r * 0.15), (r, 0pt)))) }
        place(dx: 13pt, dy: 13pt, rotate(45deg, rect(width: 4pt, height: 4pt, fill: accent(c))))
      })))
    }
    place(top + center, dy: h * 0.15, block(width: w - 1.3in, align(center, stack(spacing: 18pt, fit-title(c, w - 1.3in, 44pt), image(c.fleuron, width: 1.2in), sub(c, w - 1.7in)))))
    place(bottom + center, dy: -h * 0.19, art(c, w * 0.44))
    place(bottom + center, dy: -h * 0.105, by(c))
  }
})
#let spine(c, w, h) = box(width: w, height: h, fill: ground(c), clip: true, {
  for y in (0.42in, 0.47in) { place(top, dy: y, line(length: w, stroke: 0.6pt + accent(c))); place(bottom, dy: -y, line(length: w, stroke: 0.6pt + accent(c))) }
  // Printers ask for bare spines on very thin books: text would wander onto the covers.
  if w >= 0.3in {
    let s = calc.min(w * 0.42, 16pt)
    place(center + horizon, rotate(90deg, reflow: true, box(width: h - 1.7in, align(center + horizon, {
      text(font: cfont(c), size: s, fill: ink(c), c.title); box(width: 1.4em); text(font: sfont, size: s * 0.62, fill: accent(c), tracking: 0.1em, smallcaps(lower(c.author)))
    }))))
  }
})
#let back(c, w, h) = box(width: w, height: h, fill: ground(c), clip: true, {
  place(center + horizon, rect(width: w - 0.6in, height: h - 0.6in, stroke: 0.5pt + accent(c)))
  place(top + center, dy: h * 0.15, block(width: w - 1.5in, {
    set text(font: sfont, size: 11pt, fill: ink(c), lang: "en"); set par(leading: 0.68em, justify: false, spacing: 0.9em)
    align(center, image(c.fleuron, width: 1.1in)); v(14pt); align(left, c.blurb)
  }))
  place(bottom + center, dy: -0.72in, text(font: sfont, size: 8.5pt, style: "italic", fill: ink(c).transparentize(20%), "Drawn from a real conversation, " + c.span))
})
