import type { SceneItem } from './scene'
import type { Race } from './engine/faction-names'

export type Sharing = 'off' | 'map'
export type WatchItem = Pick<SceneItem, 'kind' | 'sprite' | 'frame' | 'view' | 'growth' | 'health' | 'working' | 'stalled' | 'owner' | 'phase' | 'reveal' | 'suspended' | 'progress' | 'action' | 'ammo' | 'variant' | 'passengers' | 'good'>

export interface WatchMap {
  width: number
  height: number
  // Contiguous strips of known land. First value is the start tile.
  strips: number[][]
  items: WatchItem[]
}
export interface WatchSeatStats {
  player: number
  name: string
  civilization: Race
  settlers: number
  buildings: number
  soldiers: number
  territory: number
  gold: number
}
export interface WatchEvent {
  tick: number
  type: string
  text: string
}
export interface WatchFrame {
  player: number
  views: { name: string, player: number, team: number, civilization: Race }[]
  seatStats?: WatchSeatStats[]
  events?: WatchEvent[]
  turn: number
  status: 'lobby' | 'running' | 'paused' | 'over'
  outcome: 'playing' | 'won' | 'lost'
  rules: { id: string, version: string, digest: string }
  map: WatchMap | null
}

export interface DecodedTerrain {
  width: number
  height: number
  terrain: Uint8Array
  elevation: Uint8Array
  explored: Uint8Array
  visible: Uint8Array
  changed: boolean
}

export function decodeTerrain({ width, height, strips }: WatchMap, reuse?: DecodedTerrain): DecodedTerrain {
  const size = width * height
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || size > 1024 * 1024) throw new Error('Invalid spectator map size.')
  const canReuse = !!reuse && reuse.width === width && reuse.height === height && reuse.terrain.length === size
  const explored = canReuse ? reuse.explored : new Uint8Array(size)
  const visible = canReuse ? reuse.visible : new Uint8Array(size)
  const terrain = canReuse ? reuse.terrain : new Uint8Array(size)
  const elevation = canReuse ? reuse.elevation : new Uint8Array(size)
  let changed = !canReuse
  let end = 0
  for (let s = 0; s < strips.length; s++) {
    const strip = strips[s]!
    let tile = strip[0]!
    if (!Number.isInteger(tile) || tile < end || strip.length < 2 || tile + strip.length - 1 > size) throw new Error('Invalid spectator terrain.')
    if (canReuse) {
      for (let gap = end; gap < tile; gap++) {
        if (explored[gap] !== 0 || visible[gap] !== 0) {
          explored[gap] = 0
          visible[gap] = 0
          changed = true
        }
      }
    }
    for (let index = 1; index < strip.length; index++) {
      const cell = strip[index]!
      if (!Number.isInteger(cell) || cell < 0 || cell > 0x1FFFF) throw new Error('Invalid spectator tile.')
      const nextVis = cell >>> 16
      const nextElev = (cell >>> 8) & 255
      const nextTerr = cell & 255
      if (!changed && (explored[tile] !== 1 || visible[tile] !== nextVis || elevation[tile] !== nextElev || terrain[tile] !== nextTerr))
        changed = true
      explored[tile] = 1
      visible[tile] = nextVis
      elevation[tile] = nextElev
      terrain[tile++] = nextTerr
    }
    end = tile
  }
  if (canReuse) {
    for (let gap = end; gap < size; gap++) {
      if (explored[gap] !== 0 || visible[gap] !== 0) {
        explored[gap] = 0
        visible[gap] = 0
        changed = true
      }
    }
  }
  if (canReuse) {
    reuse.changed = changed
    return reuse
  }
  return { width, height, terrain, elevation, explored, visible, changed }
}
