import { DEFAULT_PLAYER_SLOTS, NEUTRAL_RGB, PLAYER_PALETTE, playerRGB } from './player-colors'
import type { RGB } from './player-colors'
import type { Observation, PlayerView, Point, Session } from './engine'
import { hostile } from './engine/diplomacy'
import { wordsOf } from './engine/perception'

// The overview map (manual: Menus in the Game, The Overview Map). It is drawn
// only from what the player may know: explored terrain, visible borders,
// and the buildings and settlers in the player's view. The map is sheared
// the way the playing area is, so the view rectangle matches the screen.

export type TerritoryMode = 'players' | 'simple' | 'topographic' | 'resources'
export type SettlerMode = 'military' | 'all' | 'none'
export interface MinimapOptions { territory: TerritoryMode, settlers: SettlerMode, buildings: boolean }

const TERRAIN: Record<string, [number, number, number]> = {
  grass: [86, 128, 58], water: [46, 86, 140], mountain: [118, 112, 104], desert: [196, 170, 112], moor: [96, 82, 58], swamp: [62, 82, 60], snow: [226, 230, 236], sand: [208, 190, 140],
}
const LAND: RGB = [96, 120, 70], SEA: RGB = [46, 86, 140], UNKNOWN: RGB = [10, 16, 14]
export const PLAYER_RGB = [NEUTRAL_RGB, ...PLAYER_PALETTE]
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1
const packRGBA = LITTLE_ENDIAN
  ? (r: number, g: number, b: number): number => (0xFF000000 | (b << 16) | (g << 8) | r) >>> 0
  : (r: number, g: number, b: number): number => ((r << 24) | (g << 16) | (b << 8) | 0xFF) >>> 0
const fogChannel = (c: number, bias: number): number => Math.round((c * 165 + bias) / 255)
const packRGB = (rgb: RGB): number => packRGBA(rgb[0], rgb[1], rgb[2])
const packFogRGB = (rgb: RGB): number => packRGBA(fogChannel(rgb[0], 900), fogChannel(rgb[1], 1440), fogChannel(rgb[2], 1260))
const packOwnerTerrain = (terrain: RGB, pr: RGB, border: boolean): number => border
  ? packRGBA(
      Math.round((terrain[0] * 60 + pr[0] * 195) / 255),
      Math.round((terrain[1] * 60 + pr[1] * 195) / 255),
      Math.round((terrain[2] * 60 + pr[2] * 195) / 255),
    )
  : packRGBA(
      Math.round((terrain[0] * 188 + pr[0] * 67) / 255),
      Math.round((terrain[1] * 188 + pr[1] * 67) / 255),
      Math.round((terrain[2] * 188 + pr[2] * 67) / 255),
    )
const packOwnerTerrainFog = (terrain: RGB, pr: RGB, border: boolean): number => {
  const r = border ? Math.round((terrain[0] * 60 + pr[0] * 195) / 255) : Math.round((terrain[0] * 188 + pr[0] * 67) / 255)
  const g = border ? Math.round((terrain[1] * 60 + pr[1] * 195) / 255) : Math.round((terrain[1] * 188 + pr[1] * 67) / 255)
  const b = border ? Math.round((terrain[2] * 60 + pr[2] * 195) / 255) : Math.round((terrain[2] * 188 + pr[2] * 67) / 255)
  return packRGBA(fogChannel(r, 900), fogChannel(g, 1440), fogChannel(b, 1260))
}
const packARGB = (r: number, g: number, b: number): number => ((0xFF << 24) | (r << 16) | (g << 8) | b) >>> 0
const packFogARGB = (rgb: RGB): number => packARGB(fogChannel(rgb[0], 900), fogChannel(rgb[1], 1440), fogChannel(rgb[2], 1260))
const packOwnerTerrainArgb = (terrain: RGB, pr: RGB, border: boolean): number => border
  ? packARGB(
      Math.round((terrain[0] * 60 + pr[0] * 195) / 255),
      Math.round((terrain[1] * 60 + pr[1] * 195) / 255),
      Math.round((terrain[2] * 60 + pr[2] * 195) / 255),
    )
  : packARGB(
      Math.round((terrain[0] * 188 + pr[0] * 67) / 255),
      Math.round((terrain[1] * 188 + pr[1] * 67) / 255),
      Math.round((terrain[2] * 188 + pr[2] * 67) / 255),
    )
const packOwnerTerrainFogArgb = (terrain: RGB, pr: RGB, border: boolean): number => {
  const r = border ? Math.round((terrain[0] * 60 + pr[0] * 195) / 255) : Math.round((terrain[0] * 188 + pr[0] * 67) / 255)
  const g = border ? Math.round((terrain[1] * 60 + pr[1] * 195) / 255) : Math.round((terrain[1] * 188 + pr[1] * 67) / 255)
  const b = border ? Math.round((terrain[2] * 60 + pr[2] * 195) / 255) : Math.round((terrain[2] * 188 + pr[2] * 67) / 255)
  return packARGB(fogChannel(r, 900), fogChannel(g, 1440), fogChannel(b, 1260))
}
const PACK_UNKNOWN = packRGB(UNKNOWN)
const PACK_LAND_VIS = packRGB(LAND), PACK_LAND_FOG = packFogRGB(LAND)
const PACK_SEA_VIS = packRGB(SEA), PACK_SEA_FOG = packFogRGB(SEA)
const ARGB_UNKNOWN = packARGB(UNKNOWN[0], UNKNOWN[1], UNKNOWN[2])
const ARGB_LAND_VIS = packARGB(LAND[0], LAND[1], LAND[2]), ARGB_LAND_FOG = packFogARGB(LAND)
const ARGB_SEA_VIS = packARGB(SEA[0], SEA[1], SEA[2]), ARGB_SEA_FOG = packFogARGB(SEA)
const RESOURCE_BEACONS: Record<string, number> = {
  goldore: packRGB([255, 214, 82]),
  ironore: packRGB([125, 211, 252]),
  coal: packRGB([251, 146, 60]),
  gems: packRGB([74, 222, 128]),
  sulfur: packRGB([232, 121, 249]),
  fish: packRGB([56, 189, 248]),
}
const RESOURCE_BEACONS_ARGB: Record<string, number> = {
  goldore: packARGB(255, 214, 82),
  ironore: packARGB(125, 211, 252),
  coal: packARGB(251, 146, 60),
  gems: packARGB(74, 222, 128),
  sulfur: packARGB(232, 121, 249),
  fish: packARGB(56, 189, 248),
}

/** Pixel size of the sheared overview for a map. */
export const minimapSize = (width: number, height: number): { width: number, height: number } => ({ width: width + Math.ceil(height / 2), height })
/** Where a tile lands on the overview, and back. */
export const toMinimap = (p: Point, height: number): Point => ({ x: p.x - Math.floor(p.y / 2) + Math.ceil(height / 2), y: p.y })
export const fromMinimap = (p: Point, height: number): Point => ({ x: p.x + Math.floor(p.y / 2) - Math.ceil(height / 2), y: p.y })

interface TerrainPalette {
  water: Set<string>
  topoRgb: Map<string, RGB>
  topoVis: Map<string, number>
  topoFog: Map<string, number>
  waterByIndex: Uint8Array
  topoRgbByIndex: RGB[]
  topoVisByIndex: Uint32Array
  topoFogByIndex: Uint32Array
  topoArgbVisByIndex: Uint32Array
  topoArgbFogByIndex: Uint32Array
  rgbaOwnerCache: Map<number, { fillVis: Uint32Array, borderVis: Uint32Array, fillFog: Uint32Array, borderFog: Uint32Array }>
  argbOwnerCache: Map<number, { fillVis: Uint32Array, borderVis: Uint32Array, fillFog: Uint32Array, borderFog: Uint32Array }>
}
const PALETTES = new WeakMap<Observation['rules'], TerrainPalette>()
function terrainPalette(rules: Observation['rules']): TerrainPalette {
  let cached = PALETTES.get(rules)
  if (cached) return cached
  const water = new Set<string>()
  const topoRgb = new Map<string, RGB>()
  const topoVis = new Map<string, number>()
  const topoFog = new Map<string, number>()
  const count = rules.terrain.length
  const waterByIndex = new Uint8Array(count)
  const topoRgbByIndex: RGB[] = new Array(count)
  const topoVisByIndex = new Uint32Array(count)
  const topoFogByIndex = new Uint32Array(count)
  const topoArgbVisByIndex = new Uint32Array(count)
  const topoArgbFogByIndex = new Uint32Array(count)
  for (let i = 0; i < count; i++) {
    const t = rules.terrain[i]!
    let rgb: RGB
    if (t.water) { water.add(t.id); waterByIndex[i] = 1 }
    if (t.landscape) {
      const hex = t.landscape.color
      rgb = [
        Number.parseInt(hex.slice(1, 3), 16),
        Number.parseInt(hex.slice(3, 5), 16),
        Number.parseInt(hex.slice(5, 7), 16),
      ]
    }
    else rgb = TERRAIN[t.id] ?? LAND
    const vis = packRGB(rgb), fog = packFogRGB(rgb)
    topoRgb.set(t.id, rgb)
    topoVis.set(t.id, vis)
    topoFog.set(t.id, fog)
    topoRgbByIndex[i] = rgb
    topoVisByIndex[i] = vis
    topoFogByIndex[i] = fog
    topoArgbVisByIndex[i] = packARGB(rgb[0], rgb[1], rgb[2])
    topoArgbFogByIndex[i] = packFogARGB(rgb)
  }
  cached = {
    water, topoRgb, topoVis, topoFog, waterByIndex, topoRgbByIndex, topoVisByIndex, topoFogByIndex, topoArgbVisByIndex, topoArgbFogByIndex,
    rgbaOwnerCache: new Map(), argbOwnerCache: new Map(),
  }
  PALETTES.set(rules, cached)
  return cached
}

function ownerTerrainLut(
  palette: TerrainPalette,
  rgb: RGB,
  argb: boolean,
): { fillVis: Uint32Array, borderVis: Uint32Array, fillFog: Uint32Array, borderFog: Uint32Array } {
  const key = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2]
  const cache = argb ? palette.argbOwnerCache : palette.rgbaOwnerCache
  let entry = cache.get(key)
  if (!entry) {
    const count = palette.topoRgbByIndex.length
    const fillVis = new Uint32Array(count + 1)
    const borderVis = new Uint32Array(count + 1)
    const fillFog = new Uint32Array(count + 1)
    const borderFog = new Uint32Array(count + 1)
    const packVis = argb ? packOwnerTerrainArgb : packOwnerTerrain
    const packFog = argb ? packOwnerTerrainFogArgb : packOwnerTerrainFog
    for (let i = 0; i < count; i++) {
      const base = palette.topoRgbByIndex[i]!
      fillVis[i] = packVis(base, rgb, false)
      borderVis[i] = packVis(base, rgb, true)
      fillFog[i] = packFog(base, rgb, false)
      borderFog[i] = packFog(base, rgb, true)
    }
    fillVis[count] = packVis(LAND, rgb, false)
    borderVis[count] = packVis(LAND, rgb, true)
    fillFog[count] = packFog(LAND, rgb, false)
    borderFog[count] = packFog(LAND, rgb, true)
    entry = { fillVis, borderVis, fillFog, borderFog }
    cache.set(key, entry)
  }
  return entry
}

/** RGBA pixels of the overview map for one player's observation. */
export function minimapPixels(o: Observation, options: MinimapOptions, slots: readonly number[] = DEFAULT_PLAYER_SLOTS): Uint8ClampedArray<ArrayBuffer> {
  const width = o.width, height = o.height
  const halfHeight = Math.ceil(height / 2)
  const outWidth = width + halfHeight
  const pixels = new Uint8ClampedArray(outWidth * height * 4)
  const out32 = new Uint32Array(pixels.buffer, pixels.byteOffset, outWidth * height)
  const palette = terrainPalette(o.rules)
  const { water, topoRgb, topoVis, topoFog, waterByIndex, topoVisByIndex, topoFogByIndex } = palette
  const tc = o.terrainCode
  const ownerArr = o.view.owner, visibleArr = o.view.visible
  const isTopo = options.territory === 'topographic' || options.territory === 'resources', isPlayers = options.territory === 'players', isResources = options.territory === 'resources'
  const me = o.player
  const ownerOpaque: number[] = []
  const ownerRgb: RGB[] = []
  const ownerLuts: ReturnType<typeof ownerTerrainLut>[] = []
  const opaqueFor = (owner: number): number => {
    let v = ownerOpaque[owner]
    if (v === undefined) {
      const rgb = playerRGB(slots, owner)
      v = packRGB(rgb)
      ownerOpaque[owner] = v
      ownerRgb[owner] = rgb
    }
    return v
  }
  const rgbFor = (owner: number): RGB => {
    let rgb = ownerRgb[owner]
    if (rgb === undefined) { opaqueFor(owner); rgb = ownerRgb[owner]! }
    return rgb
  }
  const lutFor = (owner: number) => {
    let lut = ownerLuts[owner]
    if (lut === undefined) {
      lut = ownerTerrainLut(palette, rgbFor(owner), false)
      ownerLuts[owner] = lut
    }
    return lut
  }
  if (isPlayers) opaqueFor(me)

  if (tc) {
    const fallbackIdx = palette.topoRgbByIndex.length
    if (isTopo) {
      for (let y = 0; y < height; y++) {
        const tileRow = y * width
        const pixelRow = y * outWidth - (y >> 1) + halfHeight
        for (let x = 0; x < width; x++) {
          const t = tileRow + x
          const code = tc(t)
          if (code < 0) { out32[pixelRow + x] = PACK_UNKNOWN; continue }
          out32[pixelRow + x] = visibleArr[t] === 1
            ? (topoVisByIndex[code] ?? PACK_LAND_VIS)
            : (topoFogByIndex[code] ?? PACK_LAND_FOG)
        }
      }
    }
    else if (isPlayers) {
      const meLut = lutFor(me)
      for (let y = 0; y < height; y++) {
        const tileRow = y * width
        const pixelRow = y * outWidth - (y >> 1) + halfHeight
        const edgeY = y === 0 || y === height - 1
        for (let x = 0; x < width; x++) {
          const t = tileRow + x
          const code = tc(t)
          if (code < 0) { out32[pixelRow + x] = PACK_UNKNOWN; continue }
          const vis = visibleArr[t] === 1
          if (waterByIndex[code] === 1) { out32[pixelRow + x] = vis ? PACK_SEA_VIS : PACK_SEA_FOG; continue }
          const idx = code < fallbackIdx ? code : fallbackIdx
          const owner = ownerArr[t]!
          if (owner === 0) {
            out32[pixelRow + x] = vis ? (topoVisByIndex[code] ?? PACK_LAND_VIS) : (topoFogByIndex[code] ?? PACK_LAND_FOG)
            continue
          }
          if (!vis && owner !== me) {
            out32[pixelRow + x] = topoFogByIndex[code] ?? PACK_LAND_FOG
            continue
          }
          const isBorder = edgeY || x === 0 || x === width - 1
            || ownerArr[t - 1] !== owner || ownerArr[t + 1] !== owner
            || ownerArr[t - width] !== owner || ownerArr[t + width] !== owner
          if (vis) {
            const lut = owner === me ? meLut : lutFor(owner)
            out32[pixelRow + x] = isBorder ? lut.borderVis[idx]! : lut.fillVis[idx]!
          }
          else {
            out32[pixelRow + x] = isBorder ? meLut.borderFog[idx]! : meLut.fillFog[idx]!
          }
        }
      }
    }
    else {
      for (let y = 0; y < height; y++) {
        const tileRow = y * width
        const pixelRow = y * outWidth - (y >> 1) + halfHeight
        for (let x = 0; x < width; x++) {
          const t = tileRow + x
          const code = tc(t)
          if (code < 0) { out32[pixelRow + x] = PACK_UNKNOWN; continue }
          const vis = visibleArr[t] === 1
          out32[pixelRow + x] = waterByIndex[code] === 1
            ? (vis ? PACK_SEA_VIS : PACK_SEA_FOG)
            : (vis ? PACK_LAND_VIS : PACK_LAND_FOG)
        }
      }
    }
  }
  else if (isTopo) {
    for (let y = 0; y < height; y++) {
      const tileRow = y * width
      const pixelRow = y * outWidth - (y >> 1) + halfHeight
      for (let x = 0; x < width; x++) {
        const t = tileRow + x
        const terrain = o.terrain(t)
        if (terrain === null) { out32[pixelRow + x] = PACK_UNKNOWN; continue }
        out32[pixelRow + x] = visibleArr[t] === 1
          ? (topoVis.get(terrain) ?? PACK_LAND_VIS)
          : (topoFog.get(terrain) ?? PACK_LAND_FOG)
      }
    }
  }
  else if (isPlayers) {
    for (let y = 0; y < height; y++) {
      const tileRow = y * width
      const pixelRow = y * outWidth - (y >> 1) + halfHeight
      for (let x = 0; x < width; x++) {
        const t = tileRow + x
        const terrain = o.terrain(t)
        if (terrain === null) { out32[pixelRow + x] = PACK_UNKNOWN; continue }
        const vis = visibleArr[t] === 1
        if (water.has(terrain)) { out32[pixelRow + x] = vis ? PACK_SEA_VIS : PACK_SEA_FOG; continue }
        const baseRgb = topoRgb.get(terrain) ?? LAND
        // The view tracks current ownership even under fog. Avoid showing a
        // rival's new territory before a scout can see it.
        const owner = ownerArr[t]!
        const isBorder = owner > 0 && (
          x === 0 || x === width - 1 || y === 0 || y === height - 1
          || ownerArr[t - 1] !== owner || ownerArr[t + 1] !== owner
          || ownerArr[t - width] !== owner || ownerArr[t + width] !== owner
        )
        if (vis) out32[pixelRow + x] = owner ? packOwnerTerrain(baseRgb, rgbFor(owner), isBorder) : (topoVis.get(terrain) ?? PACK_LAND_VIS)
        else out32[pixelRow + x] = owner === me ? packOwnerTerrainFog(baseRgb, rgbFor(me), isBorder) : (topoFog.get(terrain) ?? PACK_LAND_FOG)
      }
    }
  }
  else {
    for (let y = 0; y < height; y++) {
      const tileRow = y * width
      const pixelRow = y * outWidth - (y >> 1) + halfHeight
      for (let x = 0; x < width; x++) {
        const t = tileRow + x
        const terrain = o.terrain(t)
        if (terrain === null) { out32[pixelRow + x] = PACK_UNKNOWN; continue }
        const vis = visibleArr[t] === 1
        out32[pixelRow + x] = water.has(terrain)
          ? (vis ? PACK_SEA_VIS : PACK_SEA_FOG)
          : (vis ? PACK_LAND_VIS : PACK_LAND_FOG)
      }
    }
  }
  const putOpaque = (x: number, y: number, packed: number): void => {
    const mx = x - (y >> 1) + halfHeight
    if (mx < 0 || y < 0 || mx >= outWidth || y >= height) return
    out32[y * outWidth + mx] = packed
  }
  if (options.buildings) {
    const drawBuilding = (b: { x: number, y: number, owner: number }): void => {
      const packed = opaqueFor(b.owner)
      const maxY = b.y + 1 < height ? b.y + 1 : height - 1
      const maxX = b.x + 1 < width ? b.x + 1 : width - 1
      for (let y = b.y; y <= maxY; y++) {
        for (let x = b.x; x <= maxX; x++) {
          if (o.explored(y * width + x)) putOpaque(x, y, packed)
        }
      }
    }
    if (o.view.remembered) for (const b of o.view.remembered.buildings) drawBuilding(b)
    for (const b of o.view.buildings) drawBuilding(b)
  }
  if (options.settlers !== 'none') {
    const militaryOnly = options.settlers === 'military'
    for (const s of o.view.settlers) {
      if (s.inside || (militaryOnly && s.rank === undefined)) continue
      putOpaque(s.x, s.y, opaqueFor(s.owner))
    }
  }
  if (isResources) {
    for (const sign of o.view.signs) {
      if (!sign.good || sign.amount <= 0) continue
      const color = RESOURCE_BEACONS[sign.good]
      if (color === undefined) continue
      const sx = sign.tile % width, sy = (sign.tile - sx) / width
      putOpaque(sx, sy, color)
      putOpaque(sx + 1, sy, color)
      putOpaque(sx, sy + 1, color)
      putOpaque(sx + 1, sy + 1, color)
    }
  }
  return pixels
}

interface MinimapTerrainCache {
  key: string
  buf: Uint32Array
}
const minimapTerrainCaches = new WeakMap<Session, MinimapTerrainCache>()

/** Direct session minimap projection matching minimapPixels(observe(session, player), ...) bit-for-bit without cloning PlayerView. */
export function minimapPixelsForSession(
  session: Session,
  playerId: number,
  options: MinimapOptions,
  slots: readonly number[] = DEFAULT_PLAYER_SLOTS,
  reuse?: Uint8ClampedArray<ArrayBuffer>,
): Uint8ClampedArray<ArrayBuffer> {
  const { state, rules, context } = session, { map } = state
  const viewer = state.players[playerId - 1]!
  const width = map.width, height = map.height
  const halfHeight = Math.ceil(height / 2)
  const outWidth = width + halfHeight
  const pixelCount = outWidth * height
  const byteLen = pixelCount * 4
  const pixels = reuse && reuse.length === byteLen ? reuse : new Uint8ClampedArray(byteLen)
  const out32 = new Uint32Array(pixels.buffer, pixels.byteOffset, pixelCount)
  const { waterByIndex, topoRgbByIndex, topoVisByIndex, topoFogByIndex } = terrainPalette(rules)
  const explored = viewer.explored, visible = viewer.visible, ownerArr = map.owner
  const mapTerrain = map.terrain, memTerrain = viewer.memory?.terrain
  const isTopo = options.territory === 'topographic' || options.territory === 'resources', isPlayers = options.territory === 'players', isResources = options.territory === 'resources'
  const isObserver = viewer.controller === 'observer'
  const ownerOpaque: number[] = []
  const ownerRgb: RGB[] = []
  const opaqueFor = (owner: number): number => {
    let v = ownerOpaque[owner]
    if (v === undefined) {
      const rgb = playerRGB(slots, owner)
      v = packRGB(rgb)
      ownerOpaque[owner] = v
      ownerRgb[owner] = rgb
    }
    return v
  }
  const rgbFor = (owner: number): RGB => {
    let rgb = ownerRgb[owner]
    if (rgb === undefined) { opaqueFor(owner); rgb = ownerRgb[owner]! }
    return rgb
  }
  if (isPlayers) opaqueFor(playerId)

  // Cache the static terrain + fog + ownership layer on live reuse redraws between
  // visibility/navigation revisions so moving units/buildings stamp via one memcpy.
  const useCache = Boolean(reuse && reuse.length === byteLen)
  const visBucket = Math.floor((state.tick - 1) / rules.visibility.interval)
  const slotsKey = isPlayers ? slots.join(',') : ''
  const terrainKey = useCache ? `${playerId}:${options.territory}:${state.navigation}:${visBucket}:${slotsKey}` : ''
  const cached = useCache ? minimapTerrainCaches.get(session) : undefined
  if (useCache && cached && cached.key === terrainKey && cached.buf.length === pixelCount) {
    out32.set(cached.buf)
  }
  else {
    if (reuse && reuse.length === byteLen) out32.fill(0)
    const expWords = (width & 3) === 0 ? wordsOf(explored) : null
    if (isTopo) {
    const topoLen = topoVisByIndex.length
    for (let y = 0; y < height; y++) {
      const tileRow = y * width
      const pixelRow = y * outWidth - (y >> 1) + halfHeight
      for (let x = 0; x < width; x++) {
        if (expWords && (x & 3) === 0 && expWords[(tileRow + x) >> 2] === 0) {
          const p = pixelRow + x
          out32[p] = PACK_UNKNOWN; out32[p + 1] = PACK_UNKNOWN; out32[p + 2] = PACK_UNKNOWN; out32[p + 3] = PACK_UNKNOWN
          x += 3
          continue
        }
        const t = tileRow + x
        if (explored[t] !== 1) { out32[pixelRow + x] = PACK_UNKNOWN; continue }
        const vis = visible[t] === 1
        const kind = !vis && memTerrain ? memTerrain[t]! : mapTerrain[t]!
        out32[pixelRow + x] = kind < topoLen
          ? (vis ? topoVisByIndex[kind]! : topoFogByIndex[kind]!)
          : (vis ? PACK_LAND_VIS : PACK_LAND_FOG)
      }
    }
  }
  else if (isPlayers) {
    const palette = terrainPalette(rules)
    const topoLen = topoRgbByIndex.length
    const ownerLuts: ({ fillVis: Uint32Array, borderVis: Uint32Array, fillFog: Uint32Array, borderFog: Uint32Array } | undefined)[] = []
    const lutFor = (owner: number) => ownerLuts[owner] ?? (ownerLuts[owner] = ownerTerrainLut(palette, rgbFor(owner), false))
    const meLut = lutFor(playerId)
    const visWords = expWords ? new Uint32Array(visible.buffer, visible.byteOffset, visible.byteLength >> 2) : null
    const ownWords = expWords ? wordsOf(ownerArr) : null
    const terrWords = expWords ? new Uint32Array(mapTerrain.buffer, mapTerrain.byteOffset, mapTerrain.byteLength >> 2) : null
    const memTerrWords = expWords && memTerrain ? new Uint32Array(memTerrain.buffer, memTerrain.byteOffset, memTerrain.byteLength >> 2) : null
    let lastOwner = playerId, lastLut = meLut
    for (let y = 0; y < height; y++) {
      const tileRow = y * width
      const pixelRow = y * outWidth - (y >> 1) + halfHeight
      const edgeY = y === 0 || y === height - 1
      for (let x = 0; x < width; x++) {
        if (expWords && (x & 3) === 0) {
          const wi = (tileRow + x) >> 2
          const ew = expWords[wi]!
          if (ew === 0) {
            const p = pixelRow + x
            out32[p] = PACK_UNKNOWN; out32[p + 1] = PACK_UNKNOWN; out32[p + 2] = PACK_UNKNOWN; out32[p + 3] = PACK_UNKNOWN
            x += 3
            continue
          }
          if (ew === 0x01010101) {
            const vw = visWords![wi]!
            if (vw === 0x01010101) {
              const tw = terrWords![wi]!, k0 = tw & 0xFF
              if (waterByIndex[k0] === 1 && tw === ((k0 * 0x01010101) >>> 0)) {
                const p = pixelRow + x
                out32[p] = PACK_SEA_VIS; out32[p + 1] = PACK_SEA_VIS; out32[p + 2] = PACK_SEA_VIS; out32[p + 3] = PACK_SEA_VIS
                x += 3
                continue
              }
              if (ownWords![wi] === 0) {
                const p = pixelRow + x
                const k1 = (tw >>> 8) & 0xFF, k2 = (tw >>> 16) & 0xFF, k3 = tw >>> 24
                out32[p] = waterByIndex[k0] === 1 ? PACK_SEA_VIS : (k0 < topoLen ? topoVisByIndex[k0]! : PACK_LAND_VIS)
                out32[p + 1] = waterByIndex[k1] === 1 ? PACK_SEA_VIS : (k1 < topoLen ? topoVisByIndex[k1]! : PACK_LAND_VIS)
                out32[p + 2] = waterByIndex[k2] === 1 ? PACK_SEA_VIS : (k2 < topoLen ? topoVisByIndex[k2]! : PACK_LAND_VIS)
                out32[p + 3] = waterByIndex[k3] === 1 ? PACK_SEA_VIS : (k3 < topoLen ? topoVisByIndex[k3]! : PACK_LAND_VIS)
                x += 3
                continue
              }
            }
            else if (vw === 0) {
              const tw = (memTerrWords ?? terrWords)![wi]!, k0 = tw & 0xFF
              if (waterByIndex[k0] === 1 && tw === ((k0 * 0x01010101) >>> 0)) {
                const p = pixelRow + x
                out32[p] = PACK_SEA_FOG; out32[p + 1] = PACK_SEA_FOG; out32[p + 2] = PACK_SEA_FOG; out32[p + 3] = PACK_SEA_FOG
                x += 3
                continue
              }
              if (ownWords![wi] === 0) {
                const p = pixelRow + x
                const k1 = (tw >>> 8) & 0xFF, k2 = (tw >>> 16) & 0xFF, k3 = tw >>> 24
                out32[p] = waterByIndex[k0] === 1 ? PACK_SEA_FOG : (k0 < topoLen ? topoFogByIndex[k0]! : PACK_LAND_FOG)
                out32[p + 1] = waterByIndex[k1] === 1 ? PACK_SEA_FOG : (k1 < topoLen ? topoFogByIndex[k1]! : PACK_LAND_FOG)
                out32[p + 2] = waterByIndex[k2] === 1 ? PACK_SEA_FOG : (k2 < topoLen ? topoFogByIndex[k2]! : PACK_LAND_FOG)
                out32[p + 3] = waterByIndex[k3] === 1 ? PACK_SEA_FOG : (k3 < topoLen ? topoFogByIndex[k3]! : PACK_LAND_FOG)
                x += 3
                continue
              }
            }
          }
        }
        const t = tileRow + x
        if (explored[t] !== 1) { out32[pixelRow + x] = PACK_UNKNOWN; continue }
        const vis = visible[t] === 1
        const kind = !vis && memTerrain ? memTerrain[t]! : mapTerrain[t]!
        if (waterByIndex[kind] === 1) { out32[pixelRow + x] = vis ? PACK_SEA_VIS : PACK_SEA_FOG; continue }
        const kIdx = kind < topoLen ? kind : topoLen
        const owner = ownerArr[t]!
        if (vis) {
          if (owner === 0) { out32[pixelRow + x] = kind < topoLen ? topoVisByIndex[kind]! : PACK_LAND_VIS; continue }
          const isBorder = edgeY || x === 0 || x === width - 1
            || ownerArr[t - 1] !== owner || ownerArr[t + 1] !== owner
            || ownerArr[t - width] !== owner || ownerArr[t + width] !== owner
          if (owner !== lastOwner) { lastOwner = owner; lastLut = lutFor(owner) }
          out32[pixelRow + x] = isBorder ? lastLut.borderVis[kIdx]! : lastLut.fillVis[kIdx]!
        }
        else if (owner === playerId) {
          const isBorder = edgeY || x === 0 || x === width - 1
            || ownerArr[t - 1] !== owner || ownerArr[t + 1] !== owner
            || ownerArr[t - width] !== owner || ownerArr[t + width] !== owner
          out32[pixelRow + x] = isBorder ? meLut.borderFog[kIdx]! : meLut.fillFog[kIdx]!
        }
        else {
          out32[pixelRow + x] = kind < topoLen ? topoFogByIndex[kind]! : PACK_LAND_FOG
        }
      }
    }
  }
  else {
    for (let y = 0; y < height; y++) {
      const tileRow = y * width
      const pixelRow = y * outWidth - (y >> 1) + halfHeight
      for (let x = 0; x < width; x++) {
        if (expWords && (x & 3) === 0 && expWords[(tileRow + x) >> 2] === 0) {
          const p = pixelRow + x
          out32[p] = PACK_UNKNOWN; out32[p + 1] = PACK_UNKNOWN; out32[p + 2] = PACK_UNKNOWN; out32[p + 3] = PACK_UNKNOWN
          x += 3
          continue
        }
        const t = tileRow + x
        if (explored[t] !== 1) { out32[pixelRow + x] = PACK_UNKNOWN; continue }
        const vis = visible[t] === 1
        const kind = !vis && memTerrain ? memTerrain[t]! : mapTerrain[t]!
        out32[pixelRow + x] = waterByIndex[kind] === 1
          ? (vis ? PACK_SEA_VIS : PACK_SEA_FOG)
          : (vis ? PACK_LAND_VIS : PACK_LAND_FOG)
      }
    }
  }
    if (useCache) {
      if (cached && cached.buf.length === pixelCount) {
        cached.key = terrainKey
        cached.buf.set(out32)
      }
      else {
        minimapTerrainCaches.set(session, { key: terrainKey, buf: out32.slice() })
      }
    }
  }
  const putOpaque = (x: number, y: number, packed: number): void => {
    const mx = x - (y >> 1) + halfHeight
    if (mx < 0 || y < 0 || mx >= outWidth || y >= height) return
    out32[y * outWidth + mx] = packed
  }
  if (options.buildings) {
    const drawBuilding = (b: { x: number, y: number, owner: number }): void => {
      const packed = opaqueFor(b.owner)
      const maxY = b.y + 1 < height ? b.y + 1 : height - 1
      const maxX = b.x + 1 < width ? b.x + 1 : width - 1
      for (let y = b.y; y <= maxY; y++) {
        for (let x = b.x; x <= maxX; x++) {
          if (explored[y * width + x] === 1) putOpaque(x, y, packed)
        }
      }
    }
    if (viewer.memory) for (const b of viewer.memory.buildings) drawBuilding(b)
    for (const b of state.buildings.values()) {
      if (b.owner === playerId || isObserver) { drawBuilding(b); continue }
      const fp = context.building.get(b.type)!.footprint
      for (let i = 0; i < fp.length; i++) {
        if (visible[(b.y + fp[i]![1]) * width + b.x + fp[i]![0]] === 1) { drawBuilding(b); break }
      }
    }
  }
  if (options.settlers !== 'none') {
    const militaryOnly = options.settlers === 'military'
    for (const s of state.settlers.values()) {
      if (s.inside || (militaryOnly && !s.soldier)) continue
      if (s.owner !== playerId && !isObserver && visible[s.y * width + s.x] !== 1) continue
      putOpaque(s.x, s.y, opaqueFor(s.owner))
    }
  }
  if (isResources) {
    for (const sign of viewer.signs) {
      if (sign.until <= state.tick || !sign.good || sign.amount <= 0) continue
      const color = RESOURCE_BEACONS[sign.good]
      if (color === undefined) continue
      const sx = sign.tile % width, sy = (sign.tile - sx) / width
      putOpaque(sx, sy, color)
      putOpaque(sx + 1, sy, color)
      putOpaque(sx, sy + 1, color)
      putOpaque(sx + 1, sy + 1, color)
    }
  }
  return pixels
}

/** Single-pass direct 0xAARRGGBB minimap blitter for Craft `<RenderSurface>` without RGBA scratch or swizzle pass. */
export function minimapArgbForSession(
  session: Session,
  playerId: number,
  options: MinimapOptions,
  slots: readonly number[] = DEFAULT_PLAYER_SLOTS,
  reuse?: Uint32Array,
  backdropArgb = 0xFF0C0A09,
): Uint32Array {
  const { state, rules, context } = session, { map } = state
  const viewer = state.players[playerId - 1]!
  const width = map.width, height = map.height
  const halfHeight = Math.ceil(height / 2)
  const outWidth = width + halfHeight
  const pixelCount = outWidth * height
  const out32 = reuse && reuse.length === pixelCount ? reuse : new Uint32Array(pixelCount)
  out32.fill(backdropArgb >>> 0)
  const { waterByIndex, topoRgbByIndex, topoArgbVisByIndex, topoArgbFogByIndex } = terrainPalette(rules)
  const explored = viewer.explored, visible = viewer.visible, ownerArr = map.owner
  const mapTerrain = map.terrain, memTerrain = viewer.memory?.terrain
  const isTopo = options.territory === 'topographic' || options.territory === 'resources', isPlayers = options.territory === 'players', isResources = options.territory === 'resources'
  const isObserver = viewer.controller === 'observer'
  const ownerOpaque: number[] = []
  const ownerRgb: RGB[] = []
  const opaqueFor = (owner: number): number => {
    let v = ownerOpaque[owner]
    if (v === undefined) {
      const rgb = playerRGB(slots, owner)
      v = packARGB(rgb[0], rgb[1], rgb[2])
      ownerOpaque[owner] = v
      ownerRgb[owner] = rgb
    }
    return v
  }
  const rgbFor = (owner: number): RGB => {
    let rgb = ownerRgb[owner]
    if (rgb === undefined) { opaqueFor(owner); rgb = ownerRgb[owner]! }
    return rgb
  }
  if (isPlayers) opaqueFor(playerId)

  if (isTopo) {
    const topoLen = topoArgbVisByIndex.length
    for (let y = 0; y < height; y++) {
      const tileRow = y * width
      const pixelRow = y * outWidth - (y >> 1) + halfHeight
      for (let x = 0; x < width; x++) {
        const t = tileRow + x
        if (explored[t] !== 1) { out32[pixelRow + x] = ARGB_UNKNOWN; continue }
        const vis = visible[t] === 1
        const kind = !vis && memTerrain ? memTerrain[t]! : mapTerrain[t]!
        out32[pixelRow + x] = kind < topoLen
          ? (vis ? topoArgbVisByIndex[kind]! : topoArgbFogByIndex[kind]!)
          : (vis ? ARGB_LAND_VIS : ARGB_LAND_FOG)
      }
    }
  }
  else if (isPlayers) {
    const palette = terrainPalette(rules)
    const topoLen = topoRgbByIndex.length
    const ownerLuts: ({ fillVis: Uint32Array, borderVis: Uint32Array, fillFog: Uint32Array, borderFog: Uint32Array } | undefined)[] = []
    const lutFor = (owner: number) => ownerLuts[owner] ?? (ownerLuts[owner] = ownerTerrainLut(palette, rgbFor(owner), true))
    const meLut = lutFor(playerId)
    for (let y = 0; y < height; y++) {
      const tileRow = y * width
      const pixelRow = y * outWidth - (y >> 1) + halfHeight
      const edgeY = y === 0 || y === height - 1
      for (let x = 0; x < width; x++) {
        const t = tileRow + x
        if (explored[t] !== 1) { out32[pixelRow + x] = ARGB_UNKNOWN; continue }
        const vis = visible[t] === 1
        const kind = !vis && memTerrain ? memTerrain[t]! : mapTerrain[t]!
        if (waterByIndex[kind] === 1) { out32[pixelRow + x] = vis ? ARGB_SEA_VIS : ARGB_SEA_FOG; continue }
        const kIdx = kind < topoLen ? kind : topoLen
        const owner = ownerArr[t]!
        if (vis) {
          if (owner === 0) { out32[pixelRow + x] = kind < topoLen ? topoArgbVisByIndex[kind]! : ARGB_LAND_VIS; continue }
          const isBorder = edgeY || x === 0 || x === width - 1
            || ownerArr[t - 1] !== owner || ownerArr[t + 1] !== owner
            || ownerArr[t - width] !== owner || ownerArr[t + width] !== owner
          const lut = lutFor(owner)
          out32[pixelRow + x] = isBorder ? lut.borderVis[kIdx]! : lut.fillVis[kIdx]!
        }
        else if (owner === playerId) {
          const isBorder = edgeY || x === 0 || x === width - 1
            || ownerArr[t - 1] !== owner || ownerArr[t + 1] !== owner
            || ownerArr[t - width] !== owner || ownerArr[t + width] !== owner
          out32[pixelRow + x] = isBorder ? meLut.borderFog[kIdx]! : meLut.fillFog[kIdx]!
        }
        else {
          out32[pixelRow + x] = kind < topoLen ? topoArgbFogByIndex[kind]! : ARGB_LAND_FOG
        }
      }
    }
  }
  else {
    for (let y = 0; y < height; y++) {
      const tileRow = y * width
      const pixelRow = y * outWidth - (y >> 1) + halfHeight
      for (let x = 0; x < width; x++) {
        const t = tileRow + x
        if (explored[t] !== 1) { out32[pixelRow + x] = ARGB_UNKNOWN; continue }
        const vis = visible[t] === 1
        const kind = !vis && memTerrain ? memTerrain[t]! : mapTerrain[t]!
        out32[pixelRow + x] = waterByIndex[kind] === 1
          ? (vis ? ARGB_SEA_VIS : ARGB_SEA_FOG)
          : (vis ? ARGB_LAND_VIS : ARGB_LAND_FOG)
      }
    }
  }
  const putOpaque = (x: number, y: number, packed: number): void => {
    const mx = x - (y >> 1) + halfHeight
    if (mx < 0 || y < 0 || mx >= outWidth || y >= height) return
    out32[y * outWidth + mx] = packed
  }
  if (options.buildings) {
    const drawBuilding = (b: { x: number, y: number, owner: number }): void => {
      const packed = opaqueFor(b.owner)
      const maxY = b.y + 1 < height ? b.y + 1 : height - 1
      const maxX = b.x + 1 < width ? b.x + 1 : width - 1
      for (let y = b.y; y <= maxY; y++) {
        for (let x = b.x; x <= maxX; x++) {
          if (explored[y * width + x] === 1) putOpaque(x, y, packed)
        }
      }
    }
    if (viewer.memory) for (const b of viewer.memory.buildings) drawBuilding(b)
    for (const b of state.buildings.values()) {
      if (b.owner === playerId || isObserver) { drawBuilding(b); continue }
      const fp = context.building.get(b.type)!.footprint
      for (let i = 0; i < fp.length; i++) {
        if (visible[(b.y + fp[i]![1]) * width + b.x + fp[i]![0]] === 1) { drawBuilding(b); break }
      }
    }
  }
  if (options.settlers !== 'none') {
    const militaryOnly = options.settlers === 'military'
    for (const s of state.settlers.values()) {
      if (s.inside || (militaryOnly && !s.soldier)) continue
      if (s.owner !== playerId && !isObserver && visible[s.y * width + s.x] !== 1) continue
      putOpaque(s.x, s.y, opaqueFor(s.owner))
    }
  }
  if (isResources) {
    for (const sign of viewer.signs) {
      if (sign.until <= state.tick || !sign.good || sign.amount <= 0) continue
      const color = RESOURCE_BEACONS_ARGB[sign.good]
      if (color === undefined) continue
      const sx = sign.tile % width, sy = (sign.tile - sx) / width
      putOpaque(sx, sy, color)
      putOpaque(sx + 1, sy, color)
      putOpaque(sx, sy + 1, color)
      putOpaque(sx + 1, sy + 1, color)
    }
  }
  return out32
}

/** The tile an alert points at: its own tile, else the entity it names if the player can see it. */
export function alertTarget(o: Pick<Observation, 'explored' | 'view' | 'width'>, event: { tile?: number, entity?: number }): Point | null {
  if (event.tile !== undefined && o.explored(event.tile)) return { x: event.tile % o.width, y: Math.floor(event.tile / o.width) }
  if (event.entity === undefined) return null
  const { buildings, settlers, ships, siege, donkeys } = o.view
  const thing = buildings.find(b => b.id === event.entity) ?? settlers.find(s => s.id === event.entity)
    ?? ships?.find(s => s.id === event.entity) ?? siege?.find(s => s.id === event.entity) ?? donkeys?.find(d => d.id === event.entity)
  return thing ? { x: thing.x, y: thing.y } : null
}

const warnings = new Set([
  'captured', 'cursed', 'death', 'destroyed', 'donkey-lost', 'exhausted', 'goods-lost', 'rejected', 'ship-blocked',
  'ship-sunk', 'shortage', 'siege-blocked', 'siege-lost', 'siege-no-ammo-stock', 'siege-out-of-ammo', 'spell-failed',
  'theft', 'thief-seen', 'thief-stranded', 'trade-blocked', 'trade-interrupted',
])
const military = new Set(['capture', 'captured', 'converted', 'cursed', 'death', 'destroyed', 'diplomacy', 'healed', 'promotion', 'recruit', 'theft'])

export const HISTORY_FILTERS = ['all', 'warnings', 'settlement', 'military', 'transport'] as const
export type HistoryFilter = typeof HISTORY_FILTERS[number]

/** Only present a current sighting. Never follow an enemy into fog or
 * disclose an enemy's order, destination or disguised profession. */
export function visibleInvaders(view: PlayerView): (Point & { id: number })[] {
  const targets: (Point & { id: number })[] = []
  const width = view.width, visible = view.visible, owner = view.owner, me = view.player
  for (let i = 0; i < view.settlers.length; i++) {
    const unit = view.settlers[i]!
    if (unit.inside || (unit.rank === undefined && unit.profession !== 'thief')) continue
    const tile = unit.y * width + unit.x
    if (visible[tile] === 1 && owner[tile] === me && hostile(view, me, unit.owner))
      targets.push({ id: unit.id, x: unit.x, y: unit.y })
  }
  const siege = view.siege
  if (siege) {
    for (let i = 0; i < siege.length; i++) {
      const unit = siege[i]!
      const tile = unit.y * width + unit.x
      if (visible[tile] === 1 && owner[tile] === me && hostile(view, me, unit.owner))
        targets.push({ id: unit.id, x: unit.x, y: unit.y })
    }
  }
  return targets
}

/** Direct session equivalent of visibleInvaders(session.view(me)) without cloning PlayerView. */
export function visibleInvadersForSession(session: Session, me: number): (Point & { id: number })[] {
  const { state } = session, { map } = state
  const viewer = state.players[me - 1]
  if (!viewer) return []
  const targets: (Point & { id: number })[] = []
  const width = map.width, visible = viewer.visible, owner = map.owner
  for (const s of state.settlers.values()) {
    if (s.owner === me || s.inside || s.aboard !== undefined) continue
    if (!s.soldier && !s.thief) continue
    if (!s.soldier && !s.thief!.uncovered.includes(me)) continue
    const tile = s.y * width + s.x
    if (visible[tile] === 1 && owner[tile] === me && hostile(state, me, s.owner))
      targets.push({ id: s.id, x: s.x, y: s.y })
  }
  const siege = state.siege
  if (siege) {
    for (let i = 0; i < siege.length; i++) {
      const unit = siege[i]!
      if (unit.owner === me) continue
      const tile = unit.y * width + unit.x
      if (visible[tile] === 1 && owner[tile] === me && hostile(state, me, unit.owner))
        targets.push({ id: unit.id, x: unit.x, y: unit.y })
    }
  }
  return targets
}

function category(type: string): Exclude<HistoryFilter, 'all' | 'warnings'> {
  if (type.startsWith('ship-') || type.startsWith('trade-') || type.startsWith('donkey-')) return 'transport'
  if (military.has(type) || type.startsWith('siege-') || type.startsWith('thief-')) return 'military'
  return 'settlement'
}

/** Identify events by tick and reverse order within that completed tick.
 * A rolling view may drop older events while an online player is reading. */
export function settlementHistory(view: PlayerView, tickRate: number) {
  if (!view.events.length) return []
  const width = view.width, explored = view.explored
  let ownBuildings: Set<number> | null = null
  const isOwnBuilding = (id: number): boolean => {
    if (!ownBuildings) {
      ownBuildings = new Set<number>()
      for (let i = 0; i < view.buildings.length; i++) {
        const b = view.buildings[i]!
        if (b.owner === view.player) ownBuildings.add(b.id)
      }
    }
    return ownBuildings.has(id)
  }
  let entityPos: Map<number, Point> | null = null
  const resolveTarget = (event: { tile?: number, entity?: number }): Point | null => {
    if (event.tile !== undefined && explored[event.tile] === 1) {
      const x = event.tile % width
      return { x, y: (event.tile - x) / width }
    }
    if (event.entity === undefined) return null
    if (!entityPos) {
      entityPos = new Map<number, Point>()
      const add = (list: readonly { id: number, x: number, y: number }[] | undefined): void => {
        if (!list) return
        for (let j = 0; j < list.length; j++) {
          const item = list[j]!
          if (!entityPos!.has(item.id)) entityPos!.set(item.id, { x: item.x, y: item.y })
        }
      }
      add(view.buildings); add(view.settlers); add(view.ships); add(view.siege); add(view.donkeys)
    }
    const found = entityPos.get(event.entity)
    return found ? { x: found.x, y: found.y } : null
  }
  let last = -1, index = 0
  const result = new Array(view.events.length)
  for (let i = view.events.length - 1, out = 0; i >= 0; i--, out++) {
    const event = view.events[i]!
    if (event.tick !== last) { last = event.tick; index = 0 }
    const seconds = Math.floor(event.tick / tickRate)
    const buildingId = event.entity !== undefined && isOwnBuilding(event.entity) ? event.entity : null
    result[out] = {
      key: `${event.tick}.${index++}`, type: event.type, text: event.text,
      time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
      category: category(event.type), warning: warnings.has(event.type),
      at: resolveTarget(event), building: buildingId,
    }
  }
  return result
}
