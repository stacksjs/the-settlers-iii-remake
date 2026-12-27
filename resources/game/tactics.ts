import type { Point, Session } from './engine'

export interface PatrolGroup {
  soldierIds: number[]
  a: Point
  b: Point
  headingToB: boolean
}

export interface DepletedMineInfo {
  buildingId: number
  type: string
  x: number
  y: number
}

export interface CameraBookmark {
  slot: 1 | 2 | 3 | 4
  x: number
  y: number
  zoom: number
  label: string
}

const MINE_TYPES = new Set(['coal-mine', 'iron-mine', 'gold-mine', 'gem-mine', 'sulfur-mine'])

/**
 * Finds active player mines whose underlying deposit tiles within their working
 * area are completely exhausted (0 remaining ore), ready for reclaim/demolition.
 */
export function findDepletedMines(session: Session, player: number): DepletedMineInfo[] {
  const { map, buildings } = session.state
  const depleted: DepletedMineInfo[] = []
  for (const b of buildings.values()) {
    if (b.owner !== player || b.phase !== 'active' || !MINE_TYPES.has(b.type)) continue
    const rule = session.context.building.get(b.type)
    const wf = rule?.workflow
    const radius = wf && wf.kind === 'extract' ? Math.max(2, wf.radius) : 3
    const good = wf && wf.kind === 'extract' ? wf.resource : undefined
    const goodIdx = good ? session.context.goodIndex.get(good) : undefined
    let remaining = 0
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const tx = b.x + dx
        const ty = b.y + dy
        if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue
        const idx = ty * map.width + tx
        if (goodIdx === undefined || map.resource[idx] === goodIdx) {
          remaining += map.resourceAmount[idx] ?? 0
        }
      }
    }
    if (remaining <= 0) {
      depleted.push({ buildingId: b.id, type: b.type, x: b.x, y: b.y })
    }
  }
  return depleted
}

/** Finds critically wounded field soldiers (<= threshold health ratio) eligible for auto-retreat to a staffed Healer's Hut. */
export function findWoundedFieldSoldiers(session: Session, player: number, healthThreshold = 0.45): number[] {
  let hasActiveHealer = false
  for (const b of session.state.buildings.values()) {
    if (b.owner === player && b.phase === 'active' && !b.suspended && b.type === 'healer' && b.workers.length > 0) {
      hasActiveHealer = true
      break
    }
  }
  if (!hasActiveHealer) return []
  const ids: number[] = []
  for (const s of session.state.settlers.values()) {
    if (s.owner !== player || !s.soldier || s.inside || s.aboard !== undefined) continue
    if (s.soldier.treatment !== undefined) continue
    const rule = session.context.profession.get(s.profession)?.soldier
    const maxHp = rule?.health[(s.soldier.rank ?? 1) - 1] ?? 100
    if (s.soldier.health > 0 && s.soldier.health / maxHp <= healthThreshold) {
      ids.push(s.id)
    }
  }
  return ids
}

/**
 * Advances active A↔B soldier patrols, returning new move orders whenever a
 * squad reaches its current waypoint.
 */
export function advancePatrols(session: Session, player: number, patrols: PatrolGroup[]): Array<{ ids: number[], to: Point }> {
  const dispatches: Array<{ ids: number[], to: Point }> = []
  for (let i = patrols.length - 1; i >= 0; i--) {
    const p = patrols[i]!
    const alive: number[] = []
    let arrived = 0
    const target = p.headingToB ? p.b : p.a
    for (const id of p.soldierIds) {
      const s = session.state.settlers.get(id)
      if (!s || s.owner !== player || !s.soldier || s.inside || s.aboard !== undefined) continue
      alive.push(id)
      if (Math.hypot(s.x - target.x, s.y - target.y) <= 3.2 && s.path.length === 0) arrived++
    }
    p.soldierIds = alive
    if (!alive.length) {
      patrols.splice(i, 1)
      continue
    }
    if (arrived >= Math.ceil(alive.length * 0.6)) {
      p.headingToB = !p.headingToB
      dispatches.push({ ids: alive.slice(), to: p.headingToB ? p.b : p.a })
    }
  }
  return dispatches
}

/** Formats remaining peacetime truce countdown (0 when expired). */
export function truceRemainingSeconds(peacetimeMinutes: number, elapsedTicks: number, ticksPerSecond = 10): number {
  if (peacetimeMinutes <= 0) return 0
  const totalSec = peacetimeMinutes * 60
  const elapsedSec = Math.floor(elapsedTicks / Math.max(1, ticksPerSecond))
  return Math.max(0, totalSec - elapsedSec)
}

export interface ElevationAdvantage {
  delta: number
  multiplier: number
  label: string
}

/** Evaluates Settlers III ridge/high-ground tactical advantage between two map tiles. */
export function elevationAdvantage(session: Session, from: Point, reference: Point): ElevationAdvantage {
  const { width, height, elevation } = session.state.map
  const clamp = (p: Point) => Math.max(0, Math.min(height - 1, p.y)) * width + Math.max(0, Math.min(width - 1, p.x))
  const eFrom = elevation[clamp(from)] ?? 0
  const eRef = elevation[clamp(reference)] ?? 0
  const delta = eFrom - eRef
  if (delta >= 2) return { delta, multiplier: 1.12, label: 'High Ground (+12%)' }
  if (delta <= -2) return { delta, multiplier: 0.92, label: 'Low Ground (−8%)' }
  return { delta, multiplier: 1, label: 'Level Ground' }
}

/**
 * Deterministically picks the nearest unexplored walkable land tile spiraling
 * outward from `from` so scouts/pioneers/soldiers can auto-explore fog of war.
 */
export function nextScoutWaypoint(session: Session, player: number, from: Point, maxRadius = 42): Point | null {
  const { map, players } = session.state
  const viewer = players[player - 1]
  if (!viewer) return null
  const { width, height, terrain } = map
  for (let r = 4; r <= maxRadius; r += 3) {
    for (let dy = -r; dy <= r; dy += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < r - 2) continue
        const x = from.x + dx
        const y = from.y + dy
        if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) continue
        const idx = y * width + x
        if (viewer.explored[idx] === 1) continue
        const t = session.context.terrain[terrain[idx]!]
        if (!t || t.water) continue
        return { x, y }
      }
    }
  }
  return null
}

/**
 * Plans up to `maxCount` evenly spaced, non-overlapping legal placement tiles
 * along the segment from `from` to `to` for multi-building drag-line staking.
 */
export function planBuildLine(
  session: Session,
  player: number,
  building: string,
  from: Point,
  to: Point,
  maxCount = 5,
): Point[] {
  if (!session.context.building.has(building)) return []
  const { width, height } = session.state.map
  const dx = to.x - from.x
  const dy = to.y - from.y
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)))
  const sites: Point[] = []
  const limit = Math.max(1, Math.min(8, maxCount))
  for (let i = 0; i <= steps && sites.length < limit; i++) {
    const x = Math.round(from.x + (dx * i) / steps)
    const y = Math.round(from.y + (dy * i) / steps)
    if (x < 1 || y < 1 || x >= width - 1 || y >= height - 1) continue
    if (sites.some(p => Math.hypot(p.x - x, p.y - y) < 4.2)) continue
    if (session.placement(player, building, x, y) === null) sites.push({ x, y })
  }
  return sites
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${String(r).padStart(2, '0')}`
}
