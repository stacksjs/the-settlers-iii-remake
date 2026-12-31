import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import { utcDateKey } from './daily-challenge'

export type ContractSlot = 0 | 1 | 2
export type ContractCategory = 'economy' | 'military_faith' | 'frontier_community'

export interface DailyContract {
  id: string
  slot: ContractSlot
  category: ContractCategory
  title: string
  description: string
  icon: string
  target: number
  rewardRenown: number
  rewardHasteMinutes: number
  ctaLabel: string
  ctaUrl: string
}

export interface ContractTelemetryInput {
  goldBars?: number
  population?: number
  planksStock?: number
  stoneStock?: number
  hasBreadChain?: boolean
  soldiers?: number
  maxSoldierRank?: number
  manna?: number
  hasTemple?: boolean
  outcome?: 'playing' | 'won' | 'lost'
  isDailyTrial?: boolean
  isCampaign?: boolean
  isMultiplayer?: boolean
  isSpotlight?: boolean
  kingdomPlanksHarvested?: number
  kingdomStoneHarvested?: number
  kingdomExpeditionsCompleted?: number
  kingdomRaidsCompleted?: number
  guildDonations?: number
  civilization?: Race
}

export interface WeeklyDecreeStep {
  id: string
  label: string
  target: number
}

export interface WeeklyDecree {
  weekKey: string
  id: string
  title: string
  tagline: string
  rewardRenown: number
  steps: readonly WeeklyDecreeStep[]
}

export interface CommunityGoalSpec {
  weekKey: string
  id: string
  title: string
  metricLabel: string
  metric: 'daily_wins' | 'gold_bars' | 'raids_won' | 'contracts_claimed'
  targetValue: number
  festivalBonusPercent: number
}

const ECONOMY_POOL: readonly Omit<DailyContract, 'slot' | 'category'>[] = Object.freeze([
  {
    id: 'econ-gold-6',
    title: 'Golden Ingots',
    description: 'Smelt or hold 6 Gold Bars in a single settlement.',
    icon: '🪙',
    target: 6,
    rewardRenown: 60,
    rewardHasteMinutes: 10,
    ctaLabel: 'Open Play',
    ctaUrl: '/play',
  },
  {
    id: 'econ-pop-75',
    title: 'Thriving Census',
    description: 'Grow any settlement to 75 or more settlers.',
    icon: '🏘',
    target: 75,
    rewardRenown: 60,
    rewardHasteMinutes: 10,
    ctaLabel: 'Grow Town',
    ctaUrl: '/play',
  },
  {
    id: 'econ-bread-chain',
    title: 'Royal Bakery Chain',
    description: 'Operate an active Grain Farm, Windmill, and Bakery together.',
    icon: '🍞',
    target: 1,
    rewardRenown: 65,
    rewardHasteMinutes: 15,
    ctaLabel: 'Build Chain',
    ctaUrl: '/play',
  },
  {
    id: 'econ-timber-25',
    title: 'Master Timberwright',
    description: 'Stockpile 25 Planks in a match or harvest 250 Planks in your Eternal Capital.',
    icon: '🪵',
    target: 25,
    rewardRenown: 55,
    rewardHasteMinutes: 10,
    ctaLabel: 'Visit Capital',
    ctaUrl: '/kingdom',
  },
  {
    id: 'econ-stone-30',
    title: 'Granite Mason',
    description: 'Quarry 30 Stone in a single match or harvest 300 Stone in your Eternal Capital.',
    icon: '🪨',
    target: 30,
    rewardRenown: 60,
    rewardHasteMinutes: 10,
    ctaLabel: 'Quarry Stone',
    ctaUrl: '/play',
  },
  {
    id: 'econ-roman-vintner',
    title: 'Roman Masterwork',
    description: 'Command the Romans to 60+ settlers or 5+ Gold Bars in any settlement.',
    icon: '🏛',
    target: 1,
    rewardRenown: 65,
    rewardHasteMinutes: 15,
    ctaLabel: 'Play Romans',
    ctaUrl: '/play?civ=roman',
  },
  {
    id: 'econ-egypt-masonry',
    title: 'Pharaoh\'s Quarry',
    description: 'Command the Egyptians to 25+ Stone or 5+ Gold Bars in a match.',
    icon: '🔺',
    target: 1,
    rewardRenown: 65,
    rewardHasteMinutes: 15,
    ctaLabel: 'Play Egyptians',
    ctaUrl: '/play?civ=egyptian',
  },
  {
    id: 'econ-grand-census',
    title: 'Imperial Metropolis',
    description: 'Grow any settlement to 110 or more settlers.',
    icon: '👑',
    target: 110,
    rewardRenown: 70,
    rewardHasteMinutes: 15,
    ctaLabel: 'Expand Town',
    ctaUrl: '/play',
  },
])

const MILITARY_FAITH_POOL: readonly Omit<DailyContract, 'slot' | 'category'>[] = Object.freeze([
  {
    id: 'mil-soldiers-15',
    title: 'Muster the Banner',
    description: 'Field 15 trained soldiers in any match.',
    icon: '⚔',
    target: 15,
    rewardRenown: 60,
    rewardHasteMinutes: 10,
    ctaLabel: 'Train Army',
    ctaUrl: '/play',
  },
  {
    id: 'mil-rank-2',
    title: 'Veteran Promotion',
    description: 'Promote a soldier class to Rank 2 or higher via temple manna.',
    icon: '★',
    target: 2,
    rewardRenown: 70,
    rewardHasteMinutes: 15,
    ctaLabel: 'Open Play',
    ctaUrl: '/play',
  },
  {
    id: 'faith-manna-50',
    title: 'Sacred Offerings',
    description: 'Accumulate 50 Divine Manna in a single settlement.',
    icon: '⚡',
    target: 50,
    rewardRenown: 65,
    rewardHasteMinutes: 15,
    ctaLabel: 'Raise Temple',
    ctaUrl: '/play',
  },
  {
    id: 'mil-empire-raid',
    title: 'Frontier Sortie',
    description: 'Complete 1 Frontier Raid or Ashen Camp assault in The Eternal Empire.',
    icon: '🛡',
    target: 1,
    rewardRenown: 70,
    rewardHasteMinutes: 15,
    ctaLabel: 'Open War Room',
    ctaUrl: '/kingdom?tab=world',
  },
  {
    id: 'mil-asian-dragon',
    title: 'Ch\'ih-Yu\'s Vanguard',
    description: 'Command the Asians with 12+ soldiers or 40+ Divine Manna.',
    icon: '🐉',
    target: 1,
    rewardRenown: 65,
    rewardHasteMinutes: 15,
    ctaLabel: 'Play Asians',
    ctaUrl: '/play?civ=asian',
  },
  {
    id: 'mil-amazon-archers',
    title: 'Canopy Huntresses',
    description: 'Command the Amazons with 12+ soldiers or 40+ Divine Manna.',
    icon: '🏹',
    target: 1,
    rewardRenown: 65,
    rewardHasteMinutes: 15,
    ctaLabel: 'Play Amazons',
    ctaUrl: '/play?civ=amazon',
  },
  {
    id: 'mil-grand-legion',
    title: 'Grand Legion',
    description: 'Field 28 trained soldiers under your banner in a single match.',
    icon: '🦅',
    target: 28,
    rewardRenown: 75,
    rewardHasteMinutes: 20,
    ctaLabel: 'Muster Legion',
    ctaUrl: '/play',
  },
  {
    id: 'faith-temple-devotion',
    title: 'Pantheon Devotion',
    description: 'Raise an active Temple and gather 80 Divine Manna.',
    icon: '⛩',
    target: 80,
    rewardRenown: 70,
    rewardHasteMinutes: 15,
    ctaLabel: 'Channel Manna',
    ctaUrl: '/play',
  },
])

const FRONTIER_POOL: readonly Omit<DailyContract, 'slot' | 'category'>[] = Object.freeze([
  {
    id: 'front-daily-trial',
    title: 'Daily Trial Contender',
    description: 'Win today\'s UTC Daily Trial on the shared global seed.',
    icon: '🔥',
    target: 1,
    rewardRenown: 75,
    rewardHasteMinutes: 20,
    ctaLabel: 'Play Trial',
    ctaUrl: '/play?daily=1',
  },
  {
    id: 'front-spotlight',
    title: 'Workshop Explorer',
    description: 'Play today\'s Featured Community Workshop Spotlight map.',
    icon: '🗺',
    target: 1,
    rewardRenown: 65,
    rewardHasteMinutes: 15,
    ctaLabel: 'Play Spotlight',
    ctaUrl: '/daily#spotlight',
  },
  {
    id: 'front-expedition',
    title: 'Sails of Fortune',
    description: 'Complete 1 Harbor Voyage or Trade Caravan in your Eternal Capital.',
    icon: '⛵',
    target: 1,
    rewardRenown: 60,
    rewardHasteMinutes: 15,
    ctaLabel: 'Open Harbor',
    ctaUrl: '/kingdom?tab=war',
  },
  {
    id: 'front-guild-or-campaign',
    title: 'Banner & Chronicle',
    description: 'Donate to your Guild Citadel OR complete any Story Campaign chapter.',
    icon: '📜',
    target: 1,
    rewardRenown: 65,
    rewardHasteMinutes: 15,
    ctaLabel: 'Guild / Campaign',
    ctaUrl: '/kingdom?tab=wonder',
  },
  {
    id: 'front-multiplayer-match',
    title: 'Allied Commander',
    description: 'Complete an Online 1v1 Ranked or 2v2 Co-op match in Multiplayer.',
    icon: '🤝',
    target: 1,
    rewardRenown: 75,
    rewardHasteMinutes: 20,
    ctaLabel: 'Multiplayer',
    ctaUrl: '/multiplayer',
  },
  {
    id: 'front-empire-harvest',
    title: 'Imperial Tithe',
    description: 'Harvest 400+ Planks from your Eternal Empire Capital.',
    icon: '🏰',
    target: 400,
    rewardRenown: 60,
    rewardHasteMinutes: 15,
    ctaLabel: 'Collect Harvest',
    ctaUrl: '/kingdom',
  },
  {
    id: 'front-campaign-victory',
    title: 'Story Chronicler',
    description: 'Win any Story Campaign chapter or UTC Daily Trial.',
    icon: '🏆',
    target: 1,
    rewardRenown: 70,
    rewardHasteMinutes: 15,
    ctaLabel: 'Open Campaigns',
    ctaUrl: '/play?mode=campaigns',
  },
  {
    id: 'front-world-expedition-raid',
    title: 'Frontier Trailblazer',
    description: 'Complete 1 Eternal Empire Raid, Monument Assault, or Harbor Voyage.',
    icon: '🧭',
    target: 1,
    rewardRenown: 70,
    rewardHasteMinutes: 15,
    ctaLabel: 'World Atlas',
    ctaUrl: '/kingdom?tab=world',
  },
])

const WEEKLY_DECREES: readonly Omit<WeeklyDecree, 'weekKey'>[] = Object.freeze([
  {
    id: 'decree-four-winds',
    title: 'Decree of the Four Winds',
    tagline: 'Prove mastery across daily trials, logistics, and the Eternal Frontier.',
    rewardRenown: 300,
    steps: [
      { id: 'daily_wins', label: 'Win 3 UTC Daily Trials this week', target: 3 },
      { id: 'contracts', label: 'Claim 6 Daily Contracts', target: 6 },
      { id: 'raids_or_expeditions', label: 'Complete 2 Empire Raids or Expeditions', target: 2 },
    ],
  },
  {
    id: 'decree-golden-treasury',
    title: 'Decree of the Golden Treasury',
    tagline: 'Fill imperial coffers and rally your banner across every frontier.',
    rewardRenown: 320,
    steps: [
      { id: 'daily_wins', label: 'Win 2 UTC Daily Trials this week', target: 2 },
      { id: 'contracts', label: 'Claim 8 Daily Contracts', target: 8 },
      { id: 'guild_donations', label: 'Contribute 2 Guild Citadel donations or match wins', target: 2 },
    ],
  },
  {
    id: 'decree-pantheon-watch',
    title: 'Decree of the Pantheon Watch',
    tagline: 'Keep your streak burning and expand the borders of your Eternal Empire.',
    rewardRenown: 350,
    steps: [
      { id: 'daily_wins', label: 'Win 4 UTC Daily Trials this week', target: 4 },
      { id: 'contracts', label: 'Claim 5 Daily Contracts', target: 5 },
      { id: 'raids_or_expeditions', label: 'Complete 3 Frontier Raids or Voyages', target: 3 },
    ],
  },
])

const COMMUNITY_GOALS: readonly Omit<CommunityGoalSpec, 'weekKey'>[] = Object.freeze([
  {
    id: 'comm-trials',
    title: 'The Grand Trial Mobilization',
    metricLabel: 'Global Daily Trials Won',
    metric: 'daily_wins',
    targetValue: 250,
    festivalBonusPercent: 25,
  },
  {
    id: 'comm-gold',
    title: 'Tribute to the Sunken Sanctuary',
    metricLabel: 'Global Gold Bars Smelted',
    metric: 'gold_bars',
    targetValue: 5000,
    festivalBonusPercent: 25,
  },
  {
    id: 'comm-raids',
    title: 'Repel the Ashen Armada',
    metricLabel: 'Global Frontier Raids Completed',
    metric: 'raids_won',
    targetValue: 400,
    festivalBonusPercent: 25,
  },
  {
    id: 'comm-contracts',
    title: 'Builders of the Eternal Rim',
    metricLabel: 'Global Daily Contracts Claimed',
    metric: 'contracts_claimed',
    targetValue: 1000,
    festivalBonusPercent: 25,
  },
])

function hashString(input: string): number {
  let hash = 0x811C9DC5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/** ISO-8601 UTC week key (`YYYY-Www`). */
export function utcIsoWeekKey(date: Date = new Date()): string {
  const dt = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const dayNum = dt.getUTCDay() || 7
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1))
  const weekNo = Math.ceil((((dt.getTime() - yearStart.getTime()) / 86400000) + 1) / 7)
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
}

/** Returns 3 deterministic daily contracts for a UTC date, honoring per-slot reroll offsets. */
export function dailyContractsFor(
  dateKey: string = utcDateKey(),
  slotRerolls: Readonly<Record<number, number>> = {},
): DailyContract[] {
  const h = hashString(`settlers-contracts:${dateKey}`)
  const pick = <T extends Omit<DailyContract, 'slot' | 'category'>>(
    pool: readonly T[],
    shift: number,
    slot: ContractSlot,
    category: ContractCategory,
  ): DailyContract => {
    const reroll = Math.max(0, Math.floor(Number(slotRerolls[slot] ?? 0)))
    const baseIdx = (h >>> shift) % pool.length
    const idx = (baseIdx + reroll) % pool.length
    return { ...pool[idx]!, slot, category }
  }
  return [
    pick(ECONOMY_POOL, 0, 0, 'economy'),
    pick(MILITARY_FAITH_POOL, 7, 1, 'military_faith'),
    pick(FRONTIER_POOL, 15, 2, 'frontier_community'),
  ]
}

/** Evaluates live game or kingdom telemetry against a single DailyContract. */
export function evaluateContractProgress(contract: DailyContract, t: ContractTelemetryInput): { progress: number, target: number, completed: boolean } {
  let raw = 0
  switch (contract.id) {
    case 'econ-gold-6':
      raw = Math.max(0, Math.floor(t.goldBars ?? 0))
      break
    case 'econ-pop-75':
      raw = Math.max(0, Math.floor(t.population ?? 0))
      break
    case 'econ-bread-chain':
      raw = t.hasBreadChain ? 1 : 0
      break
    case 'econ-timber-25':
      raw = Math.max(
        Math.floor(t.planksStock ?? 0),
        Math.floor((t.kingdomPlanksHarvested ?? 0) / 10),
      )
      break
    case 'econ-stone-30':
      raw = Math.max(
        0,
        Math.floor(t.stoneStock ?? 0),
        Math.floor((t.kingdomStoneHarvested ?? 0) / 10),
      )
      break
    case 'econ-roman-vintner':
      raw = (t.civilization === 'roman' && ((t.population ?? 0) >= 60 || (t.goldBars ?? 0) >= 5)) ? 1 : 0
      break
    case 'econ-egypt-masonry':
      raw = (t.civilization === 'egyptian' && ((t.stoneStock ?? 0) >= 25 || (t.goldBars ?? 0) >= 5)) ? 1 : 0
      break
    case 'econ-grand-census':
      raw = Math.max(0, Math.floor(t.population ?? 0))
      break
    case 'mil-soldiers-15':
    case 'mil-grand-legion':
      raw = Math.max(0, Math.floor(t.soldiers ?? 0))
      break
    case 'mil-rank-2':
      raw = Math.max(0, Math.floor(t.maxSoldierRank ?? 0))
      break
    case 'faith-manna-50':
      raw = Math.max(0, Math.floor(t.manna ?? 0))
      break
    case 'faith-temple-devotion':
      raw = t.hasTemple ? Math.max(0, Math.floor(t.manna ?? 0)) : 0
      break
    case 'mil-empire-raid':
      raw = Math.max(0, Math.floor(t.kingdomRaidsCompleted ?? 0))
      break
    case 'mil-asian-dragon':
      raw = (t.civilization === 'asian' && ((t.soldiers ?? 0) >= 12 || (t.manna ?? 0) >= 40)) ? 1 : 0
      break
    case 'mil-amazon-archers':
      raw = (t.civilization === 'amazon' && ((t.soldiers ?? 0) >= 12 || (t.manna ?? 0) >= 40)) ? 1 : 0
      break
    case 'front-daily-trial':
      raw = (t.isDailyTrial && t.outcome === 'won') ? 1 : 0
      break
    case 'front-spotlight':
      raw = t.isSpotlight ? 1 : 0
      break
    case 'front-expedition':
      raw = Math.max(0, Math.floor(t.kingdomExpeditionsCompleted ?? 0))
      break
    case 'front-guild-or-campaign':
      raw = ((t.guildDonations ?? 0) >= 1 || (t.isCampaign && t.outcome === 'won')) ? 1 : 0
      break
    case 'front-multiplayer-match':
      raw = (t.isMultiplayer && (t.outcome === 'won' || t.outcome === 'lost')) ? 1 : 0
      break
    case 'front-empire-harvest':
      raw = Math.max(0, Math.floor(t.kingdomPlanksHarvested ?? 0))
      break
    case 'front-campaign-victory':
      raw = ((t.isCampaign || t.isDailyTrial) && t.outcome === 'won') ? 1 : 0
      break
    case 'front-world-expedition-raid':
      raw = Math.max(0, Math.floor((t.kingdomRaidsCompleted ?? 0) + (t.kingdomExpeditionsCompleted ?? 0)))
      break
    default:
      raw = 0
  }
  const progress = Math.min(contract.target, raw)
  return { progress, target: contract.target, completed: progress >= contract.target }
}

export function weeklyDecreeFor(weekKey: string = utcIsoWeekKey()): WeeklyDecree {
  const idx = hashString(`settlers-weekly-decree:${weekKey}`) % WEEKLY_DECREES.length
  return { weekKey, ...WEEKLY_DECREES[idx]! }
}

export function communityGoalFor(weekKey: string = utcIsoWeekKey()): CommunityGoalSpec {
  const idx = hashString(`settlers-community-goal:${weekKey}`) % COMMUNITY_GOALS.length
  return { weekKey, ...COMMUNITY_GOALS[idx]! }
}
