export interface BlueprintDefinition {
  id: string
  name: string
  description: string
  buildings: readonly string[]
}

export interface BlueprintStatus {
  id: string
  name: string
  description: string
  steps: { id: string, name: string, count: number, done: boolean }[]
  completed: number
  total: number
  nextBuilding: string | null
  nextName: string | null
  remainingCost: { good: string, need: number, have: number }[]
}

export const SETTLEMENT_BLUEPRINTS: readonly BlueprintDefinition[] = [
  {
    id: 'timber-starter',
    name: 'Timber Starter',
    description: 'Renewable logs and planks to kick off construction.',
    buildings: ['woodcutter', 'forester', 'sawmill'],
  },
  {
    id: 'stone-housing',
    name: 'Stone & Housing',
    description: 'Quarry stone and expand your carrier workforce.',
    buildings: ['stonecutter', 'small-residence', 'storage'],
  },
  {
    id: 'bread-chain',
    name: 'Bread & Water',
    description: 'Full grain-to-bread food loop to keep mines running.',
    buildings: ['grain-farm', 'waterworks', 'windmill', 'bakery'],
  },
  {
    id: 'iron-army',
    name: 'Iron & Barracks',
    description: 'Smelt iron, forge weapons, and train soldiers.',
    buildings: ['iron-smelter', 'weaponsmith', 'barracks'],
  },
  {
    id: 'gold-faith',
    name: 'Gold & Temple',
    description: 'Boost fighting power with gold and unlock priest spells.',
    buildings: ['gold-smelter', 'small-temple', 'big-temple'],
  },
]

export function evaluateBlueprints(
  catalog: readonly { id: string, name: string, rawCost: Record<string, number> }[],
  buildingCounts: Record<string, { active: number, sites: number }>,
  goods: readonly { key: string, amount: number }[],
): BlueprintStatus[] {
  const catalogById = new Map(catalog.map(item => [item.id, item]))
  const stockByGood = new Map(goods.map(item => [item.key, item.amount]))

  return SETTLEMENT_BLUEPRINTS.map(bp => {
    const valid = bp.buildings.filter(id => catalogById.has(id))
    const steps = valid.map(id => {
      const rec = buildingCounts[id]
      const count = (rec?.active ?? 0) + (rec?.sites ?? 0)
      return { id, name: catalogById.get(id)?.name ?? id, count, done: count > 0 }
    })
    const next = steps.find(s => !s.done) ?? null
    const remaining: Record<string, number> = {}
    for (const step of steps) {
      if (step.done) continue
      const cost = catalogById.get(step.id)?.rawCost ?? {}
      for (const [good, need] of Object.entries(cost)) {
        remaining[good] = (remaining[good] ?? 0) + need
      }
    }
    const remainingCost = Object.entries(remaining).map(([good, need]) => ({
      good,
      need,
      have: stockByGood.get(good) ?? 0,
    }))
    return {
      id: bp.id,
      name: bp.name,
      description: bp.description,
      steps,
      completed: steps.filter(s => s.done).length,
      total: steps.length,
      nextBuilding: next?.id ?? null,
      nextName: next?.name ?? null,
      remainingCost,
    }
  }).filter(bp => bp.total > 0)
}
