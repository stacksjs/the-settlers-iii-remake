import type { Bounds, Point } from './engine/geometry'
import { inside } from './engine/geometry'

export const PLACE_LIMIT = 12
export interface MapPlace extends Point { name: string }

export function parseCoordinates(bounds: Bounds, horizontal: string, vertical: string): Point | null {
  const parse = (value: string) => /^\d+$/.test(value.trim()) ? Number(value) : NaN
  const x = parse(horizontal), y = parse(vertical)
  return inside(bounds, x, y) ? { x, y } : null
}

// Personal notes live outside the simulation, command stream and replay.
export function createMapPlaces({ width, height }: Bounds) {
  const places: MapPlace[] = []
  const index = (tile: Point) => places.findIndex(p => p.x === tile.x && p.y === tile.y)
  function set({ x, y }: Point, label: string): boolean {
    const name = label.trim()
    if (!inside({ width, height }, x, y) || !name || name.length > 32 || /\p{Cc}/u.test(name)) return false
    const i = index({ x, y })
    if (i >= 0) places[i] = { x, y, name }
    else if (places.length < PLACE_LIMIT) places.push({ x, y, name })
    else return false
    return true
  }
  return {
    list: (): readonly MapPlace[] => places,
    set,
    remove(tile: Point): boolean {
      const i = index(tile)
      if (i < 0) return false
      places.splice(i, 1)
      return true
    },
    restore(raw: unknown): void {
      places.length = 0
      if (!Array.isArray(raw)) return
      for (const p of raw.slice(0, PLACE_LIMIT)) {
        if (p && typeof p.name === 'string') set(p, p.name)
      }
    },
  }
}
