import type { Point, Session } from './engine'
import { findBuildingSite } from './engine'

export interface SupplyBlueprint {
  id: 'lumber-trio' | 'bakery-complex' | 'iron-works' | 'border-outpost'
  name: string
  summary: string
  buildings: readonly string[]
  image: string
}

export const SUPPLY_BLUEPRINTS: readonly SupplyBlueprint[] = [
  {
    id: 'lumber-trio',
    name: 'Lumber Trio',
    summary: 'Woodcutter + Forester + Sawmill',
    buildings: ['woodcutter', 'forester', 'sawmill'],
    image: '/assets/settlers-original/sawmill.png',
  },
  {
    id: 'bakery-complex',
    name: 'Bakery Complex',
    summary: 'Farm + Windmill + Bakery',
    buildings: ['farm', 'windmill', 'bakery'],
    image: '/assets/settlers-original/bakery.png',
  },
  {
    id: 'iron-works',
    name: 'Iron Works',
    summary: 'Iron Smelter + Weapon Smith + Storage',
    buildings: ['iron-smelter', 'weaponsmith', 'storage'],
    image: '/assets/settlers-original/iron-smelter.png',
  },
  {
    id: 'border-outpost',
    name: 'Border Outpost',
    summary: 'Small Tower + Healer + Residence',
    buildings: ['small-tower', 'healer', 'small-residence'],
    image: '/assets/settlers-original/small-tower.png',
  },
] as const

export interface PlannedBlueprintPlot {
  building: string
  x: number
  y: number
}

/**
 * Finds valid, non-overlapping ground plots near `anchor` for each building in a blueprint
 * supported by the current session's faction rules.
 */
export function planBlueprintSites(
  session: Session,
  player: number,
  blueprintId: string,
  anchor: Point,
  radius = 18,
): PlannedBlueprintPlot[] {
  const bp = SUPPLY_BLUEPRINTS.find(b => b.id === blueprintId)
  if (!bp) return []
  const planned: PlannedBlueprintPlot[] = []
  const reserved = new Set<string>()

  const nearReserved = (x: number, y: number): boolean => {
    for (const p of planned) {
      if (Math.hypot(p.x - x, p.y - y) < 4.5) return true
    }
    return reserved.has(`${x},${y}`)
  }

  for (const buildingType of bp.buildings) {
    if (!session.context.building.has(buildingType)) continue
    let chosen: Point | null = null
    for (let r = 0; r <= radius && !chosen; r += 2) {
      for (let dy = -r; dy <= r && !chosen; dy += 2) {
        for (let dx = -r; dx <= r && !chosen; dx += 2) {
          if (r > 0 && Math.abs(dx) < r && Math.abs(dy) < r) continue
          const cx = anchor.x + dx
          const cy = anchor.y + dy
          if (nearReserved(cx, cy)) continue
          if (session.placement(player, buildingType, cx, cy) === null) {
            chosen = { x: cx, y: cy }
          }
        }
      }
    }
    if (!chosen) {
      const fallback = findBuildingSite(session, player, buildingType, anchor, radius)
      if (fallback && !nearReserved(fallback.x, fallback.y)) chosen = fallback
    }
    if (chosen) {
      planned.push({ building: buildingType, x: chosen.x, y: chosen.y })
      reserved.add(`${chosen.x},${chosen.y}`)
    }
  }

  return planned
}
