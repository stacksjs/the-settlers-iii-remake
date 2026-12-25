import type { XY } from './pixel-brushes'
import { brass, brushes, ink, oak, shade, straw, wood } from './pixel-brushes'

/** Locally drawn workshop and vehicle sprites for missing atlas entries.
 * Coordinates are integer pixels. Ridges, wheels and the iron rims stay crisp
 * at the same zoom as the rest of the settlement. */
const halls = ['catapult-hall', 'ballista-hall', 'cannon-hall', 'gong-hall']
const engines = ['catapult', 'ballista', 'cannon', 'war-gong']

function workshop(ctx: CanvasRenderingContext2D, id: string, color: string) {
  const { dot, line, face, oval, wheel } = brushes(ctx)
  const river = id === 'ballista-hall', tile = id === 'cannon-hall', palm = id === 'gong-hall'
  oval(32, 44, 29, 9, '#23170877')
  face('#615141', [4, 40], [30, 29], [57, 39], [33, 54])
  face(palm ? wood : river ? '#e6b669' : '#c9b294', [9, 20], [33, 30], [33, 50], [9, 39])
  face(palm ? shade : river ? '#a36c33' : '#776050', [33, 30], [53, 20], [53, 39], [33, 50])
  // Alternating courses of masonry, or log ends on the timber workshop.
  for (let i = 0; i < 5; i++) {
    const y = 22 + i * 4
    line([10, y], [32, y + 10], palm ? shade : '#855a39')
    line([10, y + 1], [32, y + 11], palm ? oak : '#efd397')
    line([34, y + 10], [52, y], '#4d3929')
    for (let x = 12 + i % 2 * 4; x < 32; x += 8) dot(x, y + 2 + (x - 10) * 0.45, '#694933', 1, 3)
  }
  for (const [x, y] of [[9, 38], [32, 48], [51, 38]] as XY[]) {
    dot(x, y - 18, ink, 3, 20)
    dot(x, y - 17, tile ? '#b22d16' : wood, 2, 16)
    dot(x, y - 17, tile ? '#ff8950' : oak, 1, 16)
    dot(x, y - 3, brass, 3)
  }
  face(ink, [15, 41], [15, 30], [19, 28], [25, 31], [28, 36], [28, 47])
  line([16, 40], [26, 45], wood, 2)
  line([16, 41], [26, 46], oak)
  dot(17, 33, '#8c3b15', 5, 5)
  dot(18, 34, '#ff8a16', 3, 4)
  dot(19, 36, '#fff69a', 2, 2)
  for (let x = 37; x <= 46; x += 3) dot(x, 33 - (x - 37) / 2, ink, 2, 6)
  if (river) {
    for (let i = 0; i < 3; i++) {
      const a = 6 + i * 4, y = 20 - i * 5
      face('#f0c67e', [a, y], [32, 8], [59 - a + 6, y], [33, y + 11 - i * 2])
      face(i === 1 ? '#20645f' : '#b17a39', [a, y], [33, y + 11 - i * 2], [65 - a, y], [64 - a, y + 4], [33, y + 15 - i * 2], [a + 1, y + 4])
      line([a + 1, y + 1], [32, y + 12 - i * 2], i === 1 ? '#53c4aa' : straw)
    }
  }
  else {
    const ridge = tile ? '#588777' : palm ? '#aab05c' : '#ea8c51'
    const slope = tile ? '#234941' : palm ? '#52662c' : '#a04422'
    const eave = tile ? 18 : 24
    face(shade, [5, eave], [26, 5], [33, 34], [13, 27])
    face(slope, [26, 5], [48, 13], [58, eave], [53, 26], [33, 36])
    face(slope, [5, eave], [26, 5], [48, 13], [33, 34], [13, 27])
    for (let i = 0; i < 8; i++) {
      const x = 7 + 3 * i, y = 23 + i * 1.4
      line([26 + 3 * i, 6 + i], [x, y], ridge)
      line([27 + 3 * i, 7 + i], [x + 1, y], palm ? '#7e923b' : shade)
      if (!palm) for (let j = 1; j < 4; j++) dot(x + j * 5, y - 5 * j, slope, 2)
    }
    line([25, 5], [48, 13], shade, 3)
    line([25, 4], [48, 12], straw)
    line([6, eave], [13, 26], ridge)
    line([13, 26], [33, 35], oak)
    line([34, 35], [53, 25], shade)
    if (tile) for (const [x, y] of [[5, 17], [48, 11], [58, 17], [33, 33]] as XY[]) dot(x, y - 2, straw, 2, 3)
  }
  wheel(41, 44, 5, 6)
  for (let i = 0; i < 3; i++) {
    line([48, 46 - i * 2], [57, 41 - i * 2], shade, 2)
    line([48, 45 - i * 2], [57, 40 - i * 2], oak)
    dot(48, 45 - i * 2, straw)
  }
  dot(38, 2, ink, 2, 16)
  dot(38, 2, straw, 1, 15)
  face(color, [40, 2], [51, 4], [47, 6], [49, 9], [40, 8])
  dot(40, 3, '#fff6da', 1, 4)
}

// Sprite direction is the simulation direction rotated by three steps.
const headings: XY[] = [[-0.5, 1], [-1, 0], [-0.5, -1], [0.5, -1], [1, 0], [0.5, 1]]
function vehicle(ctx: CanvasRenderingContext2D, id: string, frame: number, color: string) {
  const { dot, line, oval, wheel } = brushes(ctx)
  const [dx, dy] = headings[frame]!
  const at = (front: number, side: number, up: number): XY => [20 + dx * front - dy * side, 28 + 0.5 * (dy * front + dx * side) - up]
  function beam(a: XY, b: XY) {
    line(a, b, ink, 4)
    line(a, b, wood, 2)
    line([a[0], a[1] - 1], [b[0], b[1] - 1], oak)
  }
  oval(20, 29, 14, 5, '#27150688')
  const near = Math.sign(dx) * 5
  for (const d of [-6, 6]) wheel(...at(d, -near, 3), 3, 4)
  for (const side of [-4, 0, 4]) beam(at(-9, side, 5), at(9, side, 5))
  beam(at(6, -5, 6), at(6, 5, 6))
  if (id === 'catapult') {
    for (const side of [-near, near]) {
      beam(at(-6, side, 6), at(2, side, 14))
      beam(at(6, side, 6), at(2, side, 14))
    }
    beam(at(2, -5, 14), at(2, 5, 14))
    beam(at(7, 0, 9), at(-9, 0, 19))
    oval(...at(-9, 0, 21), 3, 3, ink)
    oval(...at(-9, 0, 22), 2, 2, '#8f8574')
    beam(at(-9, -3, 19), at(-9, 3, 19))
    line(at(-9, 0, 18), at(-7, near, 6), straw)
  }
  else if (id === 'ballista') {
    beam(at(-6, 0, 7), at(5, 0, 11))
    for (const side of [-1, 1]) {
      beam(at(6, 0, 11), at(5, side * 8, 12))
      beam(at(5, side * 8, 12), at(2, side * 12, 12))
      line(at(2, side * 12, 12), at(-8, 0, 11), straw)
    }
    line(at(-9, 0, 11), at(14, 0, 13), ink, 3)
    line(at(-9, 0, 12), at(14, 0, 14), oak)
    oval(...at(14, 0, 14), 2, 1, '#dbdfca')
  }
  else if (id === 'cannon') {
    const a = at(-5, 0, 9), b = at(12, 0, 14)
    line(a, b, ink, 8)
    line(a, b, '#915b23', 6)
    line(at(-5, 0, 11), at(12, 0, 16), straw, 2)
    for (const d of [-4, 2, 12]) {
      const p = at(d, 0, 10.5 + d * 0.29)
      oval(...p, 3, 4, ink)
      oval(...p, 2, 3, brass)
      if (d === 12) oval(...at(13, 0, 14), 1, 2, ink)
    }
  }
  else {
    for (const side of [-7, 7]) beam(at(0, side, 5), at(0, side, 22))
    beam(at(0, -9, 22), at(0, 9, 22))
    const p = at(2, 0, 14)
    oval(...p, 7, 8, ink)
    oval(...p, 6, 7, brass)
    oval(...p, 5, 6, '#97501d')
    oval(...p, 4, 5, '#f8c45a')
    oval(...at(4, 0, 14), 2, 3, shade)
    dot(...at(4, 0, 15), straw)
  }
  for (const d of [-6, 6]) wheel(...at(d, near, 3), Math.abs(dx) === 1 ? 4 : 3, 4)
  const [x, y] = at(-8, near, 8)
  dot(x - 3, y - 3, ink, 6, 6)
  dot(x - 2, y - 2, color, 4, 4)
  dot(x - 2, y - 2, straw, 1, 3)
}

export function createSiegeArt(doc: Document) {
  const cache = new Map<string, HTMLCanvasElement>()
  let cachedIcons: Record<string, string> | null = null
  function retire(key: string) {
    const canvas = cache.get(key)!
    canvas.width = canvas.height = 0
    cache.delete(key)
  }
  function surface(key: string, frame: number, color: string) {
    const hall = key.startsWith('building:') || key.startsWith('site:')
    const id = key.slice(Math.max(key.lastIndexOf('/'), key.indexOf(':')) + 1)
    if (hall ? !halls.includes(id) : !key.startsWith('siege:') || !engines.includes(id)) return null
    const direction = hall ? 0 : frame % 6
    const name = `${id}:${direction}:${color}`
    let image = cache.get(name)
    if (image) {
      cache.delete(name)
      cache.set(name, image)
    }
    else {
      if (cache.size >= 96) retire(cache.keys().next().value!)
      image = doc.createElement('canvas')
      image.width = hall ? 64 : 40
      image.height = hall ? 56 : 36
      const ctx = image.getContext('2d')!
      if (hall) workshop(ctx, id, color)
      else vehicle(ctx, id, direction, color)
      cache.set(name, image)
    }
    return { image, offsetX: hall ? -32 : -20, offsetY: hall ? -43 : -28 }
  }
  return {
    surface,
    icons: () => cachedIcons ??= Object.fromEntries(halls.map(id => [id, surface('building:' + id, 0, brass)!.image.toDataURL()])),
    dispose() { for (const key of cache.keys()) retire(key); cachedIcons = null },
  }
}
