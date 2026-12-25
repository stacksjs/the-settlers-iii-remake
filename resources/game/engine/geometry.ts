// Settlers III uses a sheared triangular lattice: each tile has six neighbours.
// Direction order and offsets follow the pinned reference remake's EDirection
// (paulwedeck/settlers-remake@6ad8c42), which is engineering evidence for the
// original topology, not an original-executable observation.
export const DIRECTIONS = [[0, -1], [1, 0], [1, 1], [0, 1], [-1, 0], [-1, -1]] as const
export const DIRECTION_NAMES = ['north-east', 'east', 'south-east', 'south-west', 'west', 'north-west'] as const
export type Direction = 0 | 1 | 2 | 3 | 4 | 5

export interface Point { x: number, y: number }
export interface Bounds { width: number, height: number }

export const inside = (bounds: Bounds, x: number, y: number): boolean => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < bounds.width && y < bounds.height
export const indexOf = (bounds: Bounds, x: number, y: number): number => y * bounds.width + x
export const pointOf = (bounds: Bounds, index: number): Point => ({ x: index % bounds.width, y: Math.floor(index / bounds.width) })

/** Steps between two tiles on the six-neighbour lattice. */
export function distance(a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y
  return (dx >= 0) === (dy >= 0) ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy)
}

export function directionBetween(from: Point, to: Point): Direction | null {
  const dx = to.x - from.x, dy = to.y - from.y
  if (dx === 0) return dy === -1 ? 0 : dy === 1 ? 3 : null
  if (dx === 1) return dy === 0 ? 1 : dy === 1 ? 2 : null
  if (dx === -1) return dy === 0 ? 4 : dy === -1 ? 5 : null
  return null
}

export function neighbours(bounds: Bounds, index: number): number[] {
  const x = index % bounds.width, y = Math.floor(index / bounds.width), result: number[] = []
  // Flood fills visit every tile. Avoid a tuple iterator for each direction.
  for (let i = 0; i < DIRECTIONS.length; i++) {
    const offset = DIRECTIONS[i]!, nx = x + offset[0], ny = y + offset[1]
    if (inside(bounds, nx, ny)) result.push(indexOf(bounds, nx, ny))
  }
  return result
}

/** Tiles within a lattice radius, in stable row-major order. */
export function area(bounds: Bounds, center: Point, radius: number): number[] {
  const result: number[] = []
  const { width, height } = bounds, cx = center.x, cy = center.y
  const y0 = Math.max(0, cy - radius), y1 = Math.min(height - 1, cy + radius)
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy
    const x0 = Math.max(0, cx + (dy >= 0 ? dy - radius : -radius))
    const x1 = Math.min(width - 1, cx + (dy >= 0 ? radius : radius + dy))
    const row = y * width
    for (let x = x0; x <= x1; x++) result.push(row + x)
  }
  return result
}

// View projection measured by the reference remake's MapCoordinateConverter:
// a tile is 16 units wide, rows are 9 units apart and shift 8 units left, and
// each elevation unit raises the tile 2 units. Renderers scale these units.
export const TILE_WIDTH = 16, ROW_HEIGHT = 9, ELEVATION_RISE = 2
export const toView = (x: number, y: number, elevation = 0): Point => ({ x: x * TILE_WIDTH - y * TILE_WIDTH / 2, y: y * ROW_HEIGHT - elevation * ELEVATION_RISE })

/** Inverse projection on flat ground, rounded to the nearest lattice tile. */
export function fromView(viewX: number, viewY: number): Point {
  const y = viewY / ROW_HEIGHT, x = (viewX + y * TILE_WIDTH / 2) / TILE_WIDTH
  let bestX = Math.round(x), bestY = Math.round(y), bestError = Infinity
  const y0 = Math.floor(y) - 1, y1 = Math.ceil(y) + 1
  const x0 = Math.floor(x) - 1, x1 = Math.ceil(x) + 1
  for (let cy = y0; cy <= y1; cy++) {
    const vy = (cy * ROW_HEIGHT - viewY) / ROW_HEIGHT
    const vy2 = vy * vy
    const rowShift = cy * TILE_WIDTH / 2
    for (let cx = x0; cx <= x1; cx++) {
      const vx = (cx * TILE_WIDTH - rowShift - viewX) / TILE_WIDTH
      const error = vx * vx + vy2
      if (error < bestError - 1e-9) { bestError = error; bestX = cx; bestY = cy }
    }
  }
  return { x: bestX, y: bestY }
}
