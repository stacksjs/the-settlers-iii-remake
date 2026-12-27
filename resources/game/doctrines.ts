import type { RulesProfile } from './engine'
import type { PlayerSettings } from './engine/state'

export type DoctrineId = 'balanced' | 'boom' | 'war' | 'temple' | 'gold'

export interface EconomyDoctrine {
  id: DoctrineId
  name: string
  tagline: string
  priority: readonly string[]
  distribution: Readonly<Record<string, Readonly<Record<string, number>>>>
}

export const ECONOMY_DOCTRINES: readonly EconomyDoctrine[] = [
  {
    id: 'balanced',
    name: 'Balanced',
    tagline: 'Even distribution across construction, food, metal, and faith.',
    priority: ['plank', 'stone', 'log', 'iron', 'coal', 'gold', 'bread', 'meat', 'fish'],
    distribution: {
      plank: { shipyard: 5, toolsmith: 5, 'siege-workshop': 5 },
      coal: { 'iron-smelter': 5, 'gold-smelter': 5, weaponsmith: 5, toolsmith: 5 },
      iron: { weaponsmith: 5, toolsmith: 5 },
    },
  },
  {
    id: 'boom',
    name: 'Boom Economy',
    tagline: 'Prioritize planks, stone, and toolsmithing to expand fast.',
    priority: ['plank', 'stone', 'log', 'hammer', 'shovel', 'saw', 'axe', 'pickaxe', 'iron', 'coal'],
    distribution: {
      plank: { toolsmith: 8, shipyard: 3, 'siege-workshop': 2 },
      coal: { 'iron-smelter': 7, toolsmith: 9, weaponsmith: 2, 'gold-smelter': 2 },
      iron: { toolsmith: 9, weaponsmith: 2 },
      bread: { 'coal-mine': 8, 'iron-mine': 8, 'gold-mine': 2 },
    },
  },
  {
    id: 'war',
    name: 'War Machine',
    tagline: 'Funnel coal, iron, and rations straight to weaponsmiths and mines.',
    priority: ['sword', 'spear', 'bow', 'iron', 'coal', 'ironore', 'bread', 'meat', 'fish', 'plank'],
    distribution: {
      coal: { 'iron-smelter': 9, weaponsmith: 10, toolsmith: 2, 'gold-smelter': 2 },
      iron: { weaponsmith: 10, toolsmith: 1 },
      bread: { 'coal-mine': 9, 'iron-mine': 9, 'gold-mine': 2 },
      meat: { 'iron-mine': 10, 'coal-mine': 7, 'gold-mine': 2 },
      fish: { 'coal-mine': 9, 'iron-mine': 8, 'gold-mine': 2 },
    },
  },
  {
    id: 'temple',
    name: 'Temple & Manna',
    tagline: 'Route sacred offerings and harvests to temples for fast spells and rank-ups.',
    priority: ['wine', 'beer', 'rice-liquor', 'mead', 'honey', 'rice', 'grain', 'water', 'plank', 'stone'],
    distribution: {
      water: { bakery: 4, brewery: 10, 'mead-brewery': 10, 'donkey-farm': 2 },
      grain: { mill: 4, brewery: 10, 'pig-farm': 3, 'donkey-farm': 2 },
      coal: { 'iron-smelter': 5, weaponsmith: 5, 'gold-smelter': 4, toolsmith: 4 },
    },
  },
  {
    id: 'gold',
    name: 'Gold Rush',
    tagline: 'Maximize Kampfkraft fighting power by feeding gold mines and smelters.',
    priority: ['gold', 'goldore', 'coal', 'fish', 'bread', 'meat', 'plank', 'stone'],
    distribution: {
      coal: { 'gold-smelter': 10, 'iron-smelter': 5, weaponsmith: 4, toolsmith: 3 },
      fish: { 'gold-mine': 10, 'coal-mine': 7, 'iron-mine': 4 },
      bread: { 'gold-mine': 10, 'coal-mine': 7, 'iron-mine': 4 },
      meat: { 'gold-mine': 10, 'coal-mine': 6, 'iron-mine': 4 },
    },
  },
]

/** Builds a rules-validated PlayerSettings patch for the chosen economy doctrine. */
export function buildDoctrineSettings(id: DoctrineId, rules: RulesProfile): Partial<PlayerSettings> {
  const doctrine = ECONOMY_DOCTRINES.find(d => d.id === id) ?? ECONOMY_DOCTRINES[0]!
  const validGoods = new Set(rules.goods)
  const validBuildings = new Set(rules.buildings.map(b => b.id))

  const transportPriority = doctrine.priority.filter(g => validGoods.has(g))
  const distribution: Record<string, Record<string, number>> = {}
  for (const [good, targets] of Object.entries(doctrine.distribution)) {
    if (!validGoods.has(good)) continue
    const clean: Record<string, number> = {}
    for (const [building, share] of Object.entries(targets)) {
      if (validBuildings.has(building)) clean[building] = Math.max(0, Math.min(10, Math.round(share)))
    }
    if (Object.keys(clean).length) distribution[good] = clean
  }
  return { transportPriority, distribution }
}

export interface SettlementMilestone {
  id: string
  title: string
  detail: string
}

export interface MilestoneInput {
  population: number
  goldBars: number
  ironBars: number
  fightingPowerPercent: number
  temples: number
  buildings: number
  soldiers: number
}

const MILESTONE_CHECKS: readonly { id: string, title: string, detail: string, test: (m: MilestoneInput) => boolean }[] = [
  { id: 'pop-60', title: 'Thriving Village', detail: 'Your settlement passed 60 settlers.', test: m => m.population >= 60 },
  { id: 'pop-100', title: 'Centurion City', detail: '100 settlers now march under your banner.', test: m => m.population >= 100 },
  { id: 'iron-1', title: 'Iron Age Forged', detail: 'First iron bar smelted for weapons and tools.', test: m => m.ironBars >= 1 },
  { id: 'gold-1', title: 'Royal Treasury', detail: 'First gold bar smelted — fighting power rises!', test: m => m.goldBars >= 1 },
  { id: 'power-110', title: 'Battle-Hardened', detail: 'Fighting Power reached 110% or higher.', test: m => m.fightingPowerPercent >= 110 },
  { id: 'temple-1', title: 'Favor of the Gods', detail: 'Your first temple stands ready for offerings.', test: m => m.temples >= 1 },
  { id: 'army-15', title: 'Legion Assembled', detail: '15 trained soldiers stand ready to march.', test: m => m.soldiers >= 15 },
]

/** Returns newly crossed milestones not yet present in `seen` (and marks them in `seen`). */
export function evaluateMilestones(input: MilestoneInput, seen: Set<string>): SettlementMilestone[] {
  const unlocked: SettlementMilestone[] = []
  for (const check of MILESTONE_CHECKS) {
    if (seen.has(check.id)) continue
    if (check.test(input)) {
      seen.add(check.id)
      unlocked.push({ id: check.id, title: check.title, detail: check.detail })
    }
  }
  return unlocked
}
