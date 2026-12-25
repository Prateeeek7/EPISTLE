import { uid, type Block, type ChapterBody, type ChapterPicture } from './index'

/** `words` are what people really type, in English and Hinglish, so a drawing can find its own place in a chapter. */
export interface Drawing { id: string; label: string; group: string; words: string[] }
const G = (group: string, list: [string, string, string][]): Drawing[] => list.map(([id, label, words]) => ({ id, label, group, words: words.split(' ').filter(Boolean) }))
export const DRAWINGS: Drawing[] = [
  ...G('Love and letters', [
    ['letter', 'Letter', 'letter letters chitthi khat envelope'], ['heart', 'Heart', 'heart dil love pyaar pyar mohabbat'], ['rose', 'Rose', 'rose roses gulab'], ['rings', 'Rings', 'ring rings engagement shaadi shadi wedding marry sagai'],
    ['bouquet', 'Bouquet', 'bouquet flowers phool'], ['quill', 'Quill and ink', 'poem poetry shayari kavita diary'], ['gift', 'Gift', 'gift gifts present surprise tohfa'], ['candle', 'Candle', 'candle candles mombatti dinner'], ['bangles', 'Bangles', 'bangles churi choodi kangan'],
  ]),
  ...G('Nature', [
    ['lotus', 'Lotus', 'lotus kamal'], ['marigold', 'Marigold', 'marigold genda garland'], ['blossom', 'Blossom', 'spring blossom basant'], ['tree', 'Tree', 'tree trees park garden ped'], ['leaf', 'Leaf', 'leaf leaves autumn patta'],
    ['butterfly', 'Butterfly', 'butterfly butterflies titli'], ['bird', 'Bird', 'bird birds chidiya'], ['feather', 'Feather', 'feather pankh'], ['mountains', 'Mountains', 'mountain mountains hills pahad manali trek'], ['sea', 'Sea at sunset', 'sea beach samundar goa sunset'],
  ]),
  ...G('Sky and weather', [
    ['moon', 'Moon', 'moon chaand chand goodnight'], ['stars', 'Stars', 'star stars taare sitare'], ['sun', 'Sun', 'sun sunrise dhoop suraj summer garmi'], ['rain', 'Rain', 'rain raining baarish barish monsoon'], ['umbrella', 'Umbrella', 'umbrella chhata chhatri'],
    ['rainbow', 'Rainbow', 'rainbow indradhanush'], ['snowflake', 'Snowflake', 'snow winter sardi thand'], ['kite', 'Kite', 'kite patang sankranti'],
  ]),
  ...G('Journeys and places', [
    ['train', 'Train', 'train metro railway platform'], ['bus', 'Bus', 'busstop buses'], ['scooter', 'Scooter', 'scooter scooty activa bike ride'], ['bicycle', 'Bicycle', 'bicycle cycle cycling'], ['boat', 'Boat', 'boat naav ghat'], ['plane', 'Paper plane', 'flight plane airport'],
    ['suitcase', 'Suitcase', 'suitcase packing trip travel luggage'], ['ticket', 'Tickets', 'ticket tickets movie cinema concert'], ['road', 'Road', 'road drive raasta rasta'], ['compass', 'Compass', 'direction map location'], ['bridge', 'Bridge', 'bridge pul'], ['city', 'City at night', 'city delhi mumbai bangalore hostel office'], ['monument', 'Marble dome', 'taj agra mahal'],
  ]),
  ...G('Home and everyday', [
    ['cup', 'Cup of chai', 'chai coffee cup cafe'], ['teapot', 'Teapot', 'tea kettle'], ['window', 'Window', 'window khidki'], ['door', 'Door', 'door darwaza ghar'], ['lamp', 'Lamp', 'lamp raat'], ['bench', 'Bench', 'bench waiting canteen'], ['book', 'Open book', 'book books kitaab exam exams padhai study'],
    ['spectacles', 'Spectacles', 'specs glasses chashma'], ['clock', 'Alarm clock', 'alarm clock subah'], ['telephone', 'Telephone', 'call calls phone'], ['key', 'Key', 'key keys chaabi'], ['cat', 'Cat', 'cat billi kitten'],
  ]),
  ...G('Festive days', [['diya', 'Diya', 'diya diwali deepawali'], ['cake', 'Birthday cake', 'birthday cake bday janamdin'], ['balloons', 'Balloons', 'balloon balloons party'], ['fireworks', 'Fireworks', 'fireworks crackers patakhe newyear']]),
  ...G('Pastimes', [['camera', 'Camera', 'photo photos pic pics selfie camera'], ['guitar', 'Guitar', 'guitar'], ['headphones', 'Headphones', 'song songs gaana gana music playlist spotify'], ['icecream', 'Ice cream', 'icecream kulfi dessert']]),
]
const BY_ID = new Map(DRAWINGS.map((d) => [d.id, d]))
export const drawingLabel = (id: string) => BY_ID.get(id)?.label ?? 'Drawing'
const tokens = (t: string) => t.toLowerCase().replace(/ice cream/g, 'icecream').replace(/new year/g, 'newyear').match(/[\p{L}\p{M}]+/gu) ?? []

/** Drawings whose subject comes up in the text, most often mentioned first. No AI is involved. */
export function suggestDrawings(text: string, max = 6): string[] {
  const n = new Map<string, number>(); for (const t of tokens(text)) n.set(t, (n.get(t) ?? 0) + 1)
  return DRAWINGS.map((d) => ({ id: d.id, hits: d.words.reduce((s, w) => s + Math.min(3, n.get(w) ?? 0), 0) })).filter((x) => x.hits).sort((a, b) => b.hits - a.hits).slice(0, max).map((x) => x.id)
}

export const MAX_PICTURES = 12
export interface PictureInfo { seq: (mediaId: string) => number | null; caption: (mediaId: string) => string; said?: (seq: number) => string }
const same = (a: ChapterPicture, b: ChapterPicture) => a.kind === b.kind && a.ref === b.ref
const isPicture = (b?: Block) => b?.type === 'photo' || b?.type === 'illustration'
const seqsOf = (b: Block) => (b.type === 'prose' ? b.sources : b.type === 'excerpt' ? b.seqs : [])

export function picturesIn(blocks: Block[]): ChapterPicture[] {
  const all = blocks.flatMap((b): ChapterPicture[] => (b.type === 'photo' ? b.mediaIds.map((ref) => ({ kind: 'photo', ref })) : b.type === 'illustration' && b.motif && !b.mediaId ? [{ kind: 'drawing', ref: b.motif }] : []))
  return all.filter((p, i) => all.findIndex((x) => same(x, p)) === i).slice(0, MAX_PICTURES)
}
/** Never directly after the opening paragraph's first line, never two in a row, and as far from other pictures as the chapter allows. */
function openSpot(blocks: Block[]): number {
  let best = blocks.length, room = -1
  for (let i = 1; i <= blocks.length; i++) {
    if (blocks[i - 1]!.type !== 'prose' && blocks[i - 1]!.type !== 'excerpt') continue
    if (isPicture(blocks[i])) continue
    let near = Math.min(i, blocks.length - i + 0.5)
    blocks.forEach((b, k) => { if (isPicture(b)) near = Math.min(near, k < i ? i - k - 0.5 : k - i + 0.5) })
    if (near > room) { best = i; room = near }
  }
  return best
}
/** Put chosen pictures where they belong: photographs beside the messages they were sent with, drawings beside the words that name them. */
export function placePictures(blocks: Block[], pictures: ChapterPicture[], info: PictureInfo): Block[] {
  const out = [...blocks]
  if (!out.length) return out
  const photos = pictures.filter((p) => p.kind === 'photo').map((p) => ({ ...p, seq: info.seq(p.ref) })).sort((a, b) => (a.seq ?? Infinity) - (b.seq ?? Infinity))
  for (const p of photos) {
    let at = -1, d = Infinity
    if (p.seq !== null) out.forEach((b, i) => { for (const s of seqsOf(b)) if (Math.abs(s - p.seq!) < d) { d = Math.abs(s - p.seq!); at = i } })
    if (at < 0) { out.splice(openSpot(out), 0, { id: uid(), type: 'photo', mediaIds: [p.ref], layout: 'inset', caption: info.caption(p.ref) }); continue }
    const next = out[at + 1], last = next?.type === 'photo' ? info.seq(next.mediaIds.at(-1)!) : null
    // Photographs sent together are shown together.
    if (next?.type === 'photo' && next.mediaIds.length < 4 && last !== null && Math.abs(last - p.seq!) <= 6) { out[at + 1] = { ...next, mediaIds: [...next.mediaIds, p.ref], layout: 'collage' }; continue }
    let i = at + 1; while (isPicture(out[i])) i++
    out.splice(i, 0, { id: uid(), type: 'photo', mediaIds: [p.ref], layout: 'inset', caption: info.caption(p.ref) })
  }
  for (const p of pictures.filter((x) => x.kind === 'drawing')) {
    const words = new Set(BY_ID.get(p.ref)?.words)
    let at = out.findIndex((b, i) => (b.type === 'prose' || b.type === 'excerpt') && !isPicture(out[i + 1]) && !isPicture(out[i - 1]) && tokens(b.type === 'prose' ? b.text : b.seqs.map((s) => info.said?.(s) ?? '').join(' ')).some((t) => words.has(t))) + 1
    if (!at) at = openSpot(out)
    out.splice(at, 0, { id: uid(), type: 'illustration', motif: p.ref, mediaId: null, caption: '' })
  }
  return out
}
/** Change a chapter's selection. Text already written keeps its place; only the pictures that changed move. */
export function choosePictures(body: ChapterBody, next: ChapterPicture[], info: PictureInfo): ChapterBody {
  const pictures = next.slice(0, MAX_PICTURES), had = picturesIn(body.blocks), gone = had.filter((h) => !pictures.some((p) => same(p, h)))
  const kept = body.blocks.flatMap((b): Block[] => {
    if (b.type === 'illustration' && !b.mediaId && gone.some((g) => g.kind === 'drawing' && g.ref === b.motif)) return []
    if (b.type !== 'photo') return [b]
    const mediaIds = b.mediaIds.filter((m) => !gone.some((g) => g.kind === 'photo' && g.ref === m))
    return !mediaIds.length ? [] : mediaIds.length === b.mediaIds.length ? [b] : [{ ...b, mediaIds, layout: mediaIds.length > 1 ? b.layout : 'inset' }]
  })
  return { ...body, pictureMode: 'chosen', pictures, blocks: placePictures(kept, pictures.filter((p) => !had.some((h) => same(h, p))), info) }
}
/** After a picture is added or removed on the page itself, the selection follows. */
export const followPage = (body: ChapterBody): ChapterBody => (body.pictureMode === 'chosen' && body.blocks.length ? { ...body, pictures: picturesIn(body.blocks) } : body)
