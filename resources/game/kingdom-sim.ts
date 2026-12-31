/**
 * Pure, deterministic Eternal Empire macro-simulation shared between server
 * (authoritative persistence) and web/native clients (smooth 1 Hz previews).
 */

import type { Race } from './engine/faction-names'

export type KingdomGood =
  | 'logs'
  | 'planks'
  | 'stone'
  | 'grain'
  | 'flour'
  | 'bread'
  | 'coal'
  | 'ironOre'
  | 'iron'
  | 'goldOre'
  | 'gold'
  | 'weapons'
  | 'sacredDrink'
  | 'manna'
  | 'relicShards'

export type KingdomStock = Record<KingdomGood, number>

export type KingdomBuildingType =
  | 'woodcutter'
  | 'forester'
  | 'sawmill'
  | 'stonecutter'
  | 'grain-farm'
  | 'windmill'
  | 'bakery'
  | 'storage-area'
  | 'residence'
  | 'coal-mine'
  | 'iron-mine'
  | 'gold-mine'
  | 'iron-smelter'
  | 'gold-smelter'
  | 'weaponsmith'
  | 'barracks'
  | 'healer-tent'
  | 'watchtower'
  | 'castle'
  | 'small-temple'
  | 'large-temple'
  | 'harbor'
  | 'marketplace'
  | 'siege-workshop'
  | 'great-wonder'

export type TechBranch = 'logistics' | 'metallurgy' | 'seafaring' | 'theology'

export interface KingdomBuildingSpec {
  type: KingdomBuildingType
  name: string
  category: 'forestry' | 'food' | 'mining' | 'military' | 'faith' | 'wonder'
  minAge: number
  maxCount: number
  sprite: string
  description: string
  baseCost: Partial<KingdomStock>
  baseBuildSeconds: number
  /** Primary raw yield per hour at level 1 (before synergy/festival/age multipliers). */
  produces?: { good: KingdomGood, perHour: number }
  /** Processing recipe per hour at level 1 (consumes inputs -> produces output). */
  converts?: { inputs: Partial<KingdomStock>, output: KingdomGood, perHour: number }
  /** Adjacent building types that grant +15% output/effect synergy. */
  synergyWith?: readonly KingdomBuildingType[]
  synergyLabel?: string
  powerPerLevel: number
}

export interface KingdomBuildingInstance {
  id: number
  buildingType: KingdomBuildingType
  level: number
  gridX: number
  gridY: number
  status: 'active' | 'constructing' | 'upgrading'
  startedAt: string
  completesAt: string
  damagedUntil?: string | null
}

export interface KingdomTechSpec {
  id: string
  branch: TechBranch
  name: string
  description: string
  maxLevel: number // 0 = infinite mastery rank
  minAge: number
  prereq?: { techId: string, level: number }
  baseCost: Partial<KingdomStock>
  baseSeconds: number
  effectPerLevelLabel: string
}

export interface ExpeditionRouteSpec {
  id: string
  name: string
  kind: 'trade' | 'naval'
  durationSeconds: number
  minHarborLevel: number
  minShips: number
  rationCost: Partial<KingdomStock>
  description: string
  baseRewards: Partial<KingdomStock>
  renownReward: number
  hasteMinutesReward: number
}

export interface GarrisonComposition {
  swordsmen: number
  archers: number
  spearmen: number
  priests: number
  siege: number
  donkeys: number
  ships: number
}

export interface CivilizationEmpireTraits {
  civilization: Race
  plankCostMult: number
  stoneCostMult: number
  quarryYieldMult: number
  goldSmelterYieldMult: number
  coalYieldMult: number
  mannaYieldMult: number
  marchSpeedMult: number
  expeditionSpeedMult: number
  academySpeedMult: number
  nativeBlessing: 'shield-of-jupiter' | 'wall-of-horus' | 'dragons-fog' | 'forest-ward'
  summary: string
  wonderPassive: string
}

export const CIVILIZATION_TRAITS: Readonly<Record<Race, CivilizationEmpireTraits>> = Object.freeze({
  roman: {
    civilization: 'roman',
    plankCostMult: 1,
    stoneCostMult: 1,
    quarryYieldMult: 1,
    goldSmelterYieldMult: 1,
    coalYieldMult: 1,
    mannaYieldMult: 1,
    marchSpeedMult: 1,
    expeditionSpeedMult: 1,
    academySpeedMult: 1,
    nativeBlessing: 'shield-of-jupiter',
    summary: 'Balanced masonry, +15% Watchtower & Swordsman power, -25% Shield of Jupiter manna.',
    wonderPassive: 'Grand Pantheon raises maximum Kampfkraft cap to 160% and boosts defense +10%.',
  },
  egyptian: {
    civilization: 'egyptian',
    plankCostMult: 0.85,
    stoneCostMult: 1.12,
    quarryYieldMult: 1.2,
    goldSmelterYieldMult: 1.2,
    coalYieldMult: 1,
    mannaYieldMult: 1,
    marchSpeedMult: 1,
    expeditionSpeedMult: 1,
    academySpeedMult: 1,
    nativeBlessing: 'wall-of-horus',
    summary: 'Wood-light stone masonry, +20% Quarry & Gold Smelter yield, -25% Wall of Horus manna.',
    wonderPassive: 'Solar Pyramid grants +15% Vault Floor protection and +15% Gold Bar smelting.',
  },
  asian: {
    civilization: 'asian',
    plankCostMult: 1.1,
    stoneCostMult: 0.85,
    quarryYieldMult: 1,
    goldSmelterYieldMult: 1,
    coalYieldMult: 1.25,
    mannaYieldMult: 1,
    marchSpeedMult: 1.05,
    expeditionSpeedMult: 1.2,
    academySpeedMult: 1.2,
    nativeBlessing: 'dragons-fog',
    summary: 'Stone-light timber halls, +25% Coal & Siege power, -25% Dragon\'s Fog manna.',
    wonderPassive: 'Jade Pagoda accelerates Naval Voyages & Academy Research by +20%.',
  },
  amazon: {
    civilization: 'amazon',
    plankCostMult: 0.95,
    stoneCostMult: 0.95,
    quarryYieldMult: 1,
    goldSmelterYieldMult: 1.05,
    coalYieldMult: 1,
    mannaYieldMult: 1.25,
    marchSpeedMult: 1.15,
    expeditionSpeedMult: 1.08,
    academySpeedMult: 1.05,
    nativeBlessing: 'forest-ward',
    summary: '+25% Manna, +20% Archer & Healer recovery, +15% March speed, -25% Forest Ward manna.',
    wonderPassive: 'Sacred Sun Temple grants +25% Manna & transmutation bonus gold bars.',
  },
})

export interface WonderCatalogEntry {
  civilization: Race
  name: string
  image: string
  tagline: string
  passiveSummary: string
}

export const GREAT_WONDERS: Readonly<Record<Race, WonderCatalogEntry>> = Object.freeze({
  roman: {
    civilization: 'roman',
    name: 'Grand Pantheon of Jupiter',
    image: '/images/wonders/roman-pantheon.webp',
    tagline: 'Gleaming marble columns crowned by golden eagles.',
    passiveSummary: '+10% max Kampfkraft cap (up to 160%) & +10% Capitol fortification.',
  },
  egyptian: {
    civilization: 'egyptian',
    name: 'Great Solar Pyramid of Horus',
    image: '/images/wonders/egyptian-pyramid.webp',
    tagline: 'Limestone monolith casting golden light across the frontier sea.',
    passiveSummary: '+15% Vault Floor safety & +15% Gold Smelter yield.',
  },
  asian: {
    civilization: 'asian',
    name: 'Celestial Jade Pagoda',
    image: '/images/wonders/asian-pagoda.webp',
    tagline: 'Nine mist-wrapped tiers carved in dragon-veined jade.',
    passiveSummary: '+20% Naval Expedition speed & +20% Imperial Academy research speed.',
  },
  amazon: {
    civilization: 'amazon',
    name: 'Sacred Sun Temple of Q\'nqüra',
    image: '/images/wonders/amazon-sun-tree.webp',
    tagline: 'Living emerald canopy woven around a golden sanctuary.',
    passiveSummary: '+25% Divine Manna generation & +10% Gold alchemy yield.',
  },
})

export const EMPTY_STOCK = (): KingdomStock => ({
  logs: 0,
  planks: 0,
  stone: 0,
  grain: 0,
  flour: 0,
  bread: 0,
  coal: 0,
  ironOre: 0,
  iron: 0,
  goldOre: 0,
  gold: 0,
  weapons: 0,
  sacredDrink: 0,
  manna: 0,
  relicShards: 0,
})

export const STARTER_STOCK = (): KingdomStock => ({
  ...EMPTY_STOCK(),
  logs: 60,
  planks: 160,
  stone: 120,
  grain: 40,
  bread: 50,
  coal: 30,
  ironOre: 20,
  iron: 25,
  gold: 6,
  weapons: 14,
  sacredDrink: 15,
  manna: 20,
})

export const EMPTY_GARRISON = (): GarrisonComposition => ({
  swordsmen: 0,
  archers: 0,
  spearmen: 0,
  priests: 0,
  siege: 0,
  donkeys: 0,
  ships: 0,
})

export const STARTER_GARRISON = (): GarrisonComposition => ({
  swordsmen: 8,
  archers: 6,
  spearmen: 6,
  priests: 1,
  siege: 0,
  donkeys: 6,
  ships: 1,
})

export const KINGDOM_GOOD_ICONS: Readonly<Record<KingdomGood, string>> = Object.freeze({
  logs: '/images/hud-hd/goods/log.webp',
  planks: '/images/hud-hd/goods/plank.webp',
  stone: '/images/hud-hd/goods/stone.webp',
  grain: '/images/hud-hd/goods/grain.webp',
  flour: '/images/hud-hd/goods/flour.webp',
  bread: '/images/hud-hd/goods/bread.webp',
  coal: '/images/hud-hd/goods/coal.webp',
  ironOre: '/images/hud-hd/goods/ironore.webp',
  iron: '/images/hud-hd/goods/iron.webp',
  goldOre: '/images/hud-hd/goods/goldore.webp',
  gold: '/images/hud-hd/goods/gold.webp',
  weapons: '/images/hud-hd/goods/sword.webp',
  sacredDrink: '/images/hud-hd/goods/wine.webp',
  manna: '/images/hud-hd/goods/gems.webp',
  relicShards: '/images/hud-hd/goods/gems.webp',
})

export const KINGDOM_BUILDINGS: Readonly<Record<KingdomBuildingType, KingdomBuildingSpec>> = Object.freeze({
  woodcutter: {
    type: 'woodcutter',
    name: 'Woodcutter\'s Hut',
    category: 'forestry',
    minAge: 1,
    maxCount: 4,
    sprite: '/assets/settlers-original/woodcutter.png',
    description: 'Fells frontier timber into raw logs for your sawmills.',
    baseCost: { planks: 25, stone: 10 },
    baseBuildSeconds: 20,
    produces: { good: 'logs', perHour: 48 },
    synergyWith: ['forester', 'sawmill'],
    synergyLabel: '+15% adjacent to Forester or Sawmill',
    powerPerLevel: 18,
  },
  forester: {
    type: 'forester',
    name: 'Forester\'s Lodge',
    category: 'forestry',
    minAge: 1,
    maxCount: 2,
    sprite: '/assets/settlers-original/woodcutter.png',
    description: 'Replenishes surrounding woodland and boosts adjacent woodcutters.',
    baseCost: { planks: 30, stone: 15 },
    baseBuildSeconds: 30,
    produces: { good: 'logs', perHour: 24 },
    synergyWith: ['woodcutter'],
    synergyLabel: '+15% adjacent to Woodcutter',
    powerPerLevel: 16,
  },
  sawmill: {
    type: 'sawmill',
    name: 'Sawmill',
    category: 'forestry',
    minAge: 1,
    maxCount: 4,
    sprite: '/assets/settlers-original/sawmill.png',
    description: 'Converts felled logs into milled planks for construction.',
    baseCost: { planks: 35, stone: 25 },
    baseBuildSeconds: 30,
    converts: { inputs: { logs: 44 }, output: 'planks', perHour: 44 },
    synergyWith: ['woodcutter', 'forester'],
    synergyLabel: '+15% adjacent to Woodcutter or Forester',
    powerPerLevel: 24,
  },
  stonecutter: {
    type: 'stonecutter',
    name: 'Stonecutter\'s Quarry',
    category: 'forestry',
    minAge: 1,
    maxCount: 4,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Cuts granite and sandstone blocks for towers, harbors, and wonders.',
    baseCost: { planks: 40, stone: 15 },
    baseBuildSeconds: 35,
    produces: { good: 'stone', perHour: 40 },
    synergyWith: ['storage-area'],
    synergyLabel: '+15% adjacent to Storage Area',
    powerPerLevel: 22,
  },
  'grain-farm': {
    type: 'grain-farm',
    name: 'Grain Farm',
    category: 'food',
    minAge: 1,
    maxCount: 3,
    sprite: '/assets/settlers-original/woodcutter.png',
    description: 'Harvests golden grain to feed your mines and marching legions.',
    baseCost: { planks: 45, stone: 25 },
    baseBuildSeconds: 45,
    produces: { good: 'grain', perHour: 42 },
    synergyWith: ['windmill'],
    synergyLabel: '+15% adjacent to Windmill',
    powerPerLevel: 20,
  },
  windmill: {
    type: 'windmill',
    name: 'Windmill',
    category: 'food',
    minAge: 1,
    maxCount: 2,
    sprite: '/assets/settlers-original/sawmill.png',
    description: 'Grinds grain into fine flour for capital bakeries.',
    baseCost: { planks: 50, stone: 35 },
    baseBuildSeconds: 55,
    converts: { inputs: { grain: 40 }, output: 'flour', perHour: 40 },
    synergyWith: ['grain-farm', 'bakery'],
    synergyLabel: '+15% adjacent to Grain Farm or Bakery',
    powerPerLevel: 22,
  },
  bakery: {
    type: 'bakery',
    name: 'Royal Bakery',
    category: 'food',
    minAge: 1,
    maxCount: 3,
    sprite: '/assets/settlers-original/sawmill.png',
    description: 'Bakes rations that boost mining output by +40% and supply expeditions.',
    baseCost: { planks: 55, stone: 45 },
    baseBuildSeconds: 60,
    converts: { inputs: { flour: 38 }, output: 'bread', perHour: 38 },
    synergyWith: ['windmill', 'grain-farm'],
    synergyLabel: '+15% adjacent to Windmill or Grain Farm',
    powerPerLevel: 26,
  },
  'storage-area': {
    type: 'storage-area',
    name: 'Storage Vault',
    category: 'forestry',
    minAge: 1,
    maxCount: 4,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Expands resource caps (+450/lvl) and shields 50–70% of stock from raiders.',
    baseCost: { planks: 45, stone: 40 },
    baseBuildSeconds: 30,
    synergyWith: ['watchtower', 'castle'],
    synergyLabel: '+10% Vault protection adjacent to Watchtower/Castle',
    powerPerLevel: 30,
  },
  residence: {
    type: 'residence',
    name: 'Grand Residence',
    category: 'food',
    minAge: 1,
    maxCount: 4,
    sprite: '/assets/settlers-original/woodcutter.png',
    description: 'Houses settlers, expands garrison capacity, and unlocks a 3rd Builder Slot at Lv. 5.',
    baseCost: { planks: 55, stone: 45 },
    baseBuildSeconds: 60,
    powerPerLevel: 32,
  },
  'coal-mine': {
    type: 'coal-mine',
    name: 'Coal Mine',
    category: 'mining',
    minAge: 1,
    maxCount: 3,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Extracts coal to fuel iron, gold, and weapon furnaces (+40% with bread).',
    baseCost: { planks: 65, stone: 40 },
    baseBuildSeconds: 75,
    produces: { good: 'coal', perHour: 32 },
    synergyWith: ['iron-smelter', 'gold-smelter'],
    synergyLabel: '+15% adjacent to Smelter',
    powerPerLevel: 28,
  },
  'iron-mine': {
    type: 'iron-mine',
    name: 'Iron Mine',
    category: 'mining',
    minAge: 2,
    maxCount: 3,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Mines iron ore for armories and siege workshops (+40% with bread).',
    baseCost: { planks: 80, stone: 60 },
    baseBuildSeconds: 120,
    produces: { good: 'ironOre', perHour: 28 },
    synergyWith: ['iron-smelter'],
    synergyLabel: '+15% adjacent to Iron Smelter',
    powerPerLevel: 34,
  },
  'gold-mine': {
    type: 'gold-mine',
    name: 'Gold Mine',
    category: 'mining',
    minAge: 2,
    maxCount: 2,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Mines raw gold ore to boost imperial Fighting Power (Kampfkraft).',
    baseCost: { planks: 100, stone: 85 },
    baseBuildSeconds: 180,
    produces: { good: 'goldOre', perHour: 16 },
    synergyWith: ['gold-smelter'],
    synergyLabel: '+15% adjacent to Gold Smelter',
    powerPerLevel: 44,
  },
  'iron-smelter': {
    type: 'iron-smelter',
    name: 'Iron Melting Works',
    category: 'mining',
    minAge: 2,
    maxCount: 2,
    sprite: '/assets/settlers-original/sawmill.png',
    description: 'Smelts coal and iron ore into refined iron bars.',
    baseCost: { planks: 90, stone: 75 },
    baseBuildSeconds: 150,
    converts: { inputs: { coal: 24, ironOre: 24 }, output: 'iron', perHour: 24 },
    synergyWith: ['coal-mine', 'iron-mine', 'weaponsmith'],
    synergyLabel: '+15% adjacent to Mine or Weaponsmith',
    powerPerLevel: 38,
  },
  'gold-smelter': {
    type: 'gold-smelter',
    name: 'Gold Smelter',
    category: 'mining',
    minAge: 2,
    maxCount: 2,
    sprite: '/assets/settlers-original/sawmill.png',
    description: 'Refines gold ore and coal into gleaming gold bars.',
    baseCost: { planks: 110, stone: 95 },
    baseBuildSeconds: 210,
    converts: { inputs: { coal: 14, goldOre: 14 }, output: 'gold', perHour: 14 },
    synergyWith: ['coal-mine', 'gold-mine'],
    synergyLabel: '+15% adjacent to Coal or Gold Mine',
    powerPerLevel: 48,
  },
  weaponsmith: {
    type: 'weaponsmith',
    name: 'Weaponsmith',
    category: 'military',
    minAge: 2,
    maxCount: 2,
    sprite: '/assets/settlers-original/sawmill.png',
    description: 'Forges swords, bows, and spears to arm your standing garrison.',
    baseCost: { planks: 95, stone: 85, iron: 15 },
    baseBuildSeconds: 180,
    converts: { inputs: { coal: 18, iron: 18 }, output: 'weapons', perHour: 18 },
    synergyWith: ['iron-smelter', 'barracks'],
    synergyLabel: '+15% adjacent to Iron Smelter or Barracks',
    powerPerLevel: 42,
  },
  barracks: {
    type: 'barracks',
    name: 'Imperial Barracks',
    category: 'military',
    minAge: 1,
    maxCount: 2,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Trains swordsmen, archers, and spearmen for raids and capital defense.',
    baseCost: { planks: 60, stone: 55 },
    baseBuildSeconds: 45,
    synergyWith: ['weaponsmith', 'watchtower'],
    synergyLabel: '+15% garrison morale adjacent to Weaponsmith or Watchtower',
    powerPerLevel: 46,
  },
  'healer-tent': {
    type: 'healer-tent',
    name: 'Healer Sanctuary',
    category: 'military',
    minAge: 2,
    maxCount: 2,
    sprite: '/assets/settlers-original/woodcutter.png',
    description: 'Recovers 60–75% of defeated defenders so raids never wipe out your army.',
    baseCost: { planks: 80, stone: 65 },
    baseBuildSeconds: 120,
    powerPerLevel: 36,
  },
  watchtower: {
    type: 'watchtower',
    name: 'Watchtower',
    category: 'military',
    minAge: 1,
    maxCount: 4,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Boosts defending archers, adds +12% garrison defense/lvl, and detects enemy scouts.',
    baseCost: { planks: 50, stone: 60 },
    baseBuildSeconds: 50,
    synergyWith: ['storage-area', 'castle', 'barracks'],
    synergyLabel: '+10% fortification adjacent to Storage, Castle, or Barracks',
    powerPerLevel: 50,
  },
  castle: {
    type: 'castle',
    name: 'Citadel Keep',
    category: 'military',
    minAge: 3,
    maxCount: 1,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Mighty central fortress anchoring capital defense and guild reinforcements.',
    baseCost: { planks: 220, stone: 260, iron: 45, gold: 15 },
    baseBuildSeconds: 420,
    synergyWith: ['watchtower', 'great-wonder'],
    synergyLabel: '+15% bastion defense adjacent to Watchtower or Wonder',
    powerPerLevel: 95,
  },
  'small-temple': {
    type: 'small-temple',
    name: 'Sacred Shrine & Brewery',
    category: 'faith',
    minAge: 2,
    maxCount: 2,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Crafts faction sacred drink (wine/beer/rice spirit/mead) and channels divine manna.',
    baseCost: { planks: 110, stone: 120, gold: 8 },
    baseBuildSeconds: 180,
    produces: { good: 'sacredDrink', perHour: 18 },
    synergyWith: ['large-temple'],
    synergyLabel: '+15% offerings adjacent to Great Temple',
    powerPerLevel: 44,
  },
  'large-temple': {
    type: 'large-temple',
    name: 'Great Temple of the Gods',
    category: 'faith',
    minAge: 3,
    maxCount: 1,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Converts sacred drink into Divine Manna for Defensive Blessings and Peace Shields.',
    baseCost: { planks: 190, stone: 220, gold: 25 },
    baseBuildSeconds: 360,
    converts: { inputs: { sacredDrink: 16 }, output: 'manna', perHour: 24 },
    synergyWith: ['small-temple', 'great-wonder'],
    synergyLabel: '+15% manna adjacent to Shrine or Great Wonder',
    powerPerLevel: 72,
  },
  harbor: {
    type: 'harbor',
    name: 'Imperial Harbor',
    category: 'faith',
    minAge: 1,
    maxCount: 1,
    sprite: '/assets/settlers-original/sawmill.png',
    description: 'Unlocks timed Naval Expeditions, inter-colony shipping, and extra concurrent marches.',
    baseCost: { planks: 75, stone: 65 },
    baseBuildSeconds: 60,
    synergyWith: ['marketplace', 'storage-area'],
    synergyLabel: '+15% voyage speed adjacent to Marketplace or Storage',
    powerPerLevel: 54,
  },
  marketplace: {
    type: 'marketplace',
    name: 'Grand Marketplace',
    category: 'faith',
    minAge: 2,
    maxCount: 1,
    sprite: '/assets/settlers-original/sawmill.png',
    description: 'Dispatches Donkey Caravans between your colonies and allied guildmates.',
    baseCost: { planks: 120, stone: 95, gold: 10 },
    baseBuildSeconds: 180,
    synergyWith: ['harbor', 'storage-area'],
    synergyLabel: '+15% caravan capacity adjacent to Harbor or Storage',
    powerPerLevel: 48,
  },
  'siege-workshop': {
    type: 'siege-workshop',
    name: 'Siege Workshop',
    category: 'military',
    minAge: 3,
    maxCount: 1,
    sprite: '/assets/settlers-original/sawmill.png',
    description: 'Builds catapults, ballistas, cannons, and war gongs that breach enemy towers.',
    baseCost: { planks: 180, stone: 140, iron: 40 },
    baseBuildSeconds: 300,
    synergyWith: ['weaponsmith', 'barracks'],
    synergyLabel: '+15% siege craft adjacent to Weaponsmith or Barracks',
    powerPerLevel: 68,
  },
  'great-wonder': {
    type: 'great-wonder',
    name: 'Civilization Great Wonder',
    category: 'wonder',
    minAge: 4,
    maxCount: 1,
    sprite: '/assets/settlers-original/castle.png',
    description: 'Multi-stage monument unlocking Overseas Colony Charters (all 4 factions!) and Pantheon Ascension.',
    baseCost: { planks: 420, stone: 480, iron: 120, gold: 60, manna: 80 },
    baseBuildSeconds: 900,
    synergyWith: ['large-temple', 'castle'],
    synergyLabel: '+15% Empire prestige adjacent to Temple or Citadel',
    powerPerLevel: 250,
  },
})

export const IMPERIAL_TECH_TREE: readonly KingdomTechSpec[] = Object.freeze([
  {
    id: 'vault-masonry',
    branch: 'logistics',
    name: 'Reinforced Vault Masonry',
    description: 'Raises unplunderable Vault floor by +3% per level (up to 70%).',
    maxLevel: 6,
    minAge: 1,
    baseCost: { planks: 60, stone: 70 },
    baseSeconds: 60,
    effectPerLevelLabel: '+3% Vault protection',
  },
  {
    id: 'carrier-roads',
    branch: 'logistics',
    name: 'Paved Carrier Roads',
    description: 'Boosts all Capital production chains by +5% per level.',
    maxLevel: 10,
    minAge: 1,
    baseCost: { planks: 80, stone: 80 },
    baseSeconds: 90,
    effectPerLevelLabel: '+5% economy output',
  },
  {
    id: 'eternal-logistics',
    branch: 'logistics',
    name: 'Infinite Logistics Mastery',
    description: 'Repeatable endgame mastery: +1% global production & +2% storage cap forever.',
    maxLevel: 0,
    minAge: 4,
    prereq: { techId: 'carrier-roads', level: 5 },
    baseCost: { planks: 260, stone: 240, gold: 25 },
    baseSeconds: 600,
    effectPerLevelLabel: '+1% infinite output & +2% cap',
  },
  {
    id: 'tempered-steel',
    branch: 'metallurgy',
    name: 'Tempered Legion Steel',
    description: 'Increases offensive & defensive combat strength by +4% per level.',
    maxLevel: 10,
    minAge: 1,
    baseCost: { planks: 70, iron: 25, coal: 30 },
    baseSeconds: 120,
    effectPerLevelLabel: '+4% legion strength',
  },
  {
    id: 'field-healers',
    branch: 'metallurgy',
    name: 'Battlefield Chirurgery',
    description: 'Increases defender wounded-recovery rate by +2.5% per level (up to 75%).',
    maxLevel: 6,
    minAge: 2,
    prereq: { techId: 'tempered-steel', level: 2 },
    baseCost: { planks: 90, bread: 60, gold: 12 },
    baseSeconds: 180,
    effectPerLevelLabel: '+2.5% wounded saved',
  },
  {
    id: 'eternal-warfare',
    branch: 'metallurgy',
    name: 'Infinite Siege Mastery',
    description: 'Repeatable endgame mastery: +1% siege breach & march capacity forever.',
    maxLevel: 0,
    minAge: 4,
    prereq: { techId: 'tempered-steel', level: 5 },
    baseCost: { iron: 120, gold: 30, weapons: 40 },
    baseSeconds: 600,
    effectPerLevelLabel: '+1% infinite siege power',
  },
  {
    id: 'cartography-sails',
    branch: 'seafaring',
    name: 'Celestial Cartography',
    description: 'Accelerates all Scouts, Raids, Caravans, and Naval Voyages by +6% per level.',
    maxLevel: 8,
    minAge: 1,
    baseCost: { planks: 90, stone: 40 },
    baseSeconds: 90,
    effectPerLevelLabel: '+6% march & fleet speed',
  },
  {
    id: 'colony-charters',
    branch: 'seafaring',
    name: 'Imperial Colony Charters',
    description: 'Increases concurrent World March slots (+1 at Lv. 1, 3, 5) and enables Overseas Colonies.',
    maxLevel: 5,
    minAge: 2,
    prereq: { techId: 'cartography-sails', level: 2 },
    baseCost: { planks: 160, stone: 120, gold: 20 },
    baseSeconds: 300,
    effectPerLevelLabel: '+1 march slot / colony rank',
  },
  {
    id: 'divine-liturgy',
    branch: 'theology',
    name: 'Divine Liturgy',
    description: 'Boosts Temple Manna generation by +8% and extends Temple Blessings.',
    maxLevel: 8,
    minAge: 2,
    baseCost: { stone: 100, sacredDrink: 30, gold: 10 },
    baseSeconds: 150,
    effectPerLevelLabel: '+8% manna & blessing duration',
  },
  {
    id: 'aegis-wards',
    branch: 'theology',
    name: 'Pantheon Aegis Wards',
    description: 'Reduces Peace Shield manna cost by 6% per level and strengthens Wonder defenses.',
    maxLevel: 6,
    minAge: 3,
    prereq: { techId: 'divine-liturgy', level: 2 },
    baseCost: { stone: 160, manna: 50, gold: 20 },
    baseSeconds: 300,
    effectPerLevelLabel: '-6% Peace Shield manna cost',
  },
])

export const EXPEDITION_ROUTES: readonly ExpeditionRouteSpec[] = Object.freeze([
  {
    id: 'coastal-trade',
    name: 'Coastal Timber & Stone Run',
    kind: 'trade',
    durationSeconds: 15 * 60,
    minHarborLevel: 1,
    minShips: 1,
    rationCost: { bread: 14 },
    description: 'Quick 15-minute merchant sail trading bread rations for timber & quarry stone.',
    baseRewards: { planks: 70, stone: 55 },
    renownReward: 12,
    hasteMinutesReward: 3,
  },
  {
    id: 'iron-convoy',
    name: 'Highland Iron Convoy',
    kind: 'naval',
    durationSeconds: 60 * 60,
    minHarborLevel: 1,
    minShips: 1,
    rationCost: { bread: 28 },
    description: '1-hour voyage trading finished timber for mountain coal, iron ore, and Relic Shards.',
    baseRewards: { coal: 75, ironOre: 70, iron: 32, stone: 95, relicShards: 1 },
    renownReward: 48,
    hasteMinutesReward: 10,
  },
  {
    id: 'golden-archipelago',
    name: 'Golden Archipelago Expedition',
    kind: 'naval',
    durationSeconds: 4 * 60 * 60,
    minHarborLevel: 2,
    minShips: 2,
    rationCost: { bread: 65, planks: 45 },
    description: '4-hour deep-water expedition seeking gold veins, manna crystals, and Relic Shards.',
    baseRewards: { goldOre: 80, gold: 28, manna: 22, relicShards: 5, sacredDrink: 40 },
    renownReward: 165,
    hasteMinutesReward: 25,
  },
  {
    id: 'deep-sea-odyssey',
    name: 'Overnight Odyssey Beyond the Rim',
    kind: 'naval',
    durationSeconds: 8 * 60 * 60,
    minHarborLevel: 3,
    minShips: 3,
    rationCost: { bread: 110, planks: 80, iron: 25 },
    description: '8-hour overnight voyage into the uncharted rim for mythic relics & manna.',
    baseRewards: { gold: 45, relicShards: 10, manna: 90, iron: 75 },
    renownReward: 140,
    hasteMinutesReward: 35,
  },
])

export const REGION_SIZE = 16 // Each WorldRegion is a 16x16 tile patch

/** Maps spiral index 0, 1, 2, ... -> unique outward spiral region coordinates (rx, ry) & ring. */
export function spiralRegionCoords(index: number): { rx: number, ry: number, ring: number } {
  const n = Math.max(0, Math.floor(index))
  if (n === 0) return { rx: 0, ry: 0, ring: 0 }
  const k = Math.ceil((Math.sqrt(n + 1) - 1) / 2)
  let t = 2 * k + 1
  let m = t * t
  t -= 1
  if (n >= m - t) return { rx: k - (m - n), ry: -k, ring: k }
  m -= t
  if (n >= m - t) return { rx: -k, ry: -k + (m - n), ring: k }
  m -= t
  if (n >= m - t) return { rx: -k + (m - n), ry: k, ring: k }
  return { rx: k, ry: k - (m - n - t), ring: k }
}

/** Euclidean distance in world tiles. */
export function worldDistance(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay)
}

/** Computes realistic, playable march travel time in seconds (min 45s for scouts, 3m–45m for raids). */
export function marchTravelSeconds(
  distanceTiles: number,
  kind: 'scout' | 'raid' | 'revenge_raid' | 'reinforce' | 'rally_attack' | 'trade_caravan' | 'naval_expedition' | 'colonize' | 'landmark_capture' | 'return',
  speedTechLevel = 0,
): number {
  const dist = Math.max(1, distanceTiles)
  const basePerTile = kind === 'scout'
    ? 8
    : kind === 'trade_caravan' || kind === 'reinforce'
      ? 14
      : kind === 'return'
        ? 15
        : 20
  const speedMult = 1 + Math.max(0, speedTechLevel) * 0.06
  const raw = Math.round((40 + dist * basePerTile) / speedMult)
  const minSec = kind === 'scout' ? 35 : 90
  const maxSec = kind === 'scout' ? 12 * 60 : 45 * 60
  return Math.max(minSec, Math.min(maxSec, raw))
}

/** Computes building cost & duration for constructing (targetLevel = 1) or upgrading (targetLevel >= 2). */
export function buildingUpgradePlan(type: KingdomBuildingType, targetLevel: number, civilization: Race = 'roman'): {
  cost: Partial<KingdomStock>
  durationSeconds: number
} {
  const spec = KINGDOM_BUILDINGS[type]
  const traits = CIVILIZATION_TRAITS[civilization] ?? CIVILIZATION_TRAITS.roman
  const lvl = Math.max(1, Math.floor(targetLevel))
  // Softened geometric curve past Lv 10 so Masterwork Lv 21+ & Great Wonder stages remain achievable
  const costScale = lvl <= 10
    ? 1.42 ** (lvl - 1)
    : (1.42 ** 9) * (1.22 ** (lvl - 10))
  const cost: Partial<KingdomStock> = {}
  for (const [k, v] of Object.entries(spec.baseCost)) {
    if (!v || v <= 0) continue
    let mult = 1
    if (k === 'planks') mult = traits.plankCostMult
    else if (k === 'stone') mult = traits.stoneCostMult
    cost[k as KingdomGood] = Math.max(1, Math.round(v * costScale * mult))
  }
  // Relic Shards fuel Great Wonder stages & Masterwork Lv 11+ upgrades
  if (type === 'great-wonder') {
    cost.relicShards = Math.max(2, lvl * 3)
  }
  else if (lvl >= 11) {
    cost.relicShards = Math.max(1, lvl - 10)
  }
  // Smooth App-Store build curve: 20-60s Lv1 -> 1-3m Lv2 -> 10-45m Lv3-5 -> 1-6h Lv6-10 -> 8-24h Lv11+
  let durationSeconds: number
  if (lvl === 1) durationSeconds = spec.baseBuildSeconds
  else if (lvl === 2) durationSeconds = Math.round(spec.baseBuildSeconds * 2.5)
  else if (lvl <= 5) durationSeconds = Math.round(spec.baseBuildSeconds * (3.5 ** (lvl - 1.4)))
  else if (lvl <= 10) durationSeconds = Math.min(6 * 3600, Math.round(spec.baseBuildSeconds * 6 * (1.75 ** (lvl - 4))))
  else durationSeconds = Math.min(24 * 3600, Math.round(8 * 3600 + (lvl - 11) * 2 * 3600))
  return { cost, durationSeconds }
}

/** Computes scaled Academy research cost & duration (capped at 24h for infinite endgame masteries). */
export function researchUpgradePlan(
  techId: string,
  targetLevel: number,
  civilization: Race = 'roman',
  wonderLevel = 0,
): { cost: Partial<KingdomStock>, durationSeconds: number } {
  const spec = IMPERIAL_TECH_TREE.find(t => t.id === techId)
  if (!spec) return { cost: {}, durationSeconds: 60 }
  const lvl = Math.max(1, Math.floor(targetLevel))
  const traits = CIVILIZATION_TRAITS[civilization] ?? CIVILIZATION_TRAITS.roman
  const speedMult = traits.academySpeedMult * (civilization === 'asian' && wonderLevel > 0 ? 1.2 : 1)
  const costScale = spec.maxLevel === 0
    ? 1 + 0.35 * ((lvl - 1) ** 1.4)
    : 1.42 ** (lvl - 1)
  const cost: Partial<KingdomStock> = {}
  for (const [k, v] of Object.entries(spec.baseCost)) {
    if (v && v > 0) cost[k as KingdomGood] = Math.round(v * costScale)
  }
  const rawSec = spec.maxLevel === 0
    ? Math.min(24 * 3600, Math.round(spec.baseSeconds * (1 + 0.45 * ((lvl - 1) ** 1.35))))
    : Math.min(24 * 3600, Math.round(spec.baseSeconds * (1.48 ** (lvl - 1))))
  return { cost, durationSeconds: Math.max(30, Math.round(rawSec / speedMult)) }
}

/** Concurrent World March slot cap (`colony-charters` grants +1 at Lv 1, 3, 5). */
export function computeMarchSlotLimit(techLevels: Readonly<Record<string, number>> = {}, harborLevel = 0): number {
  const charter = Math.max(0, techLevels['colony-charters'] ?? 0)
  const charterSlots = (charter >= 1 ? 1 : 0) + (charter >= 3 ? 1 : 0) + (charter >= 5 ? 1 : 0)
  const harborBonus = harborLevel >= 5 ? 1 : 0
  return 2 + charterSlots + harborBonus
}

/** Garrison capacity derived from active Residences & Castle level. */
export function computeGarrisonCap(buildings: readonly KingdomBuildingInstance[]): number {
  let cap = 35
  for (const b of buildings) {
    if (b.status !== 'active') continue
    if (b.buildingType === 'residence') cap += b.level * 20
    else if (b.buildingType === 'castle') cap += b.level * 15
    else if (b.buildingType === 'barracks') cap += b.level * 10
  }
  return cap
}

/** Returns required active building type for training each unit class (null if always available). */
export function requiredBuildingForUnit(unit: keyof GarrisonComposition): KingdomBuildingType | null {
  if (unit === 'swordsmen' || unit === 'archers' || unit === 'spearmen') return 'barracks'
  if (unit === 'siege') return 'siege-workshop'
  if (unit === 'ships') return 'harbor'
  if (unit === 'priests') return 'small-temple'
  if (unit === 'donkeys') return 'marketplace'
  return null
}

/** Per-good storage cap (high-value refined goods scale cleanly relative to base silo cap). */
export function storageCapForGood(baseStorageCap: number, good: KingdomGood): number {
  if (good === 'relicShards') return 999_999
  if (good === 'gold' || good === 'manna') return Math.max(150, Math.round(baseStorageCap * 0.25))
  if (good === 'weapons' || good === 'iron') return Math.max(300, Math.round(baseStorageCap * 0.5))
  return baseStorageCap
}

/** Computes adjacency synergy multiplier for a building on the Capital grid (+15% per matching neighbor, capped at +45%). */
export function buildingAdjacencyMultiplier(
  target: KingdomBuildingInstance,
  allBuildings: readonly KingdomBuildingInstance[],
): { multiplier: number, matchedNeighborIds: number[] } {
  const spec = KINGDOM_BUILDINGS[target.buildingType]
  if (!spec?.synergyWith?.length) return { multiplier: 1, matchedNeighborIds: [] }
  const wanted = new Set<KingdomBuildingType>(spec.synergyWith)
  const matchedNeighborIds: number[] = []
  for (const other of allBuildings) {
    if (other.id === target.id || other.status !== 'active') continue
    if (!wanted.has(other.buildingType)) continue
    const dx = Math.abs(other.gridX - target.gridX)
    const dy = Math.abs(other.gridY - target.gridY)
    if (dx <= 1 && dy <= 1) matchedNeighborIds.push(other.id)
  }
  const bonus = Math.min(0.45, matchedNeighborIds.length * 0.15)
  return { multiplier: 1 + bonus, matchedNeighborIds }
}

/** Storage capacity per good & Vault protected floor (strictly unplunderable by raiders). */
export function computeStorageProfile(
  buildings: readonly KingdomBuildingInstance[],
  techLevels: Readonly<Record<string, number>> = {},
  civilization: Race = 'roman',
  age = 1,
): { storageCap: number, vaultProtectedRatio: number, vaultFloorPerGood: number } {
  let vaultLevels = 0
  let vaultCount = 0
  let totalAdjNeighbors = 0
  let wonderLevel = 0
  for (const b of buildings) {
    if (b.status !== 'active') continue
    if (b.buildingType === 'storage-area') {
      vaultLevels += b.level
      vaultCount++
      const adj = buildingAdjacencyMultiplier(b, buildings)
      totalAdjNeighbors += adj.matchedNeighborIds.length
    }
    else if (b.buildingType === 'great-wonder') {
      wonderLevel = Math.max(wonderLevel, b.level)
    }
  }
  const mastery = Math.max(0, techLevels['eternal-logistics'] ?? 0)
  const avgVaultLvl = vaultCount > 0 ? vaultLevels / vaultCount : 0
  // Geometric growth past Lv 5 + Age scaling prevents the Lv 19/20 hard wall
  const geomMult = avgVaultLvl > 5 ? 1.18 ** (avgVaultLvl - 5) : 1
  const ageMult = 1 + Math.max(0, age - 1) * 0.35
  const adjCapMult = 1 + Math.min(0.6, totalAdjNeighbors * 0.1)
  const capMult = (1 + mastery * 0.02) * geomMult * ageMult * adjCapMult
  const storageCap = Math.round((500 + vaultLevels * 450) * capMult)
  const vaultTech = Math.max(0, techLevels['vault-masonry'] ?? 0)
  const egyptWonderBonus = (civilization === 'egyptian' && wonderLevel > 0) ? 0.15 + Math.min(0.08, (wonderLevel - 1) * 0.02) : 0
  const vaultProtectedRatio = Math.min(0.85, 0.50 + vaultTech * 0.03 + Math.min(0.1, totalAdjNeighbors * 0.025) + egyptWonderBonus)
  const vaultFloorPerGood = Math.round(storageCap * vaultProtectedRatio)
  return { storageCap, vaultProtectedRatio, vaultFloorPerGood }
}

/** Cost to promote Capital garrison to the next Settlers III Veteran Rank (1 -> 2 -> 3). */
export function veteranPromotionCost(currentRank: number): { weapons: number, manna: number, gold: number, nextRank: number } {
  const rank = Math.max(1, Math.min(3, Math.floor(currentRank)))
  if (rank >= 3) return { weapons: 0, manna: 0, gold: 0, nextRank: 3 }
  return rank === 1
    ? { weapons: 30, manna: 45, gold: 10, nextRank: 2 }
    : { weapons: 65, manna: 95, gold: 25, nextRank: 3 }
}

export interface OfflineSimResult {
  nextStock: KingdomStock
  exactStock: KingdomStock
  producedDelta: Partial<KingdomStock>
  ratesPerHour: KingdomStock
  starvedGoods: KingdomGood[]
  storageCap: number
  vaultProtectedRatio: number
  vaultFloorPerGood: number
  storageFullGoods: KingdomGood[]
  elapsedSeconds: number
}

function productionLevelScale(level: number): number {
  const lvl = Math.max(1, level)
  if (lvl <= 10) return 1 + (lvl - 1) * 0.45
  return (1 + 9 * 0.45) * (1.16 ** (lvl - 10))
}

/**
 * Authoritative deterministic offline production engine.
 * Simulates in hourly micro-slices so:
 * - Fractional accrual survives active clicks (via `exactStock`).
 * - Food chains (`grain-farm -> windmill -> bakery`) feed mines before mines draw bread rations.
 * - Processors consume newly gathered raw materials before final `storageCap` clamping.
 * - `ratesPerHour` reflects true effective flow and flags starved goods.
 */
export interface RegionBiomeBonus {
  biome: string
  label: string
  summary: string
  /** Targeted goods boosted by this region's geography (+12% to +15%). */
  boostedGoods: readonly KingdomGood[]
  multiplier: number
}

export const REGION_BIOME_BONUSES: Readonly<Record<string, RegionBiomeBonus>> = Object.freeze({
  'emerald-valley': {
    biome: 'emerald-valley',
    label: 'Emerald Valley',
    summary: '+12% Logs, Planks & Grain output',
    boostedGoods: ['logs', 'planks', 'grain'],
    multiplier: 1.12,
  },
  'nile-delta': {
    biome: 'nile-delta',
    label: 'Nile Delta',
    summary: '+15% Grain, Bread & Gold Smelting',
    boostedGoods: ['grain', 'bread', 'gold'],
    multiplier: 1.15,
  },
  'jade-highlands': {
    biome: 'jade-highlands',
    label: 'Jade Highlands',
    summary: '+15% Coal, Iron Ore & Weapons',
    boostedGoods: ['coal', 'ironOre', 'weapons'],
    multiplier: 1.15,
  },
  'volcanic-frontier': {
    biome: 'volcanic-frontier',
    label: 'Volcanic Frontier',
    summary: '+15% Iron, Gold Ore & Stone',
    boostedGoods: ['iron', 'goldOre', 'stone'],
    multiplier: 1.15,
  },
  'obsidian-crags': {
    biome: 'obsidian-crags',
    label: 'Obsidian Crags',
    summary: '+15% Stone, Coal & Gold Bars',
    boostedGoods: ['stone', 'coal', 'gold'],
    multiplier: 1.15,
  },
  'sunlit-archipelago': {
    biome: 'sunlit-archipelago',
    label: 'Sunlit Archipelago',
    summary: '+15% Sacred Drink, Manna & Planks',
    boostedGoods: ['sacredDrink', 'manna', 'planks'],
    multiplier: 1.15,
  },
})

export function ringTierBonusFor(ring: number): { ring: number, label: string, oasisMultiplier: number, relicChanceBonusPct: number } {
  const r = Math.max(0, Math.floor(ring || 0))
  if (r === 0) return { ring: 0, label: 'Heartland Ring 0', oasisMultiplier: 1.0, relicChanceBonusPct: 0 }
  if (r === 1) return { ring: 1, label: 'Inner Frontier Ring 1 (+15% Oasis)', oasisMultiplier: 1.15, relicChanceBonusPct: 10 }
  if (r === 2) return { ring: 2, label: 'Outer March Ring 2 (+35% Oasis)', oasisMultiplier: 1.35, relicChanceBonusPct: 25 }
  return { ring: r, label: `Deep Wilds Ring ${r} (+60% Oasis)`, oasisMultiplier: 1.6, relicChanceBonusPct: 40 }
}

export function allianceTerritoryBonus(monumentsHeld: number): number {
  const count = Math.max(0, Math.floor(monumentsHeld || 0))
  return 1 + Math.min(0.15, count * 0.05)
}

export function simulateOfflineProduction(params: {
  stock: Partial<KingdomStock>
  buildings: readonly KingdomBuildingInstance[]
  oasisYields?: ReadonlyArray<{ good: KingdomGood, perHour: number }>
  techLevels?: Readonly<Record<string, number>>
  festivalActive?: boolean
  monumentBonus?: boolean
  allianceMonumentsHeld?: number
  regionBiome?: string
  regionRing?: number
  pantheonColonyFactions?: number
  pantheonCharterCivs?: readonly Race[]
  ascensionLevel?: number
  civilization?: Race
  age?: number
  elapsedSeconds: number
}): OfflineSimResult {
  const elapsedSeconds = Math.max(0, Math.min(7 * 86_400, Math.floor(params.elapsedSeconds)))
  const tech = params.techLevels ?? {}
  const civ: Race = params.civilization ?? 'roman'
  const traits = CIVILIZATION_TRAITS[civ] ?? CIVILIZATION_TRAITS.roman
  const ascension = Math.max(0, Math.floor(params.ascensionLevel ?? 0))
  const rawStorage = computeStorageProfile(
    params.buildings,
    tech,
    civ,
    params.age ?? 1,
  )
  const storageCap = Math.round(rawStorage.storageCap * (1 + ascension * 0.10))
  const vaultProtectedRatio = rawStorage.vaultProtectedRatio
  const vaultFloorPerGood = Math.round(rawStorage.vaultFloorPerGood * (1 + ascension * 0.10))
  const wonderLevel = params.buildings.find(b => b.status === 'active' && b.buildingType === 'great-wonder')?.level ?? 0
  const wonderStageBonus = wonderLevel > 1 ? Math.min(0.20, (wonderLevel - 1) * 0.02) : 0
  const charterSet = new Set<Race>(params.pantheonCharterCivs ?? [civ])
  const distinctCivs = Math.max(params.pantheonColonyFactions ?? 1, charterSet.size)
  const pantheonMult = 1 + Math.max(0, Math.min(3, distinctCivs - 1)) * 0.04
  const ascensionMult = 1 + ascension * 0.05
  const allianceAura = allianceTerritoryBonus(params.allianceMonumentsHeld ?? 0)
  const biomeSpec = params.regionBiome ? REGION_BIOME_BONUSES[params.regionBiome] : undefined
  const biomeBoosted = new Set<KingdomGood>(biomeSpec?.boostedGoods ?? [])
  const biomeGoodMult = (good: KingdomGood): number => (biomeSpec && biomeBoosted.has(good) ? biomeSpec.multiplier : 1)
  const ringBonus = ringTierBonusFor(params.regionRing ?? 0)
  const globalMult = (1 + (tech['carrier-roads'] ?? 0) * 0.05 + (tech['eternal-logistics'] ?? 0) * 0.01 + wonderStageBonus)
    * (params.festivalActive ? 1.15 : 1)
    * (params.monumentBonus ? 1.1 : 1)
    * allianceAura
    * pantheonMult
    * ascensionMult

  const cur: KingdomStock = { ...EMPTY_STOCK() }
  for (const k of Object.keys(cur) as KingdomGood[]) {
    const val = Number(params.stock[k] ?? 0)
    cur[k] = Number.isFinite(val) && val > 0 ? val : 0
  }
  const initial: KingdomStock = { ...cur }
  const rates: KingdomStock = { ...EMPTY_STOCK() }
  const starvedSet = new Set<KingdomGood>()

  const activeBuildings = params.buildings.filter(b => b.status === 'active')
  const adjCache = new Map<number, number>()
  for (const b of activeBuildings) {
    adjCache.set(b.id, buildingAdjacencyMultiplier(b, activeBuildings).multiplier)
  }

  const buildingCivMult = (type: KingdomBuildingType): number => {
    const romanAura = charterSet.size > 1 && charterSet.has('roman') ? 1.06 : 1
    const egyptAura = charterSet.size > 1 && charterSet.has('egyptian') ? 1.06 : 1
    const asianAura = charterSet.size > 1 && charterSet.has('asian') ? 1.06 : 1
    const amazonAura = charterSet.size > 1 && charterSet.has('amazon') ? 1.06 : 1
    if (type === 'sawmill') return romanAura
    if (type === 'stonecutter') return traits.quarryYieldMult * romanAura
    if (type === 'coal-mine') return traits.coalYieldMult * asianAura
    if (type === 'iron-smelter' || type === 'weaponsmith') return asianAura
    if (type === 'gold-smelter') {
      return traits.goldSmelterYieldMult * egyptAura * (civ === 'egyptian' && wonderLevel > 0 ? 1.15 : civ === 'amazon' && wonderLevel > 0 ? 1.1 : 1)
    }
    if (type === 'large-temple') return traits.mannaYieldMult * amazonAura * (civ === 'amazon' && wonderLevel > 0 ? 1.25 : 1)
    return 1
  }

  const totalHours = elapsedSeconds / 3600
  const slices = totalHours <= 0 ? 1 : Math.max(1, Math.min(168, Math.ceil(totalHours)))
  const sliceHours = totalHours / slices

  const foodGatherers = activeBuildings.filter(b => b.buildingType === 'grain-farm')
  const foodProcessors: KingdomBuildingType[] = ['windmill', 'bakery']
  const mineGatherers = activeBuildings.filter(b => b.buildingType.endsWith('-mine'))
  const otherGatherers = activeBuildings.filter(b => {
    const spec = KINGDOM_BUILDINGS[b.buildingType]
    return Boolean(spec?.produces) && b.buildingType !== 'grain-farm' && !b.buildingType.endsWith('-mine')
  })
  const mainProcessors: KingdomBuildingType[] = ['sawmill', 'iron-smelter', 'gold-smelter', 'weaponsmith', 'large-temple']

  const runProcessorGroup = (types: KingdomBuildingType[], dtHours: number, recordRates: boolean): void => {
    for (const type of types) {
      for (const b of activeBuildings) {
        if (b.buildingType !== type) continue
        const spec = KINGDOM_BUILDINGS[type]
        if (!spec?.converts) continue
        const adjMult = adjCache.get(b.id) ?? 1
        const lvlScale = productionLevelScale(b.level)
        const faithMult = type === 'large-temple' ? 1 + (tech['divine-liturgy'] ?? 0) * 0.08 : 1
        const outGood = spec.converts.output
        const maxOutRate = spec.converts.perHour * lvlScale * adjMult * globalMult * faithMult * buildingCivMult(type) * biomeGoodMult(outGood)
        const goodCap = storageCapForGood(storageCap, outGood)
        const desiredOut = maxOutRate * dtHours
        const headroom = Math.max(0, goodCap - cur[outGood])

        let ratio = 1
        if (dtHours > 0) {
          ratio = desiredOut > 0 ? Math.min(1, headroom / desiredOut) : 0
          for (const [inGood, inPerHr] of Object.entries(spec.converts.inputs)) {
            const needed = (inPerHr ?? 0) * lvlScale * adjMult * globalMult * faithMult * dtHours
            if (needed > 0) ratio = Math.min(ratio, cur[inGood as KingdomGood] / needed)
          }
          ratio = Math.max(0, ratio)
          if (ratio > 0) {
            for (const [inGood, inPerHr] of Object.entries(spec.converts.inputs)) {
              const consumed = (inPerHr ?? 0) * lvlScale * adjMult * globalMult * faithMult * dtHours * ratio
              cur[inGood as KingdomGood] = Math.max(0, cur[inGood as KingdomGood] - consumed)
            }
            cur[outGood] = Math.min(goodCap, cur[outGood] + desiredOut * ratio)
          }
        }
        else {
          // 0-second snapshot: check if inputs exist or are actively being produced
          let hasInputs = true
          for (const [inGood] of Object.entries(spec.converts.inputs)) {
            const g = inGood as KingdomGood
            if (cur[g] <= 0 && rates[g] <= 0) hasInputs = false
          }
          ratio = hasInputs ? 1 : 0
        }

        if (recordRates) {
          rates[outGood] += maxOutRate * ratio
          if (ratio < 0.5 && headroom > 1) starvedSet.add(outGood)
        }
      }
    }
  }

  for (let s = 0; s < slices; s++) {
    const isLast = s === slices - 1

    // 1. Oases (scaled by Spiral Ring Tier) & Food Gatherers -> Windmill -> Bakery (so fresh bread feeds mines!)
    for (const oasis of params.oasisYields ?? []) {
      if (oasis.good in cur && oasis.perHour > 0) {
        const rate = oasis.perHour * globalMult * ringBonus.oasisMultiplier
        if (isLast) rates[oasis.good] += rate
        cur[oasis.good] += rate * sliceHours
      }
    }
    for (const b of foodGatherers) {
      const spec = KINGDOM_BUILDINGS[b.buildingType]
      if (!spec?.produces) continue
      const rate = spec.produces.perHour * productionLevelScale(b.level) * (adjCache.get(b.id) ?? 1) * globalMult * biomeGoodMult(spec.produces.good)
      if (isLast) rates[spec.produces.good] += rate
      cur[spec.produces.good] += rate * sliceHours
    }
    runProcessorGroup(foodProcessors, sliceHours, isLast)

    // 2. Mines (consuming bread for +40% boost) & Other Gatherers (unclamped intra-slice so processors can draw raw flow)
    for (const b of mineGatherers) {
      const spec = KINGDOM_BUILDINGS[b.buildingType]
      if (!spec?.produces) continue
      const lvlScale = productionLevelScale(b.level)
      let rate = spec.produces.perHour * lvlScale * (adjCache.get(b.id) ?? 1) * globalMult * buildingCivMult(b.buildingType) * biomeGoodMult(spec.produces.good)
      if (sliceHours > 0) {
        const breadNeeded = 8 * lvlScale * sliceHours
        if (cur.bread >= breadNeeded && breadNeeded > 0) {
          cur.bread -= breadNeeded
          rate *= 1.4
        }
        else if (cur.bread > 0 && breadNeeded > 0) {
          const frac = cur.bread / breadNeeded
          cur.bread = 0
          rate *= 1 + 0.4 * frac
        }
      }
      else if (cur.bread > 0 || rates.bread > 0) {
        rate *= 1.4
      }
      if (isLast) rates[spec.produces.good] += rate
      cur[spec.produces.good] += rate * sliceHours
    }
    for (const b of otherGatherers) {
      const spec = KINGDOM_BUILDINGS[b.buildingType]
      if (!spec?.produces) continue
      const rate = spec.produces.perHour * productionLevelScale(b.level) * (adjCache.get(b.id) ?? 1) * globalMult * buildingCivMult(b.buildingType) * biomeGoodMult(spec.produces.good)
      if (isLast) rates[spec.produces.good] += rate
      cur[spec.produces.good] += rate * sliceHours
      // Age II Small Temple passive manna trickle so defenders can invoke blessings & shields before Age III Large Temple
      if (b.buildingType === 'small-temple') {
        const mannaTrickle = 4 * productionLevelScale(b.level) * (adjCache.get(b.id) ?? 1) * globalMult * traits.mannaYieldMult
        if (isLast) rates.manna += mannaTrickle
        cur.manna += mannaTrickle * sliceHours
      }
    }

    // 3. Industrial & Faith Processors
    runProcessorGroup(mainProcessors, sliceHours, isLast)

    // 4. Clamp each good to its storage cap AFTER processors have consumed raw flow
    for (const k of Object.keys(cur) as KingdomGood[]) {
      const cap = storageCapForGood(storageCap, k)
      cur[k] = Math.min(cap, Math.max(0, cur[k]))
    }
  }

  const nextStock: KingdomStock = { ...EMPTY_STOCK() }
  const exactStock: KingdomStock = { ...EMPTY_STOCK() }
  const producedDelta: Partial<KingdomStock> = {}
  const storageFullGoods: KingdomGood[] = []
  for (const k of Object.keys(cur) as KingdomGood[]) {
    exactStock[k] = Math.round(cur[k] * 10_000) / 10_000
    nextStock[k] = Math.floor(cur[k])
    const delta = Math.floor(cur[k]) - Math.floor(initial[k])
    if (delta > 0) producedDelta[k] = delta
    const cap = storageCapForGood(storageCap, k)
    if (k !== 'relicShards' && rates[k] > 0 && nextStock[k] >= Math.floor(cap * 0.95)) {
      storageFullGoods.push(k)
    }
  }

  return {
    nextStock,
    exactStock,
    producedDelta,
    ratesPerHour: rates,
    starvedGoods: [...starvedSet],
    storageCap,
    vaultProtectedRatio,
    vaultFloorPerGood,
    storageFullGoods,
    elapsedSeconds,
  }
}

export function gridSizeForAge(age: number): number {
  if (age >= 5) return 24
  if (age === 4) return 20
  if (age === 3) return 16
  if (age === 2) return 12
  return 8
}

export function computeKingdomPower(
  buildings: readonly KingdomBuildingInstance[],
  garrison: GarrisonComposition,
  techLevels: Readonly<Record<string, number>> = {},
  age = 1,
): number {
  let score = age * 120
  for (const b of buildings) {
    if (b.status !== 'active') continue
    score += (KINGDOM_BUILDINGS[b.buildingType]?.powerPerLevel ?? 15) * b.level
  }
  score += garrison.swordsmen * 6 + garrison.archers * 7 + garrison.spearmen * 6 + garrison.priests * 18 + garrison.siege * 45 + garrison.ships * 25
  for (const lvl of Object.values(techLevels)) score += Math.max(0, lvl) * 35
  return Math.round(score)
}
