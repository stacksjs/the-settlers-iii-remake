/**
 * Classic Settlers III Royal Deeds & Achievements catalog with pure unlock
 * evaluation and local device persistence.
 */

export interface RoyalDeed {
  id: string
  title: string
  category: 'economy' | 'military' | 'faith' | 'exploration' | 'mastery'
  icon: string
  description: string
  points: number
}

export interface DeedEvaluationInput {
  buildings: number
  population: number
  goldBars: number
  soldiers: number
  maxSoldierRank: number
  mannaProduced: number
  ships: number
  siegeEngines: number
  territoryTiles: number
  hasSawmill: boolean
  hasStonecutter: boolean
  hasIronSmelter: boolean
  hasTemple: boolean
  outcome?: 'playing' | 'won' | 'lost'
  dailyStreak?: number
  campaignsCompleted?: number
}

export const ROYAL_DEEDS: readonly RoyalDeed[] = Object.freeze([
  { id: 'first-timber', title: 'First Timber Chain', category: 'economy', icon: '🪓', description: 'Raise a working Sawmill to turn logs into planks.', points: 10 },
  { id: 'master-mason', title: 'Master Stonemason', category: 'economy', icon: '🪨', description: 'Establish stone quarrying and reach 8 active buildings.', points: 15 },
  { id: 'iron-forge', title: 'Furnace & Anvil', category: 'economy', icon: '⚒', description: 'Smelt iron in an active Iron Melting Works.', points: 20 },
  { id: 'golden-treasury', title: 'Golden Treasury', category: 'economy', icon: '🪙', description: 'Stockpile 20 or more gold bars to boost Fighting Power.', points: 35 },
  { id: 'growing-town', title: 'Bustling Town', category: 'economy', icon: '🏘', description: 'Grow your settlement to 75 or more settlers.', points: 20 },
  { id: 'metropolis', title: 'Grand Metropolis', category: 'economy', icon: '🏛', description: 'Grow your settlement to 150 or more settlers.', points: 45 },
  { id: 'first-legion', title: 'Standing Legion', category: 'military', icon: '⚔', description: 'Field 20 or more soldiers under your banner.', points: 25 },
  { id: 'champion-rank', title: 'Champion of the Gods', category: 'military', icon: '★', description: 'Promote a soldier class to Rank 3.', points: 40 },
  { id: 'siege-engineer', title: 'Siege Engineer', category: 'military', icon: '☄', description: 'Commission a catapult, ballista, cannon, or war gong.', points: 30 },
  { id: 'temple-devotee', title: 'Temple Devotee', category: 'faith', icon: '⛩', description: 'Construct a temple and earn 25 divine manna.', points: 20 },
  { id: 'divine-favor', title: 'Chosen of Olympus', category: 'faith', icon: '⚡', description: 'Accumulate 120 or more divine manna in one match.', points: 40 },
  { id: 'naval-pioneer', title: 'Master of the Waves', category: 'exploration', icon: '⛵', description: 'Launch a ferry or cargo vessel from your shipyard.', points: 25 },
  { id: 'grand-domain', title: 'Vast Frontier', category: 'exploration', icon: '🗺', description: 'Claim 1,500 or more territory tiles on a single map.', points: 35 },
  { id: 'first-victory', title: 'Triumphal Arch', category: 'mastery', icon: '🏆', description: 'Win any campaign chapter, skirmish, or multiplayer match.', points: 30 },
  { id: 'daily-streak-3', title: 'Three-Day Trialist', category: 'mastery', icon: '🔥', description: 'Complete 3 consecutive UTC Daily Trials.', points: 40 },
  { id: 'campaign-veteran', title: 'Chronicler of the Gods', category: 'mastery', icon: '📜', description: 'Complete 5 or more illustrated Story Mode chapters.', points: 50 },
])

const DEEDS_STORAGE_KEY = 'settlers-royal-deeds-v1'

export interface UnlockedDeedsState {
  unlocked: Record<string, string>
}

/** Purely evaluates which Royal Deed IDs are satisfied by the given match stats. */
export function evaluateDeedUnlocks(input: DeedEvaluationInput): string[] {
  const earned: string[] = []
  if (input.hasSawmill) earned.push('first-timber')
  if (input.hasStonecutter && input.buildings >= 8) earned.push('master-mason')
  if (input.hasIronSmelter) earned.push('iron-forge')
  if (input.goldBars >= 20) earned.push('golden-treasury')
  if (input.population >= 75) earned.push('growing-town')
  if (input.population >= 150) earned.push('metropolis')
  if (input.soldiers >= 20) earned.push('first-legion')
  if (input.maxSoldierRank >= 3) earned.push('champion-rank')
  if (input.siegeEngines >= 1) earned.push('siege-engineer')
  if (input.hasTemple && input.mannaProduced >= 25) earned.push('temple-devotee')
  if (input.mannaProduced >= 120) earned.push('divine-favor')
  if (input.ships >= 1) earned.push('naval-pioneer')
  if (input.territoryTiles >= 1500) earned.push('grand-domain')
  if (input.outcome === 'won') earned.push('first-victory')
  if ((input.dailyStreak ?? 0) >= 3) earned.push('daily-streak-3')
  if ((input.campaignsCompleted ?? 0) >= 5) earned.push('campaign-veteran')
  return earned
}

export function loadUnlockedDeeds(): UnlockedDeedsState {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(DEEDS_STORAGE_KEY) : null
    if (!raw) return { unlocked: {} }
    const parsed = JSON.parse(raw) as Partial<UnlockedDeedsState>
    if (parsed && typeof parsed.unlocked === 'object' && parsed.unlocked !== null) {
      return { unlocked: { ...parsed.unlocked } }
    }
  }
  catch { /* ignore storage errors */ }
  return { unlocked: {} }
}

/** Persists newly earned deed IDs and returns only the deeds newly unlocked on this call. */
export function recordDeedUnlocks(earnedIds: readonly string[], nowIso: string = new Date().toISOString()): RoyalDeed[] {
  if (!earnedIds.length) return []
  const state = loadUnlockedDeeds()
  const newlyUnlocked: RoyalDeed[] = []
  for (const id of earnedIds) {
    if (state.unlocked[id]) continue
    const deed = ROYAL_DEEDS.find(d => d.id === id)
    if (!deed) continue
    state.unlocked[id] = nowIso
    newlyUnlocked.push(deed)
  }
  if (newlyUnlocked.length) {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(DEEDS_STORAGE_KEY, JSON.stringify(state))
    }
    catch { /* ignore storage restrictions */ }
  }
  return newlyUnlocked
}

export function deedProgressSummary(unlockedIds: Readonly<Record<string, string>> = loadUnlockedDeeds().unlocked): {
  unlockedCount: number
  totalCount: number
  points: number
  maxPoints: number
} {
  let unlockedCount = 0
  let points = 0
  let maxPoints = 0
  for (const deed of ROYAL_DEEDS) {
    maxPoints += deed.points
    if (unlockedIds[deed.id]) {
      unlockedCount++
      points += deed.points
    }
  }
  return { unlockedCount, totalCount: ROYAL_DEEDS.length, points, maxPoints }
}
