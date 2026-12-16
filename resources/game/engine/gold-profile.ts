import type { BuildingRule, InterventionRule, ObjectRule, ProfessionRule, RulesProfile } from './rules'
import { validateRules } from './rules'

const ALL_RACES = ['roman', 'egyptian', 'asian', 'amazon'] as const

/**
 * Composes a unified Settlers III Gold multi-civilization rules profile from the four
 * faction engineering profiles so Romans, Egyptians, Asians, and Amazons can play
 * simultaneously on one map, each with their own exclusive buildings, offerings,
 * siege engines, and eight divine interventions.
 */
export function buildGoldProfile(factions: Record<typeof ALL_RACES[number], RulesProfile>, version = '0.1.0'): RulesProfile {
  const base = structuredClone(factions.roman)
  const goods = [...base.goods]
  const objects = [...base.objects]
  const objectIds = new Set(objects.map(o => o.id))
  const professions = [...base.professions]
  const professionIds = new Set(professions.map(p => p.id))
  const buildingMap = new Map<string, { rule: BuildingRule, races: Set<string> }>()
  const interventionMap = new Map<string, { rule: InterventionRule, races: Set<string> }>()

  for (const race of ALL_RACES) {
    const profile = factions[race]
    for (const g of profile.goods) if (!goods.includes(g)) goods.push(g)
    for (const o of profile.objects) {
      if (!objectIds.has(o.id)) {
        objectIds.add(o.id)
        objects.push(structuredClone(o))
      }
    }
    for (const p of profile.professions) {
      if (!professionIds.has(p.id)) {
        professionIds.add(p.id)
        professions.push(structuredClone(p))
      }
    }
    for (const b of profile.buildings) {
      const existing = buildingMap.get(b.id)
      if (existing) existing.races.add(race)
      else buildingMap.set(b.id, { rule: structuredClone(b), races: new Set([race]) })
    }
    for (const inv of profile.religion?.interventions ?? []) {
      const existing = interventionMap.get(inv.id)
      if (existing) existing.races.add(race)
      else interventionMap.set(inv.id, { rule: structuredClone(inv), races: new Set([race]) })
    }
  }

  const buildings: BuildingRule[] = [...buildingMap.values()].map(({ rule, races }) => {
    const next = structuredClone(rule)
    if (races.size < ALL_RACES.length) next.civilizations = [...races]
    if (next.id === 'small-temple') {
      next.inputs = { wine: 8, keg: 8, liquor: 8, mead: 8 }
    }
    return next
  })

  const interventions: InterventionRule[] = [...interventionMap.values()].map(({ rule, races }) => {
    const next = structuredClone(rule)
    if (races.size < ALL_RACES.length) next.civilizations = [...races]
    return next
  })

  const gold: RulesProfile = {
    ...base,
    id: 'gold-engineering',
    version,
    description: 'Unified Settlers III Gold multi-civilization profile supporting Romans, Egyptians, Asians, and Amazons simultaneously on one map with per-faction buildings, offerings, siege engines, and 32 divine interventions.',
    goods,
    objects: objects as ObjectRule[],
    professions: professions as ProfessionRule[],
    buildings,
    religion: base.religion
      ? {
          ...base.religion,
          offerings: { roman: 'wine', egyptian: 'keg', asian: 'liquor', amazon: 'mead' },
          interventions,
        }
      : undefined,
    evidence: {
      ...factions.egyptian.evidence,
      ...factions.asian.evidence,
      ...factions.amazon.evidence,
      ...base.evidence,
    },
  }
  return validateRules(gold)
}
