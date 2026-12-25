/** Drawing tools shared by every vignette. */
export const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
export const f = (n: number) => n.toFixed(1)
export const line = (x1: number, y1: number, x2: number, y2: number, w = 0.7) => `<path d="M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}" stroke-width="${w}"/>`
export const path = (d: string, w = 1.1, extra = '') => `<path d="${d}" stroke-width="${w}" ${extra}/>`
let clipN = 0
/** Hatch a closed shape with parallel strokes. */
export function hatch(d: string, box: [number, number, number, number], gap: number, angle = 0, w = 0.55, seed = 7) {
  const id = `c${seed}_${clipN++}`, r = rnd(seed), [x, y, X, Y] = box, cx = (x + X) / 2, cy = (y + Y) / 2, R = Math.hypot(X - x, Y - y) / 2
  let s = ''
  for (let t = -R; t <= R; t += gap) { const a = r() * R * 0.12, b = r() * R * 0.12; s += line(cx - R + a, cy + t, cx + R - b, cy + t, w) }
  return `<clipPath id="${id}"><path d="${d}"/></clipPath><g clip-path="url(#${id})"><g transform="rotate(${angle} ${cx} ${cy})">${s}</g></g>`
}
export const ground = (y: number, seed = 3, from = 30, to = 210) => { const r = rnd(seed); let s = ''; for (let i = 0; i < 7; i++) { const c = 120 + (r() - 0.5) * 20, h = (to - from) / 2 * (1 - i * 0.13); s += line(c - h, y + i * 2.6, c + h - r() * 18, y + i * 2.6, 0.6) } return s }
export const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`
export const star = (x: number, y: number, r: number) => `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z" fill="currentColor" stroke="none"/>`
export const waves = (y0: number, n: number, seed: number) => { const r = rnd(seed); let s = ''; for (let i = 0; i < n; i++) { const y = y0 + i * (3 + i * 0.28), h = 88 - Math.abs(i - n * 0.35) * 3; let x = 120 - h + r() * 12, d = `M${f(x)} ${f(y)}`; while (x < 120 + h) { const l = 9 + r() * 14; d += `q${f(l / 2)} ${f(-1.5 - i * 0.16)} ${f(l)} 0`; x += l } s += path(d, 0.6 + i * 0.02) } return s }
export const restart = () => { clipN = 0 }
/** A shape that hides what is behind it. */
export const solid = (d: string, w = 1.1) => `<path d="${d}" stroke-width="${w}" fill="var(--g)"/>`
export const box = (x: number, y: number, w: number, h: number, r = 0) => (r ? `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`)
/** Short strokes between two radii, for rims and bands. */
export const ticks = (cx: number, cy: number, r: number, R: number, from: number, to: number, n: number, w = 0.7) => Array.from({ length: n }, (_, i) => { const a = from + ((to - from) * i) / n; return line(cx + Math.cos(a) * r, cy + Math.sin(a) * r, cx + Math.cos(a) * R, cy + Math.sin(a) * R, w) }).join('')
export const petal = (x: number, y: number, a: number, len: number, wide: number) => { const p = (t: number, l: number) => `${f(x + Math.cos(t) * l)} ${f(y + Math.sin(t) * l)}`; return `M${f(x)} ${f(y)}C${p(a - wide, len * 0.45)} ${p(a - wide * 0.55, len * 0.9)} ${p(a, len)}C${p(a + wide * 0.55, len * 0.9)} ${p(a + wide, len * 0.45)} ${f(x)} ${f(y)}Z` }
/** Draw the left half, and its mirror image. */
export const both = (half: () => string) => `${half()}<g transform="translate(240 0) scale(-1 1)">${half()}</g>`
export const cross = (d: string, b: [number, number, number, number], gap: number) => hatch(d, b, gap, 55, 0.7, 5) + hatch(d, b, gap, -55, 0.7, 6)
export const flame = (x: number, y: number, h: number) => solid(`M${x} ${y - h}C${x + h * 0.12} ${y - h * 0.66} ${x + h * 0.36} ${y - h * 0.45} ${x + h * 0.27} ${y - h * 0.16}Q${x + h * 0.16} ${y} ${x} ${y}Q${x - h * 0.16} ${y} ${x - h * 0.27} ${y - h * 0.16}C${x - h * 0.36} ${y - h * 0.45} ${x - h * 0.04} ${y - h * 0.6} ${x} ${y - h}Z`, 1.2) + path(`M${x} ${y - h * 0.48}Q${x + h * 0.14} ${y - h * 0.24} ${x} ${y - h * 0.08}Q${x - h * 0.14} ${y - h * 0.24} ${x} ${y - h * 0.48}Z`, 0.8)
