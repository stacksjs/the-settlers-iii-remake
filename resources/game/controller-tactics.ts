import type { Point, Session } from '@stacksjs/ts-game-engine/simulation'
import { distance } from '@stacksjs/ts-game-engine/simulation/geometry'

export interface FleetRecallOrder {
  shipId: number
  kind: string
  target: Point
}

export interface IdleUnitLocation {
  id: number
  kind: 'geologist' | 'pioneer' | 'thief' | 'priest' | 'ship' | 'donkey' | 'siege'
  label: string
  x: number
  y: number
}

/**
 * Picks the next soldier class eligible for automatic promotion when manna
 * meets or exceeds the next rank threshold. Keeps classes balanced by lowest rank first.
 */
export function nextAutoPromoteProfession(session: Session, player: number): string | null {
  const rel = session.view(player).religion
  if (!rel || rel.next === null || rel.manna < rel.next) return null
  const maxRank = session.rules.military?.ranks ?? 3
  const candidates = Object.entries(rel.ranks)
    .filter(([, rank]) => rank < maxRank)
    .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
  return candidates[0]?.[0] ?? null
}

/**
 * Computes harbor/shipyard recall destinations for all own ships currently out at sea
 * (more than 6 tiles away from the nearest own harbor, shipyard, or fallback castle).
 */
export function planFleetRecallOrders(session: Session, player: number): FleetRecallOrder[] {
  const ships = (session.state.ships ?? []).filter(sh => sh.owner === player)
  if (!ships.length) return []
  const anchors = [...session.state.buildings.values()]
    .filter(b => b.owner === player && b.phase === 'active' && (b.type === 'harbor' || b.type === 'shipyard'))
  if (!anchors.length) {
    const keep = [...session.state.buildings.values()].find(b => b.owner === player && b.phase === 'active' && b.type === 'castle')
    if (keep) anchors.push(keep)
  }
  if (!anchors.length) return []

  const { map } = session.state
  const waterIds = new Set(session.rules.terrain.filter(t => t.water).map(t => t.id))
  const isWater = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return false
    const code = map.terrain[y * map.width + x]!
    const rule = session.rules.terrain[code]
    return !!rule && waterIds.has(rule.id)
  }

  const berthFor = (anchor: Point): Point | null => {
    let best: Point | null = null
    let bestDist = Infinity
    for (let dy = -9; dy <= 9; dy++) {
      for (let dx = -9; dx <= 9; dx++) {
        const x = anchor.x + dx
        const y = anchor.y + dy
        if (!isWater(x, y)) continue
        const d = distance({ x, y }, anchor)
        if (d < bestDist || (d === bestDist && best && (y < best.y || (y === best.y && x < best.x)))) {
          bestDist = d
          best = { x, y }
        }
      }
    }
    return best
  }

  const anchorBerths = anchors
    .map(a => ({ anchor: a, berth: berthFor(a) }))
    .filter((entry): entry is { anchor: typeof anchors[number], berth: Point } => entry.berth !== null)
  if (!anchorBerths.length) return []

  const orders: FleetRecallOrder[] = []
  for (const sh of ships) {
    let nearest = anchorBerths[0]!
    let bestDist = distance(sh, nearest.berth)
    for (let i = 1; i < anchorBerths.length; i++) {
      const cand = anchorBerths[i]!
      const d = distance(sh, cand.berth)
      if (d < bestDist) {
        bestDist = d
        nearest = cand
      }
    }
    if (bestDist <= 6) continue
    orders.push({ shipId: sh.id, kind: sh.kind, target: nearest.berth })
  }
  return orders
}

/**
 * Lists all idle field specialists (geologists, pioneers, thieves, priests),
 * docked/idle vessels, and idle trade donkeys so the `W` hotkey cycles cleanly through them.
 */
export function findIdleUnitLocations(session: Session, player: number): IdleUnitLocation[] {
  const result: IdleUnitLocation[] = []
  const priestId = session.rules.religion?.priest ?? 'priest'

  for (const s of session.state.settlers.values()) {
    if (s.owner !== player || s.inside || s.aboard !== undefined) continue
    if (s.action === 'walking' || s.path?.length) continue
    if (s.profession === 'geologist' && !s.program) {
      result.push({ id: s.id, kind: 'geologist', label: `Geologist #${s.id}`, x: s.x, y: s.y })
    }
    else if (s.profession === 'pioneer' && !s.program) {
      result.push({ id: s.id, kind: 'pioneer', label: `Pioneer #${s.id}`, x: s.x, y: s.y })
    }
    else if (s.profession === 'thief' && !s.program && !s.thief?.steal && !s.cargo) {
      result.push({ id: s.id, kind: 'thief', label: `Thief #${s.id}`, x: s.x, y: s.y })
    }
    else if (s.profession === priestId && !s.cast && !s.program) {
      result.push({ id: s.id, kind: 'priest', label: `Priest #${s.id}`, x: s.x, y: s.y })
    }
  }

  for (const sh of session.state.ships ?? []) {
    if (sh.owner !== player) continue
    if (sh.path?.length || sh.route?.orders.length) continue
    result.push({ id: sh.id, kind: 'ship', label: `${sh.kind === 'ferry' ? 'Ferry' : 'Cargo Ship'} #${sh.id}`, x: sh.x, y: sh.y })
  }

  for (const d of session.state.donkeys ?? []) {
    if (d.owner !== player) continue
    if (d.path?.length || d.cargo) continue
    result.push({ id: d.id, kind: 'donkey', label: `Donkey #${d.id}`, x: d.x, y: d.y })
  }

  for (const eng of session.state.siege ?? []) {
    if (eng.owner !== player) continue
    if (eng.path?.length || eng.attack) continue
    result.push({ id: eng.id, kind: 'siege', label: `${eng.kind} #${eng.id}`, x: eng.x, y: eng.y })
  }

  const order: Record<IdleUnitLocation['kind'], number> = {
    geologist: 0,
    pioneer: 1,
    thief: 2,
    priest: 3,
    ship: 4,
    donkey: 5,
    siege: 6,
  }
  result.sort((a, b) => order[a.kind] - order[b.kind] || a.id - b.id)
  return result
}

/**
 * Auto-Toolsmith Emergency Guard: returns a missing craftable tool needed by an
 * unstaffed active workplace when the player has an active toolsmith, zero free
 * copies of that tool in stock, and hasn't already queued it as urgent.
 */
export function nextUrgentMissingTool(session: Session, player: number): string | null {
  const playerState = session.state.players[player - 1]
  if (!playerState) return null
  let hasToolsmith = false
  for (const b of session.state.buildings.values()) {
    if (b.owner === player && b.phase === 'active' && !b.suspended && b.type === 'toolsmith') {
      hasToolsmith = true
      break
    }
  }
  if (!hasToolsmith) return null

  const craftableTools = new Set(session.rules.tools ?? [])
  const alreadyUrgent = new Set(playerState.settings.urgentTools ?? [])
  const stock = session.view(player).goods

  for (const b of session.state.buildings.values()) {
    if (b.owner !== player || b.phase !== 'active' || b.suspended || b.worker) continue
    const rule = session.context.building.get(b.type)
    if (!rule?.worker) continue
    const prof = session.context.profession.get(rule.worker)
    const tool = prof?.tool
    if (!tool || !craftableTools.has(tool)) continue
    if ((stock[tool] ?? 0) > 0 || alreadyUrgent.has(tool)) continue
    return tool
  }
  return null
}
