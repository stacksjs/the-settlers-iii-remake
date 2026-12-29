import type { Point } from './engine'

export interface FormationUnit {
  id: number
  profession: string
}

export interface FormationAssignment {
  id: number
  x: number
  y: number
  rank: 'front' | 'rear'
}

/**
 * Computes classic two-rank RTS battle formation coordinates along the vector `start -> end`
 * (or perpendicular to the enemy bearing), placing swordsmen & pikemen in the front line
 * and bowmen safely in the rear rank behind them.
 */
export function planBattleFormation(
  units: readonly FormationUnit[],
  anchor: Point,
  facingTarget: Point,
  mapWidth: number,
  mapHeight: number,
): FormationAssignment[] {
  if (!units.length) return []

  const melee: FormationUnit[] = []
  const ranged: FormationUnit[] = []
  for (const u of units) {
    if (u.profession === 'bowman') ranged.push(u)
    else melee.push(u)
  }

  // Forward direction vector pointing toward the enemy / target
  const dx = facingTarget.x - anchor.x
  const dy = facingTarget.y - anchor.y
  const len = Math.hypot(dx, dy)
  const fx = len > 0.01 ? dx / len : 1
  const fy = len > 0.01 ? dy / len : 0
  // Perpendicular line vector (left-to-right across the formation front)
  const lx = -fy
  const ly = fx

  const clampX = (v: number) => Math.max(1, Math.min(mapWidth - 2, Math.round(v)))
  const clampY = (v: number) => Math.max(1, Math.min(mapHeight - 2, Math.round(v)))

  const assignments: FormationAssignment[] = []
  const placeRank = (group: FormationUnit[], forwardOffset: number, rank: 'front' | 'rear') => {
    const spacing = 1.6
    const half = (group.length - 1) / 2
    for (let i = 0; i < group.length; i++) {
      const lateral = (i - half) * spacing
      const x = clampX(anchor.x + fx * forwardOffset + lx * lateral)
      const y = clampY(anchor.y + fy * forwardOffset + ly * lateral)
      assignments.push({ id: group[i]!.id, x, y, rank })
    }
  }

  if (melee.length > 0 && ranged.length > 0) {
    placeRank(melee, 1.4, 'front')
    placeRank(ranged, -1.6, 'rear')
  }
  else if (melee.length > 0) {
    placeRank(melee, 0, 'front')
  }
  else {
    placeRank(ranged, 0, 'rear')
  }

  return assignments
}
