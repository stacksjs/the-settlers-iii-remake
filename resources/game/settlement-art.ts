import type { XY } from './pixel-brushes'
import { brass, brushes, ink, oak, shade, straw, wood } from './pixel-brushes'

// Original map art for the two factions without a building atlas. All coordinates
// share a ground anchor. The same pixels serve the menu, preview, site and map.
const common = new Set([
  'castle', 'small-tower', 'large-tower', 'lookout-tower', 'barracks', 'healers-hut',
  'small-residence', 'medium-residence', 'large-residence', 'small-temple', 'large-temple',
  'storage', 'woodcutter', 'forester', 'stonecutter', 'sawmill', 'fisher', 'waterworks',
  'grain-farm', 'mill', 'bakery', 'pig-farm', 'slaughterhouse', 'coal-mine', 'iron-mine',
  'gold-mine', 'iron-smelter', 'gold-smelter', 'toolsmith', 'weaponsmith', 'shipyard',
  'harbor', 'donkey-farm', 'marketplace',
])
const regional = {
  egyptian: new Set(['brewery', 'gem-mine']),
  asian: new Set(['rice-farm', 'distillery', 'gunpowder-maker', 'sulfur-mine']),
}
const ores: Record<string, string> = { coal: '#46414b', iron: '#ba6344', gold: '#ffca20', gem: '#18d5aa', sulfur: '#f1e652' }

function paint(ctx: CanvasRenderingContext2D, id: string, asian: boolean, team: string) {
  const { dot, line, face, oval, wheel } = brushes(ctx)
  const wall = asian ? '#e6d5ac' : '#e6b263', dark = asian ? '#968064' : '#9e6739'
  const trim = asian ? '#b32e18' : '#126774'
  const roof = asian ? '#225051' : '#ca8537', ridge = asian ? '#68a9a0' : straw
  function flag(x: number, y: number) {
    dot(x, y - 15, ink, 2, 16)
    dot(x, y - 15, straw, 1, 14)
    face(team, [x + 1, y - 15], [x + 13, y - 12], [x + 8, y - 10], [x + 11, y - 7], [x + 1, y - 9])
    dot(x + 2, y - 14, '#ffffff99', 1, 5)
    oval(x, y - 16, 1, 1, brass)
  }
  function beam(x: number, y: number, h: number, color = trim) {
    dot(x - 2, y - h, ink, 5, h + 1)
    dot(x - 1, y - h, color, 3, h)
    dot(x - 1, y - h, '#ffffff66', 1, h)
    dot(x - 1, y - 3, brass, 3)
    dot(x - 1, y - h + 2, straw, 3)
  }
  // Paired sunlit and shaded faces, with staggered joints and a doorway.
  function room(x: number, y: number, w: number, h: number, door = false) {
    const d = w / 2, t = y - h
    face(wall, [x - w, t - d], [x, t], [x, y], [x - w, y - d])
    face(dark, [x, t], [x + w, t - d], [x + w, y - d], [x, y])
    for (const side of [-1, 1]) {
      for (let j = 4; j < h; j += 5) {
        line([x, y - j], [x + side * w, y - j - d], '#40231166')
        line([x, y - j + 1], [x + side * w, y - j - d + 1], '#fff0b855')
        for (let i = 3 + j % 2 * 5; i < w; i += 10) dot(x + side * i, y - j - i / 2 + 1, '#4e321e66', 1, 4)
      }
      for (let i = 6; i < w - 2; i += 7) {
        dot(x + i * side - 1, t + 4 - i / 2, ink, 3, 6)
        dot(x + i * side - 1, t + 9 - i / 2, straw, 3)
      }
      beam(x + side * w, y - d, h)
      line([x, y - 2], [x + side * w, y - 2 - d], shade, 2)
    }
    beam(x, y, h)
    if (door) {
      const a = x - Math.floor(w / 2), b = y - w / 4
      face(ink, [a - 6, b - 3], [a - 6, b - 14], [a - 1, b - 16], [a + 5, b - 10], [a + 5, b + 2])
      for (let i = -4; i < 4; i += 2) dot(a + i, b - 9 + i / 2, wood, 1, 9)
      line([a - 5, b - 7], [a + 4, b - 3], oak)
      dot(a + 1, b - 4, brass, 2, 2)
    }
  }
  function eaves(x: number, y: number, w: number, tall = 10) {
    const d = Math.round(w * 0.46), peak: XY = [x, y - d - tall]
    for (const side of [-1, 1]) {
      const end: XY = [x + side * w, y - d - (asian ? 5 : 0)]
      const bend: XY = [x + side * (w - 6), y - d + 3]
      face(side < 0 ? roof : asian ? '#173338' : '#995326', [x, y], bend, end, peak)
      if (asian) {
        for (let i = 2; i < w - 4; i += 4)
          line([x + side * i, y - i * 0.46], [x + side * i * 0.45, peak[1] + i * 0.18], '#75b2a17a')
      }
      line([x, y], bend, ink, 5)
      line([x, y], bend, trim, 3)
      line([x, y - 2], [bend[0], bend[1] - 2], ridge, 2)
      line(bend, end, ridge, 2)
      line(end, peak, side < 0 ? ridge : dark)
      dot(end[0] - 1, end[1] - 2, brass, 3, 3)
    }
    dot(x - 1, peak[1] - 3, brass, 3, 4)
  }
  function tower(x: number, y: number, w: number, h: number, banner = true) {
    room(x, y, w, h, true)
    const t = y - h
    room(x, t + 3, w + 4, 14)
    if (asian) eaves(x, t - 9, w + 10)
    else {
      const b = t - 11, r = w + 6
      face('#8b5931', [x - r, b - r / 2], [x, b - r], [x + r, b - r / 2], [x, b])
      for (const side of [-1, 1]) {
        line([x, b + 2], [x + side * r, b + 2 - r / 2], trim, 3)
        line([x, b], [x + side * r, b - r / 2], straw, 2)
        for (let i = 0; i <= r; i += 6) {
          dot(x + i * side - 2, b - 6 - i / 2, ink, 5, 6)
          dot(x + i * side - 2, b - 6 - i / 2, side < 0 ? wall : dark, 4, 5)
          dot(x + i * side - 2, b - 6 - i / 2, straw, 4)
        }
      }
    }
    if (banner) flag(x, t - (asian ? 24 + w / 2 : 13 + w / 2))
  }
  function pot(x: number, y: number, color = '#b55228') {
    oval(x, y - 5, 5, 6, ink)
    oval(x, y - 5, 4, 5, color)
    dot(x - 3, y - 7, straw, 1, 4)
    oval(x, y - 10, 4, 2, brass)
    oval(x, y - 10, 3, 1, shade)
  }
  function logs(x: number, y: number) {
    for (const [u, v] of [[0, 0], [6, 3], [3, -5]] as XY[]) {
      line([x + u, y + v], [x + u + 17, y + v - 8], ink, 7)
      line([x + u, y + v], [x + u + 17, y + v - 8], wood, 5)
      line([x + u, y + v - 1], [x + u + 17, y + v - 9], oak)
      oval(x + u, y + v, 2, 3, straw)
      dot(x + u, y + v, shade)
    }
  }
  function mast(x: number, y: number, height: number) {
    beam(x, y, height, wood)
    face('#f7dcab', [x + 2, y - height], [x + 15, y - 12], [x + 2, y - 6])
    line([x + 3, y - 10], [x + 12, y - 14], trim, 2)
  }
  function fire(x: number, y: number) {
    oval(x, y, 8, 4, ink)
    for (let i = -5; i <= 5; i += 2) {
      const h = 5 + ((i + 5) * 7) % 8
      dot(x + i, y - h, '#f55312', 2, h)
      dot(x + i, y - h + 4, '#ffb122', 2, h - 3)
    }
    dot(x - 3, y - 3, '#fff3a0', 7, 4)
  }
  const fort = id === 'castle', large = id.startsWith('large-')
  const w = fort ? 47 : large ? 39 : 32
  oval(56, 94, w + 5, 13, '#24160255')
  oval(55, 94, w, 11, '#28191266')
  if (fort) {
    tower(55, 80, 16, 30)
    room(55, 101, 32, 25, true)
    eaves(55, 77, 34, 6)
    for (const x of [26, 84]) tower(x, 97, 12, 24, false)
    room(55, 111, 14, 19, true)
    eaves(55, 93, 18, 5)
    dot(51, 94, team, 8, 5)
    return
  }
  if (id === 'lookout-tower') {
    for (const s of [-1, 1]) {
      const x = 55 + s * 13
      line([x, 96], [55 - s * 11, 57], ink, 4)
      line([x, 96], [55 - s * 11, 57], oak, 2)
      beam(x, 98, 44, wood)
    }
    for (let j = 0; j < 10; j++) dot(50, 99 - 4 * j, straw, 10, 2)
    beam(50, 102, 45, wood)
    beam(60, 102, 45, wood)
    room(55, 63, 16, 15)
    eaves(55, 49, 22)
    flag(55, 27)
    return
  }
  if (id.endsWith('-tower')) {
    if (large) {
      room(55, 106, 28, 14, true)
      eaves(55, 94, 33, 4)
    }
    tower(55, large ? 91 : 101, large ? 20 : 14, large ? 33 : 27)
    return
  }
  if (id.endsWith('-temple')) {
    const tiers = large ? 4 : 2
    if (asian) {
      for (let i = 0; i < tiers; i++) {
        room(55, 105 - 16 * i, 26 - 4 * i, 15, !i)
        eaves(55, 93 - 16 * i, 33 - 4 * i)
      }
      flag(55, 89 - 16 * tiers)
    }
    else {
      const r = large ? 44 : 33, y = large ? 29 : 50
      face('#efc277', [55 - r, 86], [55, y], [55, 107])
      face('#aa6635', [55, 107], [55, y], [55 + r, 86])
      for (let j = 0; j < 11; j++) {
        const t = j / 11
        for (const side of [-1, 1])
          line([55, 106 - t * (106 - y)], [55 + side * r * (1 - t), 86 - t * (86 - y)], j === 2 ? trim : '#63311d88', j === 2 ? 3 : 1)
      }
      room(48, 109, 12, 16, true)
      eaves(48, 93, 15, 4)
      oval(55, y, 5, 5, brass)
      oval(54, y - 1, 3, 3, straw)
      flag(55, y - 3)
    }
    return
  }
  if (id === 'storage' || id === 'marketplace' || id === 'harbor' || id === 'shipyard') {
    const water = id === 'harbor' || id === 'shipyard'
    for (let i = 0; i < 14; i++) line([17 + i * 3, 87 + i * 1.5], [55 + i * 3, 68 + i * 1.5], i % 2 ? oak : wood, 3)
    if (water) {
      mast(55, 90, 40)
      face(wood, [25, 76], [52, 86], [89, 67], [77, 89], [51, 99], [34, 92])
      line([26, 77], [52, 87], straw, 2)
      line([52, 87], [87, 69], straw, 2)
      if (id === 'shipyard') {
        for (let j = 0; j < 5; j++) beam(56 + j * 5, 97 - 2 * j, 17, oak)
        logs(28, 99)
      }
      else {
        beam(28, 94, 38)
        line([25, 56], [48, 45], ink, 4)
        line([25, 56], [48, 45], oak, 2)
        dot(46, 46, ink, 1, 21)
        pot(46, 75)
      }
      flag(55, 49)
    }
    else {
      if (id === 'marketplace') {
        for (const x of [28, 82]) beam(x, 91, 28, wood)
        for (let i = 0; i < 10; i++) {
          const x = 23 + i * 6, y = 62 + Math.min(i, 9 - i) * 2
          face(i % 2 ? trim : straw, [x, y], [55, 44], [x + 6, y], [x + 6, y + 6], [x, y + 6])
        }
      }
      logs(29, 90)
      logs(49, 99)
      for (const x of [68, 78, 88]) pot(x, 94 - (x - 68) / 2, x === 78 ? trim : wood)
      flag(55, id === 'storage' ? 73 : 44)
    }
    return
  }
  const mine = id.endsWith('-mine'), forge = id.endsWith('-smelter') || id.endsWith('smith') || id === 'bakery' || id === 'gunpowder-maker'
  const home = id.endsWith('-residence'), high = home && id !== 'small-residence'
  const farm = id.endsWith('-farm'), mill = id === 'mill'
  const radius = large ? 32 : high || id === 'barracks' ? 26 : farm ? 17 : 20
  const x = mill ? 46 : farm ? 47 : 55, y = farm ? 89 : 100
  const h = mine ? 17 : mill ? 37 : 22, top = y - h
  if (forge) {
    room(73, 82, 9, 46)
    room(73, 40, 11, 7)
    oval(73, 29, 7, 3, ink)
  }
  room(x, y, radius, h, true)
  eaves(x, top + 2, radius + 5, mine ? 4 : 10)
  if (high) {
    room(x, top - 7, radius - 5, 17)
    eaves(x, top - 23, radius)
    if (large) {
      room(x, top - 35, 12, 11)
      eaves(x, top - 45, 16, 5)
    }
  }
  flag(x - 7, top - (large ? 56 : high ? 40 : 13))
  if (mine) {
    const ore = ores[id.split('-')[0]!]!
    for (const u of [31, 44]) beam(u, u === 31 ? 93 : 99, 21, wood)
    line([29, 71], [48, 79], oak, 4)
    dot(30, 70, ore, 9, 4)
    for (let i = 0; i < 9; i++) {
      const a = 64 + i * 7 % 22, b = 98 - i
      oval(a, b, 5, 4, shade)
      oval(a - 1, b - 1, 4, 3, ore)
      dot(a - 2, b - 3, '#ffffff99', 3)
    }
  }
  else if (forge) {
    const smith = id.endsWith('smith')
    room(72, 101, 12, 13)
    fire(72, 89)
    if (smith) {
      line([32, 98], [32, 63], ink, 5)
      line([32, 98], [32, 63], oak, 2)
      if (id === 'weaponsmith') {
        face('#ced7da', [29, 74], [32, 52], [35, 74])
        dot(26, 74, brass, 13, 3)
      }
      else dot(24, 62, '#839598', 17, 8)
    }
    else if (id === 'bakery') for (let i = 0; i < 4; i++) oval(34 + i * 5, 97 + 2 * i, 4, 2, straw)
    else if (id === 'gunpowder-maker') {
      pot(36, 98, '#383039')
      pot(44, 102, '#585156')
    }
    else for (let j = 0; j < 4; j++) dot(31 + 4 * j, 94 + j * 2, id === 'gold-smelter' ? '#ffd121' : '#a1b0bd', 10, 3)
  }
  else if (farm) {
    for (let j = 0; j < 3; j++) line([46, 101 - 4 * j], [88, 81 - 4 * j], oak, 2)
    for (const a of [46, 67, 88]) beam(a, 103 - (a - 46) / 2, 13, wood)
    if (id === 'rice-farm' || id === 'grain-farm') {
      const rice = id === 'rice-farm'
      for (let j = 0; j < 23; j++) {
        const a = 47 + j * 7 % 39, b = 110 - (a - 46) / 2 - j % 5
        line([a, b], [a - 3, b - 9], rice ? '#689b22' : brass, 2)
        line([a, b], [a + 1, b - 12], rice ? '#afd946' : straw)
      }
    }
    else {
      const pig = id === 'pig-farm', hide = pig ? '#efaa85' : '#998777'
      for (const a of [62, 81]) {
        const b = a === 62 ? 99 : 90
        dot(a - 5, b, ink, 2, 7)
        dot(a + 4, b, ink, 2, 7)
        oval(a, b, 8, 5, hide)
        dot(a - 9, b - 4, hide, 6, 6)
        dot(a - 8, b - 3, ink)
        dot(a - 6, b - (pig ? 6 : 11), hide, 2, pig ? 2 : 8)
      }
    }
  }
  else if (mill) {
    for (const [u, v] of [[-26, -14], [15, -28], [26, 14], [-15, 28]] as XY[]) {
      line([57, 56], [57 + u, 56 + v], shade, 3)
      face('#f8dfb1', [57 + u, 56 + v], [57 + u - v / 4, 56 + v + u / 4], [57 + u / 3, 56 + v / 3])
    }
    oval(57, 56, 4, 4, brass)
  }
  else if (id === 'woodcutter' || id === 'sawmill') {
    logs(28, 98)
    if (id === 'sawmill') {
      wheel(74, 89, 12, 14)
      for (let j = 0; j < 4; j++) line([49, 107 - 3 * j], [73, 96 - 3 * j], j % 2 ? oak : straw, 3)
    }
  }
  else if (id === 'forester' || id === 'healers-hut') {
    for (const a of [30, 76, 84]) {
      beam(a, 96, 18, wood)
      for (let j = 0; j < 3; j++) oval(a, 80 - j * 5, 9 - j * 2, 6, ['#27582b', '#559327', '#97c345'][j]!)
    }
    if (id === 'healers-hut') {
      dot(46, 72, '#f2e3cd', 17, 16)
      dot(48, 78, '#b82716', 13, 4)
      dot(53, 74, '#b82716', 4, 12)
    }
  }
  else if (id === 'stonecutter') {
    for (const a of [28, 41, 54, 67]) room(a, 103 - Math.abs(49 - a) / 2, 7, 7)
    wheel(76, 89, 7, 10)
  }
  else if (id === 'fisher') {
    mast(74, 96, 34)
    for (let j = 0; j < 4; j++) oval(55 + j * 4, 102 - j * 2, 5, 2, '#86b8c8')
  }
  else if (id === 'waterworks') {
    wheel(77, 87, 12, 16)
    oval(45, 101, 15, 6, shade)
    oval(45, 100, 13, 4, '#4bafd1')
    dot(37, 99, '#c0f7ff', 10)
  }
  else if (id === 'barracks') {
    for (const a of [32, 39, 46, 69, 76, 83]) {
      line([a, 97], [a - 3, 68], wood, 2)
      face('#bbcace', [a - 6, 72], [a - 4, 61], [a, 72])
    }
    for (const a of [37, 76]) {
      oval(a, 90, 8, 11, brass)
      oval(a, 90, 6, 9, team)
      oval(a, 90, 2, 3, straw)
    }
  }
  else if (id === 'slaughterhouse') {
    for (let i = 0; i < 4; i++) {
      dot(62 + i * 4, 77 - i * 2, ink, 1, 7)
      oval(62 + i * 4, 85 - i * 2, 2, 6, '#a32b1e')
    }
  }
  else if (id === 'distillery' || id === 'brewery') {
    if (id === 'distillery') {
      oval(74, 87, 12, 14, '#a1532a')
      oval(70, 82, 5, 6, '#eb9e4b')
      line([74, 74], [74, 61], brass, 5)
      line([74, 61], [90, 72], brass, 3)
      pot(90, 90, trim)
    }
    for (const a of [28, 38, 48]) pot(a, 94 + (a - 28) / 2)
  }
}

// Crop once around the ground anchor so even low buildings fill their menu tile.
function draw(doc: Document, id: string, asian: boolean, color: string) {
  const image = doc.createElement('canvas')
  const w = 112, h = 124
  image.width = w
  image.height = h
  const ctx = image.getContext('2d')!
  paint(ctx, id, asian, color)
  const data = ctx.getImageData(0, 0, w, h)
  const bytes = data.data
  let left = w, right = -1, top = h, bottom = -1
  for (let y = 0, idx = 3; y < h; y++) {
    for (let x = 0; x < w; x++, idx += 4) {
      if (!bytes[idx]) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
  }
  if (right < left) return { image, offsetX: -55, offsetY: -94 }
  image.width = right + 1 - left
  image.height = bottom + 1 - top
  ctx.putImageData(data, -left, -top)
  return { image, offsetX: left - 55, offsetY: top - 94 }
}

export function createSettlementArt(doc: Document) {
  const cache = new Map<string, ReturnType<typeof draw>>()
  const iconUrls = new Map<string, string | null>()
  function retire(key: string) {
    const { image } = cache.get(key)!
    image.width = image.height = 0
    cache.delete(key)
  }
  function surface(key: string, color: string) {
    const match = /^(?:building|site):(egyptian|asian)\/([a-z-]+)$/.exec(key)
    if (!match) return null
    const civ = match[1] as keyof typeof regional, id = match[2]!
    if (!common.has(id) && !regional[civ].has(id)) return null
    const name = civ + '/' + id + ':' + color
    let art = cache.get(name)
    if (art) {
      cache.delete(name)
      cache.set(name, art)
    }
    else {
      if (cache.size >= 128) retire(cache.keys().next().value!)
      art = draw(doc, id, civ === 'asian', color)
      cache.set(name, art)
    }
    return art
  }
  return {
    surface,
    icon(key: string): string | null {
      const cached = iconUrls.get(key)
      if (cached !== undefined) return cached
      const url = surface(key, brass)?.image.toDataURL() ?? null
      iconUrls.set(key, url)
      return url
    },
    dispose() { for (const key of cache.keys()) retire(key); iconUrls.clear() },
  }
}
