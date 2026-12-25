import { DEFAULT_PLAYER_SLOTS, NEUTRAL_RGB, PLAYER_PALETTE, playerRGB } from './player-colors'
import type { RGB } from './player-colors'
import type { Observation, PlayerView, Point } from './engine'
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

/** RGBA pixels of the overview map for one player's observation. */
export function minimapPixels(o: Observation, options: MinimapOptions, slots: readonly number[] = DEFAULT_PLAYER_SLOTS): Uint8ClampedArray<ArrayBuffer> {
  const size = minimapSize(o.width, o.height), pixels = new Uint8ClampedArray(size.width * size.height * 4)
  const put = (p: Point, rgb: RGB, alpha = 255): void => {
    const at = toMinimap(p, o.height)
    if (at.x < 0 || at.y < 0 || at.x >= size.width || at.y >= size.height) return
    const i = (at.y * size.width + at.x) * 4
    if (alpha === 255) { pixels[i] = rgb[0]; pixels[i + 1] = rgb[1]; pixels[i + 2] = rgb[2] }
    else for (let c = 0; c < 3; c++) pixels[i + c] = Math.round((pixels[i + c]! * (255 - alpha) + rgb[c]! * alpha) / 255)
    pixels[i + 3] = 255
  }
  const kinds = new Map(o.rules.terrain.map(t => [t.id, t]))
  const colors = new Map(o.rules.terrain.filter(t => t.landscape).map(t => [t.id, t.landscape!.color.slice(1).match(/../g)!.map(c => Number.parseInt(c, 16)) as unknown as RGB]))
  for (let y = 0; y < o.height; y++) {
    for (let x = 0; x < o.width; x++) {
      const t = y * o.width + x, terrain = o.terrain(t)
      if (terrain === null) { put({ x, y }, UNKNOWN); continue }
      const water = kinds.get(terrain)?.water ?? false
      put({ x, y }, options.territory === 'topographic' ? colors.get(terrain) ?? TERRAIN[terrain] ?? LAND : water ? SEA : LAND)
      // The view tracks current ownership even under fog. Avoid showing a
      // rival's new territory before a scout can see it.
      const owner = o.view.owner[t]!
      if (options.territory === 'players' && owner && !water && (owner === o.player || o.view.visible[t] === 1))
        put({ x, y }, playerRGB(slots, owner), 150)
      // Fog: explored but not currently seen land is drawn darker.
      if (o.view.visible[t] !== 1) put({ x, y }, UNKNOWN, 90)
    }
  }
  if (options.buildings) {
    for (const b of [...(o.view.remembered?.buildings ?? []), ...o.view.buildings]) {
      for (let y = b.y; y <= b.y + 1 && y < o.height; y++) {
        for (let x = b.x; x <= b.x + 1 && x < o.width; x++) {
          if (o.explored(y * o.width + x)) put({ x, y }, playerRGB(slots, b.owner))
        }
      }
    }
  }
  if (options.settlers !== 'none') {
    for (const s of o.view.settlers) {
      if (s.inside || (options.settlers === 'military' && s.rank === undefined)) continue
      put({ x: s.x, y: s.y }, playerRGB(slots, s.owner))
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
  const observation = { view, width: view.width, explored: (tile: number) => view.explored[tile] === 1 }
  let last = -1, index = 0
  return view.events.slice().reverse().map(event => {
    if (event.tick !== last) { last = event.tick; index = 0 }
    const seconds = Math.floor(event.tick / tickRate)
    const building = event.entity === undefined ? null : view.buildings.find(b => b.owner === view.player && b.id === event.entity)
    return {
      key: `${event.tick}.${index++}`, type: event.type, text: event.text,
      time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
      category: category(event.type), warning: warnings.has(event.type),
      at: alertTarget(observation, event), building: building?.id ?? null,
    }
  })
}
