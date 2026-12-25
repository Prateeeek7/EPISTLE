#import "cover.typ": *
#let c = json("cover.json")
#let W = c.w * 1in
#let H = c.h * 1in
#let B = 0.125in
#set document(title: c.title, author: c.author)
#if c.mode == "front" {
  set page(width: W, height: H, margin: 0pt); front(c, W, H)
} else if c.mode == "back" {
  set page(width: W, height: H, margin: 0pt); back(c, W, H)
} else {
  // Back, spine and front on one sheet. Panels run past the trim so no edge shows white.
  let S = c.spine * 1in
  set page(width: 2 * W + S + 2 * B, height: H + 2 * B, margin: 0pt, fill: ground(c))
  if c.layout == "photograph" and c.photo != none { place(top + left, dx: B + W + S, image(c.photo, width: W + B, height: H * 0.64 + B, fit: "cover")) }
  place(top + left, dx: B, dy: B, back(c, W, H))
  place(top + left, dx: B + W, dy: B, spine(c, S, H))
  place(top + left, dx: B + W + S, dy: B, front(c, W, H))
}
