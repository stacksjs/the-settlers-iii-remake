/**
 * Classic Settlers III Royal Deeds & Achievements catalog with pure unlock
 * evaluation, cloud-sync merge helpers, and local device persistence.
 */

export type RoyalDeedId
  = | 'first-timber' | 'master-mason' | 'iron-forge' | 'golden-treasury'
    | 'growing-town' | 'metropolis' | 'first-legion' | 'champion-rank'
    | 'siege-engineer' | 'temple-devotee' | 'divine-favor' | 'naval-pioneer'
    | 'grand-domain' | 'first-victory' | 'daily-streak-3' | 'campaign-veteran'
    | 'daily-streak-7' | 'daily-streak-30' | 'contract-master-10' | 'weekly-decree'
    | 'workshop-explorer' | 'rival-reclaimed' | 'guild-champion' | 'season-apex'
    | 'founding-governor' | 'first-raid-victory' | 'impregnable-fortress' | 'revenge-served'
    | 'master-scout' | 'oasis-lord' | 'wonder-architect' | 'four-faction-emperor'
    | 'prestige-ascension-1' | 'prestige-ascension-3' | 'prestige-imperator-gold'
    | 'prestige-heroic-campaign' | 'prestige-armada-slayer' | 'prestige-centurion-100'
    | 'prestige-praetor-1500' | 'prestige-masterwork-15' | 'prestige-cartographer' | 'prestige-warlord-25'

export interface RoyalDeed {
  id: RoyalDeedId
  title: string
  category: 'economy' | 'military' | 'faith' | 'exploration' | 'mastery' | 'empire' | 'prestige'
  icon: string
  description: string
  points: number
  prestige?: boolean
}

/** Deeds that can only be awarded by authoritative server transitions (never forged via POST /deeds/sync). */
export const SERVER_ONLY_DEED_IDS: ReadonlySet<string> = new Set<RoyalDeedId>([
  'daily-streak-3',
  'daily-streak-7',
  'daily-streak-30',
  'contract-master-10',
  'weekly-decree',
  'workshop-explorer',
  'guild-champion',
  'season-apex',
  'founding-governor',
  'first-raid-victory',
  'impregnable-fortress',
  'revenge-served',
  'master-scout',
  'oasis-lord',
  'wonder-architect',
  'four-faction-emperor',
  'prestige-ascension-1',
  'prestige-ascension-3',
  'prestige-imperator-gold',
  'prestige-heroic-campaign',
  'prestige-armada-slayer',
  'prestige-centurion-100',
  'prestige-praetor-1500',
  'prestige-masterwork-15',
  'prestige-cartographer',
  'prestige-warlord-25',
])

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
  contractsClaimed?: number
  weeklyDecreesCompleted?: number
  spotlightMapsPlayed?: number
  rivalsReclaimed?: number
  guildRenown?: number
  seasonTier?: number
  empireFounded?: boolean
  empireRaidsWon?: number
  empireRaidsDefended?: number
  empireRevengeWon?: number
  empireScoutsSent?: number
  empireOasesHeld?: number
  empireWonderStage?: number
  empireColonyFactions?: number
}

export const ROYAL_DEEDS: readonly RoyalDeed[] = Object.freeze([
  // Classic 16 deeds (IDs preserved for backwards compatibility)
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

  // Daily Frontier & Community Mastery (8 deeds)
  { id: 'daily-streak-7', title: 'Seven-Day Consul', category: 'mastery', icon: '🌟', description: 'Hold a 7-day UTC Daily Trial streak.', points: 55 },
  { id: 'daily-streak-30', title: 'Eternal Flame', category: 'mastery', icon: '👑', description: 'Achieve a legendary 30-day Daily Trial streak.', points: 100 },
  { id: 'contract-master-10', title: 'Royal Contractor', category: 'mastery', icon: '📋', description: 'Claim 10 Daily Contracts on the Frontier Hub.', points: 35 },
  { id: 'weekly-decree', title: 'Decree Fulfilled', category: 'mastery', icon: '📯', description: 'Complete a full Weekly Grand Decree.', points: 45 },
  { id: 'workshop-explorer', title: 'Cartographer\'s Patron', category: 'exploration', icon: '🧭', description: 'Play 3 featured Community Workshop Spotlight maps.', points: 30 },
  { id: 'rival-reclaimed', title: 'Crown Reclaimed', category: 'military', icon: '🥊', description: 'Beat a friend\'s Daily Trial score on the shared global seed.', points: 40 },
  { id: 'guild-champion', title: 'Banner Bearer', category: 'mastery', icon: '🚩', description: 'Contribute 500 or more Guild Renown with your [TAG].', points: 45 },
  { id: 'season-apex', title: 'Chronicle Legend', category: 'mastery', icon: '🏅', description: 'Reach Tier 20 of a Celestial Era Royal Chronicle.', points: 80 },

  // Eternal Empire & World Raiding (8 deeds)
  { id: 'founding-governor', title: 'Founding Governor', category: 'empire', icon: '🏰', description: 'Found your persistent Capital in The Eternal Empire.', points: 20 },
  { id: 'first-raid-victory', title: 'Frontier Raider', category: 'empire', icon: '🗡', description: 'Win your first World Map raid in The Eternal Empire.', points: 35 },
  { id: 'impregnable-fortress', title: 'Impregnable Fortress', category: 'empire', icon: '🛡', description: 'Successfully repel an incoming raid on your Capital.', points: 45 },
  { id: 'revenge-served', title: 'Vengeance of the Gods', category: 'empire', icon: '⚖', description: 'Win a Revenge Raid against a commander who attacked you.', points: 50 },
  { id: 'master-scout', title: 'Eyes in the Mist', category: 'empire', icon: '👁', description: 'Complete 5 espionage scout missions on the World Atlas.', points: 25 },
  { id: 'oasis-lord', title: 'Lord of the Oasis', category: 'empire', icon: '🌴', description: 'Capture and hold a contested World Resource Oasis or Monument.', points: 45 },
  { id: 'wonder-architect', title: 'Wonder Architect', category: 'empire', icon: '🗿', description: 'Complete Stage 1 of your Civilization\'s Great Wonder.', points: 75 },
  { id: 'four-faction-emperor', title: 'Four-Faction Emperor', category: 'empire', icon: '🌍', description: 'Charter Overseas Colonies uniting all 4 civilizations.', points: 100 },

  // Heroic & Pantheon Prestige Royal Deeds (10 server-verified endgame honors — T5)
  { id: 'prestige-ascension-1', title: 'Pantheon Ascendant I', category: 'prestige', icon: '✦', description: 'Enact your first Pantheon Ascension in The Eternal Empire.', points: 120, prestige: true },
  { id: 'prestige-ascension-3', title: 'Pantheon Sovereign III', category: 'prestige', icon: '✧', description: 'Reach Pantheon Ascension Tier III across your Homeland.', points: 200, prestige: true },
  { id: 'prestige-imperator-gold', title: 'Imperator of Gold', category: 'prestige', icon: '🥇', description: 'Earn a Gold Medal on a Hard-mode Imperator Daily Trial.', points: 120, prestige: true },
  { id: 'prestige-heroic-campaign', title: 'Heroic Chronicler', category: 'prestige', icon: '⚔️', description: 'Conquer a Story Mode chapter on Heroic difficulty.', points: 110, prestige: true },
  { id: 'prestige-armada-slayer', title: 'Ashen Armada Slayer', category: 'prestige', icon: '⚓', description: 'Help vanquish the weekend Ashen Armada Dreadnought World Boss.', points: 130, prestige: true },
  { id: 'prestige-centurion-100', title: 'Centurion of the Flame', category: 'prestige', icon: '🔥', description: 'Sustain a 100-day UTC Daily Frontier streak.', points: 250, prestige: true },
  { id: 'prestige-praetor-1500', title: 'Praetor of the Ladder', category: 'prestige', icon: '🦅', description: 'Reach 1,500+ Ranked 1v1 ELO in competitive multiplayer.', points: 150, prestige: true },
  { id: 'prestige-masterwork-15', title: 'Masterwork Architect', category: 'prestige', icon: '🏗', description: 'Upgrade any Eternal Capital building to Level 15.', points: 125, prestige: true },
  { id: 'prestige-cartographer', title: 'Grand Cartographer', category: 'prestige', icon: '🗺', description: 'Publish a Workshop map played 50+ times by the community.', points: 140, prestige: true },
  { id: 'prestige-warlord-25', title: 'Eternal Warlord', category: 'prestige', icon: '🛡', description: 'Achieve 25 combined Raid & Live Siege victories on the World Atlas.', points: 160, prestige: true },
])

const DEEDS_STORAGE_KEY = 'settlers-royal-deeds-v1'
const VALID_DEED_IDS = new Set(ROYAL_DEEDS.map(d => d.id))

export interface UnlockedDeedsState {
  unlocked: Record<string, string>
}

/** Purely evaluates which Royal Deed IDs are satisfied by the given match/empire stats. */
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
  if ((input.dailyStreak ?? 0) >= 7) earned.push('daily-streak-7')
  if ((input.dailyStreak ?? 0) >= 30) earned.push('daily-streak-30')
  if ((input.contractsClaimed ?? 0) >= 10) earned.push('contract-master-10')
  if ((input.weeklyDecreesCompleted ?? 0) >= 1) earned.push('weekly-decree')
  if ((input.spotlightMapsPlayed ?? 0) >= 3) earned.push('workshop-explorer')
  if ((input.rivalsReclaimed ?? 0) >= 1) earned.push('rival-reclaimed')
  if ((input.guildRenown ?? 0) >= 500) earned.push('guild-champion')
  if ((input.seasonTier ?? 0) >= 20) earned.push('season-apex')
  if (input.empireFounded) earned.push('founding-governor')
  if ((input.empireRaidsWon ?? 0) >= 1) earned.push('first-raid-victory')
  if ((input.empireRaidsDefended ?? 0) >= 1) earned.push('impregnable-fortress')
  if ((input.empireRevengeWon ?? 0) >= 1) earned.push('revenge-served')
  if ((input.empireScoutsSent ?? 0) >= 5) earned.push('master-scout')
  if ((input.empireOasesHeld ?? 0) >= 1) earned.push('oasis-lord')
  if ((input.empireWonderStage ?? 0) >= 1) earned.push('wonder-architect')
  if ((input.empireColonyFactions ?? 0) >= 4) earned.push('four-faction-emperor')
  return earned
}

/** Lossless earliest-timestamp union merge between local device deeds and cloud deeds. */
export function mergeUnlockedDeeds(
  local: Readonly<Record<string, string>>,
  remote: Readonly<Record<string, string>>,
): Record<string, string> {
  const merged: Record<string, string> = {}
  for (const source of [remote, local]) {
    for (const [id, iso] of Object.entries(source)) {
      if (!VALID_DEED_IDS.has(id as RoyalDeedId) || typeof iso !== 'string' || !iso) continue
      if (!merged[id] || iso < merged[id]!) merged[id] = iso
    }
  }
  return merged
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

export function saveUnlockedDeeds(unlocked: Readonly<Record<string, string>>): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(DEEDS_STORAGE_KEY, JSON.stringify({ unlocked }))
  }
  catch { /* ignore storage restrictions */ }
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
  if (newlyUnlocked.length) saveUnlockedDeeds(state.unlocked)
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
