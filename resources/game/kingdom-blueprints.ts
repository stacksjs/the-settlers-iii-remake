import {
  buildingAdjacencyMultiplier,
  KINGDOM_BUILDINGS,
  type KingdomBuildingInstance,
  type KingdomBuildingType,
} from './kingdom-sim'

export interface BlueprintSlot {
  buildingType: KingdomBuildingType
  gridX: number
  gridY: number
}

export interface CuratedCityBlueprint {
  id: string
  name: string
  minAge: number
  tagline: string
  slots: readonly BlueprintSlot[]
}

/** Curated Age I-IV adjacency-optimized Capital district blueprints. */
export const CURATED_CITY_BLUEPRINTS: readonly CuratedCityBlueprint[] = Object.freeze([
  {
    id: 'age1-timber-heart',
    name: 'Timber & Quarry Heart (Age I)',
    minAge: 1,
    tagline: 'Pairs Woodcutter, Forester, and Sawmill around your Storage Vault for +30% timber flow.',
    slots: [
      { buildingType: 'castle', gridX: 3, gridY: 3 },
      { buildingType: 'storage-area', gridX: 4, gridY: 3 },
      { buildingType: 'sawmill', gridX: 4, gridY: 2 },
      { buildingType: 'woodcutter', gridX: 3, gridY: 2 },
      { buildingType: 'forester', gridX: 2, gridY: 2 },
      { buildingType: 'stonecutter', gridX: 5, gridY: 3 },
      { buildingType: 'barracks', gridX: 3, gridY: 4 },
      { buildingType: 'watchtower', gridX: 2, gridY: 4 },
    ],
  },
  {
    id: 'age2-iron-bakery',
    name: 'Iron & Bakery Ring (Age II)',
    minAge: 2,
    tagline: 'Clusters Grain Farm -> Windmill -> Bakery and Coal/Iron Mines around Smelters & Weaponsmith.',
    slots: [
      { buildingType: 'castle', gridX: 4, gridY: 4 },
      { buildingType: 'storage-area', gridX: 5, gridY: 4 },
      { buildingType: 'grain-farm', gridX: 3, gridY: 2 },
      { buildingType: 'windmill', gridX: 4, gridY: 2 },
      { buildingType: 'bakery', gridX: 5, gridY: 2 },
      { buildingType: 'coal-mine', gridX: 2, gridY: 4 },
      { buildingType: 'iron-mine', gridX: 2, gridY: 5 },
      { buildingType: 'iron-smelter', gridX: 3, gridY: 5 },
      { buildingType: 'weaponsmith', gridX: 4, gridY: 5 },
      { buildingType: 'barracks', gridX: 5, gridY: 5 },
    ],
  },
  {
    id: 'age3-war-forge',
    name: 'Imperial War Forge (Age III)',
    minAge: 3,
    tagline: 'Balances Golden Treasury smelters, Temple mana sanctum, and Siege/Harbor corridors.',
    slots: [
      { buildingType: 'castle', gridX: 4, gridY: 4 },
      { buildingType: 'storage-area', gridX: 5, gridY: 4 },
      { buildingType: 'gold-mine', gridX: 6, gridY: 3 },
      { buildingType: 'gold-smelter', gridX: 6, gridY: 4 },
      { buildingType: 'small-temple', gridX: 5, gridY: 5 },
      { buildingType: 'large-temple', gridX: 6, gridY: 5 },
      { buildingType: 'harbor', gridX: 1, gridY: 1 },
      { buildingType: 'marketplace', gridX: 2, gridY: 1 },
    ],
  },
  {
    id: 'age4-pantheon-citadel',
    name: 'Pantheon Wonder Citadel (Age IV)',
    minAge: 4,
    tagline: 'Centers your Great Wonder beside Castle, Vault, and Twin Temples for maximum endgame synergy.',
    slots: [
      { buildingType: 'great-wonder', gridX: 5, gridY: 5 },
      { buildingType: 'castle', gridX: 4, gridY: 5 },
      { buildingType: 'storage-area', gridX: 6, gridY: 5 },
      { buildingType: 'large-temple', gridX: 5, gridY: 6 },
      { buildingType: 'small-temple', gridX: 4, gridY: 6 },
      { buildingType: 'gold-smelter', gridX: 6, gridY: 6 },
    ],
  },
])

export interface BlueprintPlacement {
  buildingId: number
  gridX: number
  gridY: number
}

export interface BlueprintOptimizationPreview {
  placements: BlueprintPlacement[]
  beforeBonusPct: number
  afterBonusPct: number
  gainPct: number
  movedCount: number
}

function sumAdjacencyBonusPct(buildings: readonly KingdomBuildingInstance[]): number {
  let total = 0
  for (const b of buildings) {
    if (b.status !== 'active') continue
    const adj = buildingAdjacencyMultiplier(b, buildings).multiplier
    total += Math.round((adj - 1) * 100)
  }
  return total
}

/**
 * Computes a deterministic greedy adjacency-maximizing rearrangement for all active
 * buildings in a Capital grid, preserving exact building IDs and bounds.
 */
export function optimizeCapitalLayout(
  buildings: readonly KingdomBuildingInstance[],
  gridSize: number,
  preferredBlueprint?: CuratedCityBlueprint | null,
): BlueprintOptimizationPreview {
  const beforeBonusPct = sumAdjacencyBonusPct(buildings)
  const size = Math.max(4, Math.min(14, Math.floor(gridSize || 8)))
  const locked = buildings.filter(b => b.status !== 'active')
  const active = buildings.filter(b => b.status === 'active')
  if (active.length <= 1) {
    return {
      placements: active.map(b => ({ buildingId: b.id, gridX: b.gridX, gridY: b.gridY })),
      beforeBonusPct,
      afterBonusPct: beforeBonusPct,
      gainPct: 0,
      movedCount: 0,
    }
  }

  const occupied = new Set<string>(locked.map(b => `${b.gridX},${b.gridY}`))
  const placed: KingdomBuildingInstance[] = [...locked]

  // Sort high-synergy hub buildings first so neighbors cluster tightly around them
  const sorted = active.slice().sort((a, b) => {
    const sa = (KINGDOM_BUILDINGS[a.buildingType]?.synergyWith?.length ?? 0) * 10 + a.level
    const sb = (KINGDOM_BUILDINGS[b.buildingType]?.synergyWith?.length ?? 0) * 10 + b.level
    return sb - sa || a.id - b.id
  })

  const center = Math.floor(size / 2)
  const blueprintPool = preferredBlueprint ? [...preferredBlueprint.slots] : []

  for (const b of sorted) {
    // 1. Honor curated blueprint coordinate if available & free
    const bpIdx = blueprintPool.findIndex(s => s.buildingType === b.buildingType && s.gridX < size && s.gridY < size && !occupied.has(`${s.gridX},${s.gridY}`))
    if (bpIdx >= 0) {
      const slot = blueprintPool.splice(bpIdx, 1)[0]!
      occupied.add(`${slot.gridX},${slot.gridY}`)
      placed.push({ ...b, gridX: slot.gridX, gridY: slot.gridY })
      continue
    }

    // 2. Otherwise pick the free coordinate maximizing marginal adjacency synergy (tie-break closest to center)
    let bestX = b.gridX
    let bestY = b.gridY
    let bestScore = -Infinity
    const spec = KINGDOM_BUILDINGS[b.buildingType]
    const wants = new Set<KingdomBuildingType>(spec?.synergyWith ?? [])

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (occupied.has(`${x},${y}`)) continue
        let score = 0
        for (const other of placed) {
          if (other.status !== 'active') continue
          const dx = Math.abs(other.gridX - x)
          const dy = Math.abs(other.gridY - y)
          if (dx > 1 || dy > 1) continue
          if (wants.has(other.buildingType)) score += 15
          const otherWants = KINGDOM_BUILDINGS[other.buildingType]?.synergyWith
          if (otherWants?.includes(b.buildingType)) score += 15
        }
        const dist = Math.abs(x - center) + Math.abs(y - center)
        score -= dist * 0.25
        if (score > bestScore) {
          bestScore = score
          bestX = x
          bestY = y
        }
      }
    }
    occupied.add(`${bestX},${bestY}`)
    placed.push({ ...b, gridX: bestX, gridY: bestY })
  }

  const afterBonusPct = sumAdjacencyBonusPct(placed)
  const placements = placed
    .filter(b => b.status === 'active')
    .map(b => ({ buildingId: b.id, gridX: b.gridX, gridY: b.gridY }))
  const origMap = new Map(active.map(b => [b.id, `${b.gridX},${b.gridY}`]))
  const movedCount = placements.filter(p => origMap.get(p.buildingId) !== `${p.gridX},${p.gridY}`).length

  return {
    placements,
    beforeBonusPct,
    afterBonusPct,
    gainPct: afterBonusPct - beforeBonusPct,
    movedCount,
  }
}

/** Encodes a compact shareable Capital layout code (`S3BP1:...`). */
export function encodeBlueprintCode(slots: readonly BlueprintSlot[]): string {
  const parts = slots
    .slice(0, 64)
    .map(s => `${s.buildingType}@${s.gridX},${s.gridY}`)
  return `S3BP1:${parts.join(';')}`
}

/** Decodes a shareable Capital blueprint code safely (returns null if invalid). */
export function decodeBlueprintCode(raw: string): BlueprintSlot[] | null {
  const trimmed = String(raw || '').trim()
  if (!trimmed.startsWith('S3BP1:')) return null
  const body = trimmed.slice(6).trim()
  if (!body) return null
  const out: BlueprintSlot[] = []
  for (const token of body.split(';').slice(0, 64)) {
    const m = /^([a-z-]+)@(\d{1,2}),(\d{1,2})$/.exec(token.trim())
    if (!m) continue
    const bType = m[1] as KingdomBuildingType
    if (!(bType in KINGDOM_BUILDINGS)) continue
    out.push({ buildingType: bType, gridX: Number(m[2]), gridY: Number(m[3]) })
  }
  return out.length ? out : null
}
