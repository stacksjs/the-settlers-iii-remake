import type { SceneItem } from './scene'
import type { Race } from './engine/faction-names'

export type Sharing = 'off' | 'map'
export type WatchItem = Pick<SceneItem, 'kind' | 'sprite' | 'frame' | 'view' | 'growth' | 'health' | 'working' | 'owner' | 'phase' | 'reveal' | 'suspended' | 'progress' | 'action' | 'ammo' | 'variant' | 'passengers' | 'good'>

export interface WatchMap {
  width: number
  height: number
  // Contiguous strips of known land. First value is the start tile.
  strips: number[][]
  items: WatchItem[]
}
export interface WatchFrame {
  player: number
  views: { name: string, player: number, team: number, civilization: Race }[]
  turn: number
  status: 'lobby' | 'running' | 'paused' | 'over'
  outcome: 'playing' | 'won' | 'lost'
  rules: { id: string, version: string, digest: string }
  map: WatchMap | null
}

export function decodeTerrain({ width, height, strips }: WatchMap) {
  const size = width * height
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || size > 1024 * 1024) throw new Error('Invalid spectator map size.')
  const explored = new Uint8Array(size), visible = new Uint8Array(size)
  const terrain = new Uint8Array(size), elevation = new Uint8Array(size)
  let end = 0
  for (const strip of strips) {
    let tile = strip[0]!
    if (!Number.isInteger(tile) || tile < end || strip.length < 2 || tile + strip.length - 1 > size) throw new Error('Invalid spectator terrain.')
    for (let index = 1; index < strip.length; index++) {
      const cell = strip[index]!
      if (!Number.isInteger(cell) || cell < 0 || cell > 0x1FFFF) throw new Error('Invalid spectator tile.')
      explored[tile] = 1
      visible[tile] = cell >>> 16
      elevation[tile] = (cell >>> 8) & 255
      terrain[tile++] = cell & 255
    }
    end = tile
  }
  return { width, height, terrain, elevation, explored, visible }
}
