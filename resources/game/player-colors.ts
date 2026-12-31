// Palette from the pinned reference MapDrawContext. Its first 20 slots were
// copied by that author from an original editor screenshot; the final 12 are
// remake additions. These are not measured Gold runtime pixel colors.
export type RGB = readonly [number, number, number]
const colors: readonly RGB[] = [
  [247, 16, 0],
  [16, 140, 247],
  [247, 247, 0],
  [41, 181, 82],
  [247, 140, 0],
  [0, 247, 247],
  [247, 0, 247],
  [41, 41, 41],
  [247, 247, 247],
  [0, 16, 247],
  [206, 74, 16],
  [140, 140, 140],
  [173, 8, 222],
  [0, 107, 0],
  [247, 189, 189],
  [132, 239, 165],
  [156, 8, 49],
  [206, 140, 231],
  [247, 206, 148],
  [140, 189, 239],
  [186, 255, 69],
  [205, 9, 115],
  [217, 241, 175],
  [110, 0, 95],
  [163, 197, 3],
  [100, 179, 185],
  [179, 246, 251],
  [142, 89, 43],
  [142, 136, 43],
  [217, 224, 255],
  [212, 212, 212],
  [255, 87, 143],
]
export const PLAYER_PALETTE: readonly RGB[] = Object.freeze(colors.map(color => Object.freeze(color)))
/** Okabe-Ito colorblind-safe faction palette (deuteranopia, protanopia, tritanopia distinct). */
export const COLORBLIND_PLAYER_PALETTE: readonly RGB[] = Object.freeze([
  Object.freeze([0, 114, 178] as const), // Strong Blue
  Object.freeze([230, 159, 0] as const), // Vivid Orange
  Object.freeze([0, 158, 115] as const), // Bluish Green
  Object.freeze([204, 121, 167] as const), // Reddish Purple
  Object.freeze([86, 180, 233] as const), // Sky Blue
  Object.freeze([213, 94, 0] as const), // Vermilion
  Object.freeze([240, 228, 66] as const), // Bright Yellow
  Object.freeze([235, 235, 235] as const), // White
])
let colorblindEnabled = false
export function setColorblindMode(enabled: boolean): void { colorblindEnabled = enabled }
export function isColorblindMode(): boolean { return colorblindEnabled }
export const NEUTRAL_RGB: RGB = Object.freeze([0, 0, 0])
export const DEFAULT_PLAYER_SLOTS: readonly number[] = Object.freeze(Array.from({ length: 20 }, (_, index) => index))
export const playerColorReferences = [
  'jsettlers.graphics/src/main/java/jsettlers/graphics/map/MapDrawContext.java',
  'go.graphics.swing/src/main/glsl/go/graphics/swing/gl33/unified.frag',
] as const
export interface PlayerSlotEntry { readonly id: string, readonly digest: string, readonly slots: readonly number[] }
export type PlayerSlotCatalog = readonly PlayerSlotEntry[]

export function paletteRGB(slot: number): RGB {
  if (!Number.isInteger(slot) || slot < 0 || slot >= PLAYER_PALETTE.length) throw new RangeError('Invalid player palette slot')
  if (colorblindEnabled) return COLORBLIND_PLAYER_PALETTE[slot % COLORBLIND_PLAYER_PALETTE.length]!
  return PLAYER_PALETTE[slot]!
}
export function playerRGB(slots: readonly number[], player: number): RGB {
  if (!Number.isInteger(player) || player < 0) throw new RangeError('Invalid player identity')
  return player === 0 ? NEUTRAL_RGB : paletteRGB(slots[player - 1] ?? -1)
}
export const playerCSS = (slots: readonly number[], player: number): string => `rgb(${playerRGB(slots, player).join(',')})`

/** Validate immutable presentation metadata independently from simulation saves. */
export function validatePlayerSlotCatalog(raw: unknown): PlayerSlotCatalog {
  if (!Array.isArray(raw) || raw.length > 1000) throw new Error('Invalid original player-color catalog')
  const seen = new Set<string>()
  return Object.freeze(raw.map(entry => {
    if (!entry || typeof entry.id !== 'string' || !entry.id.startsWith('demo:') || entry.id.length > 300
      || typeof entry.digest !== 'string' || !/^[a-f0-9]{64}$/.test(entry.digest)
      || !Array.isArray(entry.slots) || !entry.slots.length || entry.slots.length > 20
      || entry.slots.some((slot: unknown) => !Number.isInteger(slot) || Number(slot) < 0 || Number(slot) >= 32)
      || new Set(entry.slots).size !== entry.slots.length || seen.has(entry.id + ':' + entry.digest)) throw new Error('Invalid original player-color catalog')
    seen.add(entry.id + ':' + entry.digest)
    return Object.freeze({ id: entry.id, digest: entry.digest, slots: Object.freeze([...entry.slots] as number[]) })
  }))
}

/** Original content resolves by exact identity, retaining filtered original slots.
 * The Roman v1 mapping is immutable. New civilization support needs a new content
 * identity rather than reinterpreting the ids stored by existing saves/replays. */
export function playerSlotsForContent(content: { id: string, digest: string }, count: number, catalog: PlayerSlotCatalog): readonly number[] {
  if (!Number.isInteger(count) || count < 1 || count > 20) throw new RangeError('Invalid player count')
  const entry = catalog.find(entry => entry.id === content.id && entry.digest === content.digest)
  if (entry) {
    if (entry.slots.length < count) throw new Error('Original map player-color mapping has too few players')
    return Object.freeze(entry.slots.slice(0, count))
  }
  // Generated missions, editor scenarios and local uploads use the in-game seat order.
  // Bundled originals still require the exact catalog mapping above.
  const generatedMission = /^(?:campaign:[a-z0-9-]+|custom-scenario|high-meadow-v1)$/.test(content.id) && /^seed:\d+$/.test(content.digest)
  const uploadedMap = /^user-map:[a-z0-9-]{1,48}$/.test(content.id) && /^[a-f0-9]{64}$/.test(content.digest)
  if (generatedMission || uploadedMap || /^generated(?:-\d+)?$/.test(content.id) || /^rival-\d+-elimination-v1$/.test(content.id) || /^duel-\d+-v[12]$/.test(content.id)) return Object.freeze(DEFAULT_PLAYER_SLOTS.slice(0, count))
  throw new Error('Player colors for this saved content are unavailable. Update its content files.')
}

/** Grayscale multiplication mirrors the reference torso shader, with byte
 * rounding for the browser's RGBA8 target. Source masks remain unchanged. */
export function colorTorsoPixels(gray: Uint8ClampedArray, slot: number): Uint8ClampedArray<ArrayBuffer> {
  if (gray.length % 4) throw new Error('Invalid torso pixel buffer')
  const rgb = paletteRGB(slot), pixels = new Uint8ClampedArray(gray)
  const r = rgb[0], g = rgb[1], b = rgb[2]
  for (let p = 0; p < gray.length; p += 4) {
    if (!gray[p + 3]) continue
    const v = gray[p]!
    if (v !== gray[p + 1] || v !== gray[p + 2]) throw new Error('Torso mask is not grayscale')
    pixels[p] = Math.round(v * r / 255)
    pixels[p + 1] = Math.round(v * g / 255)
    pixels[p + 2] = Math.round(v * b / 255)
  }
  return pixels
}

const torsoLutCache = new Map<number, { r: Uint8Array, g: Uint8Array, b: Uint8Array }>()
function torsoLutFor(slot: number): { r: Uint8Array, g: Uint8Array, b: Uint8Array } {
  const key = (slot << 1) | (colorblindEnabled ? 1 : 0)
  let lut = torsoLutCache.get(key)
  if (!lut) {
    const rgb = paletteRGB(slot)
    const r = new Uint8Array(256), g = new Uint8Array(256), b = new Uint8Array(256)
    const rr = rgb[0], gg = rgb[1], bb = rgb[2]
    for (let v = 0; v < 256; v++) {
      r[v] = Math.round(v * rr / 255)
      g[v] = Math.round(v * gg / 255)
      b[v] = Math.round(v * bb / 255)
    }
    lut = { r, g, b }
    torsoLutCache.set(key, lut)
  }
  return lut
}

/** In-place variant of colorTorsoPixels for ImageData buffers already owned by the caller. */
export function colorTorsoPixelsInPlace(pixels: Uint8ClampedArray, slot: number): void {
  if (pixels.length % 4) throw new Error('Invalid torso pixel buffer')
  const { r, g, b } = torsoLutFor(slot)
  for (let p = 0; p < pixels.length; p += 4) {
    if (!pixels[p + 3]) continue
    const v = pixels[p]!
    if (v !== pixels[p + 1] || v !== pixels[p + 2]) throw new Error('Torso mask is not grayscale')
    pixels[p] = r[v]!
    pixels[p + 1] = g[v]!
    pixels[p + 2] = b[v]!
  }
}

/** Original sprites whose source may provide a separate player-color layer. */
export const isPlayerSprite = (key: string): boolean => {
  const base = key.replace(/^(?:amazon|egyptian|asian)\//, '')
  return base === 'border-post' || base === 'worker' || base === 'priest' || base.startsWith('carry:') || base.startsWith('soldier:') || base.startsWith('strike:') || ['geologist', 'geologist-survey-1', 'geologist-survey-2'].includes(base)
}
