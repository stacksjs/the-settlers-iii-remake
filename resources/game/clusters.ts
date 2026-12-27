import type { Point, Session } from './engine'

export type ClusterBlueprintId = 'starter-timber' | 'bread-chain' | 'iron-forge' | 'gold-mint'

export interface ClusterBlueprint {
  id: ClusterBlueprintId
  name: string
  summary: string
  buildings: readonly string[]
}

export const ECONOMY_CLUSTERS: readonly ClusterBlueprint[] = Object.freeze([
  {
    id: 'starter-timber',
    name: 'Starter Timber Cluster',
    summary: 'Woodcutter + Forester + Sawmill placed on nearby valid tiles.',
    buildings: ['woodcutter', 'forester', 'sawmill'],
  },
  {
    id: 'bread-chain',
    name: 'Bread Provision Chain',
    summary: 'Grain Farm + Windmill + Waterworks + Bakery.',
    buildings: ['grain-farm', 'mill', 'waterworks', 'bakery'],
  },
  {
    id: 'iron-forge',
    name: 'Iron & Arms Forge',
    summary: 'Iron Smelter + Weaponsmith + Toolsmith.',
    buildings: ['iron-smelter', 'weaponsmith', 'toolsmith'],
  },
  {
    id: 'gold-mint',
    name: 'Gold & Treasury Cluster',
    summary: 'Gold Smelter + Storage Area for Kampfkraft hoarding.',
    buildings: ['gold-smelter', 'storage'],
  },
])

export interface PlannedClusterSite {
  building: string
  x: number
  y: number
}

/**
 * Finds deterministic, non-overlapping legal building sites near `origin` for every
 * building in an Economy Cluster blueprint using the engine's real placement rules.
 */
export function planClusterSites(
  session: Session,
  player: number,
  clusterId: ClusterBlueprintId,
  origin: Point,
  searchRadius = 14,
): PlannedClusterSite[] {
  const blueprint = ECONOMY_CLUSTERS.find(c => c.id === clusterId)
  if (!blueprint) return []
  const { width, height } = session.state.map
  const chosen: PlannedClusterSite[] = []
  const tooClose = (x: number, y: number): boolean => chosen.some(pt => Math.hypot(pt.x - x, pt.y - y) < 5)

  for (const building of blueprint.buildings) {
    if (!session.context.building.has(building)) continue
    let best: Point | null = null
    for (let r = 0; r <= searchRadius && !best; r++) {
      for (let dy = -r; dy <= r && !best; dy++) {
        for (let dx = -r; dx <= r && !best; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
          const x = origin.x + dx
          const y = origin.y + dy
          if (x < 1 || y < 1 || x >= width - 1 || y >= height - 1) continue
          if (tooClose(x, y)) continue
          if (session.placement(player, building, x, y) === null) best = { x, y }
        }
      }
    }
    if (best) chosen.push({ building, x: best.x, y: best.y })
  }
  return chosen
}

export interface ProductionCapRule {
  id: string
  label: string
  buildingType: string
  goods: readonly string[]
  cap: number
}

export const DEFAULT_PRODUCTION_CAPS: readonly ProductionCapRule[] = Object.freeze([
  { id: 'weapons-cap', label: 'Weaponsmith cap', buildingType: 'weaponsmith', goods: ['sword', 'spear', 'bow'], cap: 0 },
  { id: 'gold-cap', label: 'Gold Smelter cap', buildingType: 'gold-smelter', goods: ['gold'], cap: 0 },
  { id: 'plank-cap', label: 'Sawmill cap', buildingType: 'sawmill', goods: ['plank'], cap: 0 },
  { id: 'bread-cap', label: 'Bakery cap', buildingType: 'bakery', goods: ['bread'], cap: 0 },
])

export interface ProductionCapDecision {
  buildingId: number
  buildingType: string
  suspended: boolean
  reason: string
}

/**
 * Evaluates stockpile cap rules (0 = unlimited) with 2-unit hysteresis and returns
 * legal suspend/resume commands so determinism and replay verification stay intact.
 */
export function evaluateProductionCaps(
  session: Session,
  player: number,
  caps: Readonly<Record<string, number>>,
): ProductionCapDecision[] {
  const decisions: ProductionCapDecision[] = []
  const view = session.view(player)
  for (const rule of DEFAULT_PRODUCTION_CAPS) {
    const cap = caps[rule.id] ?? 0
    if (!Number.isFinite(cap) || cap <= 0) continue
    let stock = 0
    for (const g of rule.goods) stock += view.goods[g] ?? 0
    for (const b of session.state.buildings.values()) {
      if (b.owner !== player || b.phase !== 'active' || b.type !== rule.buildingType) continue
      if (stock >= cap && !b.suspended) {
        decisions.push({ buildingId: b.id, buildingType: b.type, suspended: true, reason: `${rule.label} reached (${stock}/${cap})` })
      }
      else if (stock <= Math.max(0, cap - 2) && b.suspended) {
        decisions.push({ buildingId: b.id, buildingType: b.type, suspended: false, reason: `${rule.label} resumed (${stock}/${cap})` })
      }
    }
  }
  return decisions
}

export interface GarrisonBalanceOrder {
  buildingId: number
  action: 'fill' | 'strip'
  priority: number
}

/**
 * Computes frontier-first garrison auto-balance orders: border forts closest to
 * enemy buildings fill to full strength while safe interior towers strip to 1 guard.
 */
export function planFrontierGarrisons(session: Session, player: number): GarrisonBalanceOrder[] {
  const ownForts = [...session.state.buildings.values()].filter(b =>
    b.owner === player && b.phase === 'active' && !!session.context.building.get(b.type)?.military,
  )
  if (ownForts.length < 2) return []
  const enemyPoints: Point[] = []
  for (const b of session.state.buildings.values()) {
    if (b.owner !== player && b.phase === 'active') enemyPoints.push({ x: b.x, y: b.y })
  }
  const scored = ownForts.map(fort => {
    let minEnemy = Infinity
    for (const e of enemyPoints) {
      const d = Math.hypot(fort.x - e.x, fort.y - e.y)
      if (d < minEnemy) minEnemy = d
    }
    return { fort, dist: minEnemy }
  }).sort((a, b) => a.dist - b.dist || a.fort.id - b.fort.id)

  const frontierCount = Math.max(1, Math.ceil(scored.length / 2))
  return scored.map((entry, idx) => ({
    buildingId: entry.fort.id,
    action: idx < frontierCount ? 'fill' : 'strip',
    priority: idx + 1,
  }))
}
