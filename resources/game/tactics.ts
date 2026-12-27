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

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${String(r).padStart(2, '0')}`
}
