import type { Point, Session } from './engine'

export interface PlacementYieldInfo {
  count: number
  label: string
  rating: 'rich' | 'fair' | 'scarce'
  grade: 'S' | 'A' | 'B' | 'C'
  radius: number
}

function gradeFromThresholds(count: number, s: number, a: number, b: number): 'S' | 'A' | 'B' | 'C' {
  if (count >= s) return 'S'
  if (count >= a) return 'A'
  if (count >= b) return 'B'
  return 'C'
}

/**
 * Counts harvestable trees, stone outcrops, fish schools, arable grass, or
 * surveyed mineral veins inside a building's working radius before placement.
 */
export function evaluatePlacementYield(
  session: Session,
  player: number,
  buildingId: string,
  at: Point,
): PlacementYieldInfo | null {
  const rule = session.context.building.get(buildingId)
  if (!rule) return null
  const wf = rule.workflow
  const map = session.state.map
  const viewer = session.state.players[player - 1]
  if (!viewer) return null

  const radius = 'radius' in wf && typeof wf.radius === 'number' ? Math.min(18, Math.max(2, wf.radius)) : 0
  if (radius <= 0) return null

  const x0 = Math.max(0, at.x - radius)
  const x1 = Math.min(map.width - 1, at.x + radius)
  const y0 = Math.max(0, at.y - radius)
  const y1 = Math.min(map.height - 1, at.y + radius)
  const r2 = radius * radius

  // Mines: count surveyed deposits of the matching mineral within working radius.
  if (wf.kind === 'extract' && wf.resource) {
    let veins = 0
    for (const sign of viewer.signs.values()) {
      if (sign.good !== wf.resource || sign.amount <= 0) continue
      const sx = sign.tile % map.width
      const sy = Math.floor(sign.tile / map.width)
      const dx = sx - at.x
      const dy = sy - at.y
      if (dx * dx + dy * dy <= r2) veins += sign.amount
    }
    const rating = veins >= 6 ? 'rich' : veins >= 1 ? 'fair' : 'scarce'
    return {
      count: veins,
      label: veins > 0 ? `${veins} ${wf.resource} deposit${veins === 1 ? '' : 's'}` : `No surveyed ${wf.resource}`,
      rating,
      grade: gradeFromThresholds(veins, 14, 6, 1),
      radius,
    }
  }

  // Harvesters: trees, stone, and water/fishing edges.
  if (wf.kind === 'harvest') {
    let count = 0
    const targetObj = wf.object
    const objects = session.rules.objects
    for (let y = y0; y <= y1; y++) {
      const dy = y - at.y
      const row = y * map.width
      for (let x = x0; x <= x1; x++) {
        const dx = x - at.x
        if (dx * dx + dy * dy > r2) continue
        const t = row + x
        if (!viewer.explored[t]) continue
        const code = map.object[t]!
        const obj = code > 0 ? objects[code - 1] : undefined
        if (obj && obj.id === targetObj) count++
      }
    }
    const noun = targetObj === 'tree'
      ? 'trees'
      : targetObj === 'stone'
        ? 'stone'
        : `${targetObj} nodes`
    const rating = count >= 10 ? 'rich' : count >= 3 ? 'fair' : 'scarce'
    return { count, label: `${count} ${noun}`, rating, grade: gradeFromThresholds(count, 18, 10, 3), radius }
  }

  // Cultivators: forester / grain farm / winery / beekeeper arable tiles.
  if (wf.kind === 'cultivate' && wf.ground?.length) {
    const allowed = new Set(wf.ground)
    const terrains = session.rules.terrain
    let count = 0
    for (let y = y0; y <= y1; y++) {
      const dy = y - at.y
      const row = y * map.width
      for (let x = x0; x <= x1; x++) {
        const dx = x - at.x
        if (dx * dx + dy * dy > r2) continue
        const t = row + x
        if (!viewer.explored[t] || map.owner[t] !== player || map.object[t] !== 0) continue
        const ter = terrains[map.terrain[t]!]
        if (ter && allowed.has(ter.id)) count++
      }
    }
    const rating = count >= 24 ? 'rich' : count >= 8 ? 'fair' : 'scarce'
    return { count, label: `${count} fertile tiles`, rating, grade: gradeFromThresholds(count, 40, 24, 8), radius }
  }

  return null
}
