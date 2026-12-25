import { DEFAULT_PLAYER_SLOTS, NEUTRAL_RGB, PLAYER_PALETTE, playerRGB } from './player-colors'
import type { RGB } from './player-colors'
import type { Observation, PlayerView, Point, Session } from './engine'
import { hostile } from './engine/diplomacy'

// The overview map (manual: Menus in the Game, The Overview Map). It is drawn
// only from what the player may know: explored terrain, visible borders,
// and the buildings and settlers in the player's view. The map is sheared
// the way the playing area is, so the view rectangle matches the screen.

export type TerritoryMode = 'players' | 'simple' | 'topographic'
export type SettlerMode = 'military' | 'all' | 'none'
export interface MinimapOptions { territory: TerritoryMode, settlers: SettlerMode, buildings: boolean }

const TERRAIN: Record<string, [number, number, number]> = {
  grass: [86, 128, 58], water: [46, 86, 140], mountain: [118, 112, 104], desert: [196, 170, 112], moor: [96, 82, 58], swamp: [62, 82, 60], snow: [226, 230, 236], sand: [208, 190, 140],
}
const LAND: RGB = [96, 120, 70], SEA: RGB = [46, 86, 140], UNKNOWN: RGB = [10, 16, 14]
export const PLAYER_RGB = [NEUTRAL_RGB, ...PLAYER_PALETTE]

/** Pixel size of the sheared overview for a map. */
export const minimapSize = (width: number, height: number): { width: number, height: number } => ({ width: width + Math.ceil(height / 2), height })
/** Where a tile lands on the overview, and back. */
export const toMinimap = (p: Point, height: number): Point => ({ x: p.x - Math.floor(p.y / 2) + Math.ceil(height / 2), y: p.y })
export const fromMinimap = (p: Point, height: number): Point => ({ x: p.x + Math.floor(p.y / 2) - Math.ceil(height / 2), y: p.y })

interface TerrainPalette {
  water: Set<string>
  topo: Map<string, RGB>
  waterByIndex: Uint8Array
  topoByIndex: RGB[]
}
const PALETTES = new WeakMap<Observation['rules'], TerrainPalette>()
function terrainPalette(rules: Observation['rules']): TerrainPalette {
  let cached = PALETTES.get(rules)
  if (cached) return cached
  const water = new Set<string>()
  const topo = new Map<string, RGB>()
  const waterByIndex = new Uint8Array(rules.terrain.length)
  const topoByIndex: RGB[] = []
  for (let i = 0; i < rules.terrain.length; i++) {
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
    topo.set(t.id, rgb)
    topoByIndex[i] = rgb
  }
  cached = { water, topo, waterByIndex, topoByIndex }
  PALETTES.set(rules, cached)
  return cached
}

/** RGBA pixels of the overview map for one player's observation. */
export function minimapPixels(o: Observation, options: MinimapOptions, slots: readonly number[] = DEFAULT_PLAYER_SLOTS): Uint8ClampedArray<ArrayBuffer> {
  const width = o.width, height = o.height
  const halfHeight = Math.ceil(height / 2)
  const outWidth = width + halfHeight
  const pixels = new Uint8ClampedArray(outWidth * height * 4)
  const { water, topo } = terrainPalette(o.rules)
  const ownerArr = o.view.owner, visibleArr = o.view.visible
  const isTopo = options.territory === 'topographic', isPlayers = options.territory === 'players'
  const me = o.player
  const ownerColors: (RGB | undefined)[] = []
  const rgbFor = (owner: number): RGB => ownerColors[owner] ?? (ownerColors[owner] = playerRGB(slots, owner))

  for (let y = 0; y < height; y++) {
    const tileRow = y * width
    const pixelRow = y * outWidth - (y >> 1) + halfHeight
    for (let x = 0; x < width; x++) {
      const t = tileRow + x
      const i = (pixelRow + x) * 4
      const terrain = o.terrain(t)
      if (terrain === null) {
        pixels[i] = UNKNOWN[0]; pixels[i + 1] = UNKNOWN[1]; pixels[i + 2] = UNKNOWN[2]; pixels[i + 3] = 255
        continue
      }
      const isWater = water.has(terrain)
      const base = isTopo ? (topo.get(terrain) ?? LAND) : (isWater ? SEA : LAND)
      let r = base[0], g = base[1], b = base[2]
      // The view tracks current ownership even under fog. Avoid showing a
      // rival's new territory before a scout can see it.
      const owner = ownerArr[t]!
      const vis = visibleArr[t] === 1
      if (isPlayers && owner && !isWater && (owner === me || vis)) {
        const pr = rgbFor(owner)
        r = Math.round((r * 105 + pr[0] * 150) / 255)
        g = Math.round((g * 105 + pr[1] * 150) / 255)
        b = Math.round((b * 105 + pr[2] * 150) / 255)
      }
      // Fog: explored but not currently seen land is drawn darker.
      if (!vis) {
        r = Math.round((r * 165 + 900) / 255)
        g = Math.round((g * 165 + 1440) / 255)
        b = Math.round((b * 165 + 1260) / 255)
      }
      pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b; pixels[i + 3] = 255
    }
  }
  const putOpaque = (x: number, y: number, rgb: RGB): void => {
    const mx = x - (y >> 1) + halfHeight
    if (mx < 0 || y < 0 || mx >= outWidth || y >= height) return
    const i = (y * outWidth + mx) * 4
    pixels[i] = rgb[0]; pixels[i + 1] = rgb[1]; pixels[i + 2] = rgb[2]; pixels[i + 3] = 255
  }
  if (options.buildings) {
    const drawBuilding = (b: { x: number, y: number, owner: number }): void => {
      const rgb = rgbFor(b.owner)
      const maxY = b.y + 1 < height ? b.y + 1 : height - 1
      const maxX = b.x + 1 < width ? b.x + 1 : width - 1
      for (let y = b.y; y <= maxY; y++) {
        for (let x = b.x; x <= maxX; x++) {
          if (o.explored(y * width + x)) putOpaque(x, y, rgb)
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
      putOpaque(s.x, s.y, rgbFor(s.owner))
    }
  }
  return pixels
}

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
  const byteLen = outWidth * height * 4
  const pixels = reuse && reuse.length === byteLen ? reuse : new Uint8ClampedArray(byteLen)
  if (reuse && reuse.length === byteLen) new Uint32Array(pixels.buffer, pixels.byteOffset, outWidth * height).fill(0)
  const { waterByIndex, topoByIndex } = terrainPalette(rules)
  const explored = viewer.explored, visible = viewer.visible, ownerArr = map.owner
  const mapTerrain = map.terrain, memTerrain = viewer.memory?.terrain
  const isTopo = options.territory === 'topographic', isPlayers = options.territory === 'players'
  const isObserver = viewer.controller === 'observer'
  const ownerColors: (RGB | undefined)[] = []
  const rgbFor = (owner: number): RGB => ownerColors[owner] ?? (ownerColors[owner] = playerRGB(slots, owner))

  for (let y = 0; y < height; y++) {
    const tileRow = y * width
    const pixelRow = y * outWidth - (y >> 1) + halfHeight
    for (let x = 0; x < width; x++) {
      const t = tileRow + x
      const i = (pixelRow + x) * 4
      if (explored[t] !== 1) {
        pixels[i] = UNKNOWN[0]; pixels[i + 1] = UNKNOWN[1]; pixels[i + 2] = UNKNOWN[2]; pixels[i + 3] = 255
        continue
      }
      const vis = visible[t] === 1
      const kind = !vis && memTerrain ? memTerrain[t]! : mapTerrain[t]!
      const isWater = waterByIndex[kind] === 1
      const base = isTopo ? (topoByIndex[kind] ?? LAND) : (isWater ? SEA : LAND)
      let r = base[0], g = base[1], b = base[2]
      const owner = ownerArr[t]!
      if (isPlayers && owner && !isWater && (owner === playerId || vis)) {
        const pr = rgbFor(owner)
        r = Math.round((r * 105 + pr[0] * 150) / 255)
        g = Math.round((g * 105 + pr[1] * 150) / 255)
        b = Math.round((b * 105 + pr[2] * 150) / 255)
      }
      if (!vis) {
        r = Math.round((r * 165 + 900) / 255)
        g = Math.round((g * 165 + 1440) / 255)
        b = Math.round((b * 165 + 1260) / 255)
      }
      pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b; pixels[i + 3] = 255
    }
  }
  const putOpaque = (x: number, y: number, rgb: RGB): void => {
    const mx = x - (y >> 1) + halfHeight
    if (mx < 0 || y < 0 || mx >= outWidth || y >= height) return
    const i = (y * outWidth + mx) * 4
    pixels[i] = rgb[0]; pixels[i + 1] = rgb[1]; pixels[i + 2] = rgb[2]; pixels[i + 3] = 255
  }
  if (options.buildings) {
    const drawBuilding = (b: { x: number, y: number, owner: number }): void => {
      const rgb = rgbFor(b.owner)
      const maxY = b.y + 1 < height ? b.y + 1 : height - 1
      const maxX = b.x + 1 < width ? b.x + 1 : width - 1
      for (let y = b.y; y <= maxY; y++) {
        for (let x = b.x; x <= maxX; x++) {
          if (explored[y * width + x] === 1) putOpaque(x, y, rgb)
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
      putOpaque(s.x, s.y, rgbFor(s.owner))
    }
  }
  return pixels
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
  function consider({ id, x, y, owner }: Point & { id: number, owner: number }) {
    const tile = y * view.width + x
    if (view.visible[tile] === 1 && view.owner[tile] === view.player && hostile(view, view.player, owner))
      targets.push({ id, x, y })
  }
  for (const unit of view.settlers) if ((unit.rank !== undefined || unit.profession === 'thief') && !unit.inside) consider(unit)
  for (const unit of view.siege ?? []) consider(unit)
  return targets
}

function category(type: string): Exclude<HistoryFilter, 'all' | 'warnings'> {
  if (/^(ship|trade|donkey)-/.test(type)) return 'transport'
  if (military.has(type) || /^(siege|thief)-/.test(type)) return 'military'
  return 'settlement'
}

/** Identify events by tick and reverse order within that completed tick.
 * A rolling view may drop older events while an online player is reading. */
export function settlementHistory(view: PlayerView, tickRate: number) {
  if (!view.events.length) return []
  const observation = { view, width: view.width, explored: (tile: number) => view.explored[tile] === 1 }
  const ownBuildings = new Set<number>()
  for (const b of view.buildings) if (b.owner === view.player) ownBuildings.add(b.id)
  let last = -1, index = 0
  const result = new Array(view.events.length)
  for (let i = view.events.length - 1, out = 0; i >= 0; i--, out++) {
    const event = view.events[i]!
    if (event.tick !== last) { last = event.tick; index = 0 }
    const seconds = Math.floor(event.tick / tickRate)
    const buildingId = event.entity !== undefined && ownBuildings.has(event.entity) ? event.entity : null
    result[out] = {
      key: `${event.tick}.${index++}`, type: event.type, text: event.text,
      time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
      category: category(event.type), warning: warnings.has(event.type),
      at: alertTarget(observation, event), building: buildingId,
    }
  }
  return result
}
