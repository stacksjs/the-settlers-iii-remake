import type { AIDifficulty, AIPersonality } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { RACES, type Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { SkirmishArmy, SkirmishConfig, SkirmishResources, SkirmishSize, SkirmishTemplate, SkirmishVictory } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

export type DailyEdictId =
  | 'standard'
  | 'gold-rush'
  | 'swift-frontier'
  | 'temple-festival'
  | 'iron-clash'
  | 'maritime-armada'
  | 'timber-baron'
  | 'priest-crusade'
  | 'fortress-siege'
  | 'famine-winter'
export type DailyFormat = 'blitz' | 'grand'

export interface DailyEdictInfo {
  id: DailyEdictId
  title: string
  tagline: string
  badge: string
}

export const DAILY_EDICTS: Readonly<Record<DailyEdictId, DailyEdictInfo>> = Object.freeze({
  standard: {
    id: 'standard',
    title: 'Classic Frontier',
    tagline: 'Pure Settlers III balance — timber, iron, and disciplined expansion.',
    badge: 'Classic',
  },
  'gold-rush': {
    id: 'gold-rush',
    title: 'Gold Rush Edict',
    tagline: 'Rich veins and treasury race — smelt gold bars to surge Kampfkraft.',
    badge: 'Gold Rush',
  },
  'swift-frontier': {
    id: 'swift-frontier',
    title: 'Swift Frontier',
    tagline: 'Patrol vanguard deployed at dawn — expand fast before first clash.',
    badge: 'Blitz Vanguard',
  },
  'temple-festival': {
    id: 'temple-festival',
    title: 'Temple Festival',
    tagline: 'The gods watch closely — offerings and divine interventions decide the day.',
    badge: 'Divine Favor',
  },
  'iron-clash': {
    id: 'iron-clash',
    title: 'Iron Clash',
    tagline: 'High-stakes rivalry on a contested border — secure iron and hold the line.',
    badge: 'Iron Clash',
  },
  'maritime-armada': {
    id: 'maritime-armada',
    title: 'Maritime Armada',
    tagline: 'Chart the straits — shipyards, ferries, and naval landings rule the archipelago.',
    badge: 'Armada',
  },
  'timber-baron': {
    id: 'timber-baron',
    title: 'Timber Baron',
    tagline: 'Booming forest economy — out-build and out-claim your rival across the frontier.',
    badge: 'Booming',
  },
  'priest-crusade': {
    id: 'priest-crusade',
    title: 'Priest Crusade',
    tagline: 'Brew offerings early — priests and miracles turn the tide of every skirmish.',
    badge: 'Crusade',
  },
  'fortress-siege': {
    id: 'fortress-siege',
    title: 'Fortress Siege',
    tagline: 'Stone bastions and siege engines — breach fortified towers under elevation fire.',
    badge: 'Siege',
  },
  'famine-winter': {
    id: 'famine-winter',
    title: 'Winter Scarcity',
    tagline: 'Lean stockpiles and contested mines — every loaf of bread and iron ingot counts.',
    badge: 'Hardship',
  },
})

export interface DailyChallenge {
  dateKey: string
  title: string
  mapName: string
  seed: number
  civilization: Race
  template: SkirmishTemplate
  size: SkirmishSize
  resources: SkirmishResources
  army: SkirmishArmy
  victory: SkirmishVictory
  rivalCiv: Race
  rivalDifficulty: AIDifficulty
  rivalPersonality: AIPersonality
  edict: DailyEdictId
  edictTitle: string
  edictTagline: string
  format: DailyFormat
  parTimes: { goldSeconds: number, silverSeconds: number }
}

const DAILY_TEMPLATES: readonly SkirmishTemplate[] = ['mirror', 'oasis', 'twin-fjords', 'volcanic-ring', 'riverlands', 'highlands', 'continent', 'archipelago', 'king-of-the-hill']
const DAILY_VICTORIES: readonly SkirmishVictory[] = ['elimination', 'economic-gold', 'territory', 'temple-supremacy', 'timed-score']
const DAILY_PERSONALITIES: readonly AIPersonality[] = ['balanced', 'rusher', 'boomer', 'mystic']
const DAILY_EDICT_LIST: readonly DailyEdictId[] = [
  'standard',
  'gold-rush',
  'swift-frontier',
  'temple-festival',
  'iron-clash',
  'maritime-armada',
  'timber-baron',
  'priest-crusade',
  'fortress-siege',
  'famine-winter',
]

function fnv1a(input: string): number {
  let hash = 0x811C9DC5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

export function utcDateKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function dayOfWeekUtc(dateKey: string): number {
  const parts = dateKey.split('-').map(Number)
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return 1
  return new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!)).getUTCDay()
}

export function previousUtcDateKey(dateKey: string): string {
  const parts = dateKey.split('-').map(Number)
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return ''
  const dt = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!))
  dt.setUTCDate(dt.getUTCDate() - 1)
  return utcDateKey(dt)
}

export function nextUtcDateKey(dateKey: string): string {
  const parts = dateKey.split('-').map(Number)
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return ''
  const dt = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!))
  dt.setUTCDate(dt.getUTCDate() + 1)
  return utcDateKey(dt)
}

/** Returns the last `count` UTC date keys before `todayKey` (newest first) for the Daily Practice Archive. */
export function recentArchiveDates(todayKey: string = utcDateKey(), count = 7): string[] {
  const out: string[] = []
  let cursor = previousUtcDateKey(todayKey)
  for (let i = 0; i < count && cursor; i++) {
    out.push(cursor)
    cursor = previousUtcDateKey(cursor)
  }
  return out
}

/** Deterministic UTC Daily Settlers III Challenge shared by every commander worldwide. */
export function dailyChallengeFor(dateOrKey: Date | string = new Date()): DailyChallenge {
  const dateKey = typeof dateOrKey === 'string' ? dateOrKey : utcDateKey(dateOrKey)
  const hash = fnv1a(`settlers-iii-daily:${dateKey}`)
  const seed = 100_000 + (hash % 899_999)
  const civIdx = hash % RACES.length
  const civilization = RACES[civIdx]!
  const rivalCiv = RACES[(civIdx + 1 + ((hash >>> 4) % 3)) % RACES.length]!
  const template = DAILY_TEMPLATES[(hash >>> 8) % DAILY_TEMPLATES.length]!
  const edict = DAILY_EDICT_LIST[(hash >>> 11) % DAILY_EDICT_LIST.length]!
  const edictInfo = DAILY_EDICTS[edict]
  const dow = dayOfWeekUtc(dateKey)
  const format: DailyFormat = (dow === 0 || dow === 6) ? 'grand' : 'blitz'

  let victory = DAILY_VICTORIES[(hash >>> 13) % DAILY_VICTORIES.length]!
  let rivalPersonality = DAILY_PERSONALITIES[(hash >>> 17) % DAILY_PERSONALITIES.length]!
  let army: SkirmishArmy = ((hash >>> 20) & 1) === 0 ? 'patrol' : 'none'
  let resources: SkirmishResources = ((hash >>> 22) % 3) === 0 ? 'high' : 'medium'
  const size: SkirmishSize = format === 'grand' ? 'medium' : 'small'

  if (edict === 'gold-rush') {
    victory = 'economic-gold'
    resources = 'high'
  }
  else if (edict === 'swift-frontier') {
    army = 'patrol'
    rivalPersonality = 'rusher'
  }
  else if (edict === 'temple-festival') {
    victory = 'temple-supremacy'
    rivalPersonality = 'mystic'
    resources = 'high'
  }
  else if (edict === 'iron-clash') {
    victory = 'elimination'
    army = 'patrol'
  }
  else if (edict === 'maritime-armada') {
    victory = 'elimination'
    resources = 'high'
  }
  else if (edict === 'timber-baron') {
    victory = 'territory'
    rivalPersonality = 'boomer'
  }
  else if (edict === 'priest-crusade') {
    victory = 'temple-supremacy'
    rivalPersonality = 'mystic'
  }
  else if (edict === 'fortress-siege') {
    victory = 'elimination'
    army = 'patrol'
    resources = 'high'
  }
  else if (edict === 'famine-winter') {
    resources = 'low'
    rivalPersonality = 'rusher'
  }

  const parTimes = format === 'grand'
    ? { goldSeconds: 840, silverSeconds: 1320 }
    : { goldSeconds: 480, silverSeconds: 840 }

  const mapName = `Daily Challenge ${dateKey}`
  return {
    dateKey,
    title: `Daily Trial · ${dateKey}`,
    mapName,
    seed,
    civilization,
    template,
    size,
    resources,
    army,
    victory,
    rivalCiv,
    rivalDifficulty: 'normal',
    rivalPersonality,
    edict,
    edictTitle: edictInfo.title,
    edictTagline: edictInfo.tagline,
    format,
    parTimes,
  }
}

export function dailyChallengeConfig(challenge: DailyChallenge, opts?: { imperatorMode?: boolean }): SkirmishConfig {
  const edictMods: Partial<SkirmishConfig> = {}
  if (challenge.edict === 'gold-rush') {
    edictMods.depletion = 'rich'
    edictMods.treasures = 'many'
    edictMods.resources = 'high'
    edictMods.combatRules = { gemWealth: true, elevationBonus: true }
  }
  else if (challenge.edict === 'swift-frontier') {
    edictMods.trails = true
    edictMods.treasures = 'normal'
    edictMods.army = 'patrol'
  }
  else if (challenge.edict === 'temple-festival') {
    edictMods.spellCostIncrease = 0
    edictMods.treasures = 'many'
    edictMods.combatRules = { factionSiegeEffects: true }
  }
  else if (challenge.edict === 'iron-clash') {
    edictMods.army = 'patrol'
    edictMods.combatRules = { pikemanArmor: true, elevationBonus: true, factionSiegeEffects: true }
  }
  else if (challenge.edict === 'maritime-armada') {
    edictMods.template = 'archipelago'
    edictMods.resources = 'high'
  }
  else if (challenge.edict === 'timber-baron') {
    edictMods.depletion = 'rich'
    edictMods.trails = true
  }
  else if (challenge.edict === 'priest-crusade') {
    edictMods.spellCostIncrease = 0
    edictMods.combatRules = { factionSiegeEffects: true, gemWealth: true }
  }
  else if (challenge.edict === 'fortress-siege') {
    edictMods.army = 'patrol'
    edictMods.combatRules = { gatehouseDoors: true, elevationBonus: true, factionSiegeEffects: true }
  }
  else if (challenge.edict === 'famine-winter') {
    edictMods.resources = 'low'
    edictMods.depletion = 'scarce'
  }
  if (challenge.victory === 'timed-score') {
    edictMods.timeLimitMinutes = challenge.format === 'grand' ? 30 : 18
  }
  const difficulty: AIDifficulty = opts?.imperatorMode ? 'hard' : challenge.rivalDifficulty
  return {
    seed: challenge.seed,
    template: challenge.template,
    size: challenge.size,
    resources: challenge.resources,
    army: challenge.army,
    victory: challenge.victory,
    ...edictMods,
    players: [
      { name: 'You', civilization: challenge.civilization, controller: 'human', team: 1 },
      { name: opts?.imperatorMode ? 'Imperator Rival' : 'Daily Rival', civilization: challenge.rivalCiv, controller: 'computer', team: 2, difficulty, personality: challenge.rivalPersonality },
    ],
  }
}

export type CampaignMedal = 'gold' | 'silver' | 'bronze' | null
export type HeroicCampaignMedal = 'heroic-gold' | 'heroic-silver' | 'heroic-bronze' | null

export function campaignHeroicMedalFor(slot: string, completedHeroic: boolean, bestSeconds?: number): HeroicCampaignMedal {
  if (!completedHeroic) return null
  const base = campaignMedalFor(slot, true, bestSeconds)
  return base ? (`heroic-${base}` as HeroicCampaignMedal) : 'heroic-bronze'
}

export function campaignParTimes(slot: string): { goldSeconds: number, silverSeconds: number } {
  if (slot === 'tutorial') return { goldSeconds: 360, silverSeconds: 600 }
  return { goldSeconds: 900, silverSeconds: 1500 }
}

/** Computes Bronze / Silver / Gold speedrun medal for a completed campaign chapter. */
export function campaignMedalFor(slot: string, completed: boolean, bestSeconds?: number): CampaignMedal {
  if (!completed) return null
  if (!bestSeconds || bestSeconds <= 0) return 'bronze'
  const { goldSeconds, silverSeconds } = campaignParTimes(slot)
  if (bestSeconds <= goldSeconds) return 'gold'
  if (bestSeconds <= silverSeconds) return 'silver'
  return 'bronze'
}

/** Computes Gold / Silver / Bronze speed medal for a Daily Trial victory. */
export function dailyTrialMedalFor(challenge: DailyChallenge, outcome: 'won' | 'attempted', durationSeconds: number): 'gold' | 'silver' | 'bronze' | 'none' {
  if (outcome !== 'won') return 'none'
  if (!durationSeconds || durationSeconds <= 0) return 'bronze'
  if (durationSeconds <= challenge.parTimes.goldSeconds) return 'gold'
  if (durationSeconds <= challenge.parTimes.silverSeconds) return 'silver'
  return 'bronze'
}

export interface DailyStreakState {
  completedDates: string[]
  shieldedDates: string[]
  currentStreak: number
  bestStreak: number
  activityStreak: number
  bestActivityStreak: number
  streakShields: number
  bestScore: number
  totalDailyWins: number
}

const DAILY_STREAK_KEY = 'settlers-daily-streak-v1'
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Computes current and best consecutive UTC Daily Trial streaks from `completedDates`,
 * optionally bridged across 1-day misses by `shieldedDates` (shielded days preserve continuity
 * without inflating the raw win count).
 */
export function computeDailyStreak(
  dates: readonly string[],
  todayKey: string = utcDateKey(),
  shieldedDates: readonly string[] = [],
): { currentStreak: number, bestStreak: number } {
  const winSet = new Set(dates.filter(d => DATE_RE.test(d)))
  if (!winSet.size) return { currentStreak: 0, bestStreak: 0 }
  const shieldSet = new Set(shieldedDates.filter(d => DATE_RE.test(d) && !winSet.has(d)))
  const bridged = new Set([...winSet, ...shieldSet])
  const allOrdered = [...bridged].sort()

  let best = 0
  for (const d of allOrdered) {
    if (!bridged.has(previousUtcDateKey(d))) {
      let winsInRun = winSet.has(d) ? 1 : 0
      let cursor = d
      while (true) {
        const next = nextUtcDateKey(cursor)
        if (!next || !bridged.has(next)) break
        if (winSet.has(next)) winsInRun++
        cursor = next
      }
      if (winsInRun > best) best = winsInRun
    }
  }

  // Current streak counts backward from today (or yesterday if today isn't finished yet).
  let current = 0
  let cur = bridged.has(todayKey) ? todayKey : previousUtcDateKey(todayKey)
  while (cur && bridged.has(cur)) {
    if (winSet.has(cur)) current++
    cur = previousUtcDateKey(cur)
  }

  return { currentStreak: current, bestStreak: Math.max(best, current) }
}

/** Lossless union merge when a signed-out guest signs in or syncs across devices. */
export function mergeDailyStreakStates(
  local: Partial<DailyStreakState>,
  remote: Partial<DailyStreakState>,
  todayKey: string = utcDateKey(),
): DailyStreakState {
  const validPastDate = (d: unknown): d is string => typeof d === 'string' && DATE_RE.test(d) && d <= todayKey
  const completedDates = [...new Set([
    ...(Array.isArray(local.completedDates) ? local.completedDates.slice(-400) : []),
    ...(Array.isArray(remote.completedDates) ? remote.completedDates.slice(-400) : []),
  ].filter(validPastDate))].sort()

  const winSet = new Set(completedDates)
  const shieldedDates = [...new Set([
    ...(Array.isArray(local.shieldedDates) ? local.shieldedDates.slice(-400) : []),
    ...(Array.isArray(remote.shieldedDates) ? remote.shieldedDates.slice(-400) : []),
  ].filter(d => validPastDate(d) && !winSet.has(d)))].sort()

  const { currentStreak, bestStreak } = computeDailyStreak(completedDates, todayKey, shieldedDates)
  return {
    completedDates,
    shieldedDates,
    currentStreak,
    bestStreak: Math.max(bestStreak, Number(local.bestStreak) || 0, Number(remote.bestStreak) || 0),
    activityStreak: Math.max(currentStreak, Number(local.activityStreak) || 0, Number(remote.activityStreak) || 0),
    bestActivityStreak: Math.max(bestStreak, Number(local.bestActivityStreak) || 0, Number(remote.bestActivityStreak) || 0),
    streakShields: Math.min(2, Math.max(0, Number(remote.streakShields ?? local.streakShields ?? 1))),
    bestScore: Math.max(Number(local.bestScore) || 0, Number(remote.bestScore) || 0),
    totalDailyWins: Math.max(completedDates.length, Number(local.totalDailyWins) || 0, Number(remote.totalDailyWins) || 0),
  }
}

export function loadDailyStreak(todayKey: string = utcDateKey()): DailyStreakState {
  const empty: DailyStreakState = {
    completedDates: [],
    shieldedDates: [],
    currentStreak: 0,
    bestStreak: 0,
    activityStreak: 0,
    bestActivityStreak: 0,
    streakShields: 1,
    bestScore: 0,
    totalDailyWins: 0,
  }
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(DAILY_STREAK_KEY) : null
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<DailyStreakState>
    return mergeDailyStreakStates(parsed, {}, todayKey)
  }
  catch {
    return empty
  }
}

export function saveDailyStreakState(next: DailyStreakState): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(DAILY_STREAK_KEY, JSON.stringify(next))
  }
  catch { /* ignore storage restrictions */ }
}

/** Streak Flame Milestone bonus multiplier (3d: +10%, 7d: +20%, 14d: +30%, 30d+: +40%). */
export function streakFlameTier(streak: number): { label: string, bonusPct: number, milestoneHit: boolean } {
  const s = Math.max(0, Math.floor(streak))
  if (s >= 30) return { label: 'Eternal Flame', bonusPct: 40, milestoneHit: s === 30 }
  if (s >= 14) return { label: 'Consul Flame', bonusPct: 30, milestoneHit: s === 14 }
  if (s >= 7) return { label: 'Blazing Streak', bonusPct: 20, milestoneHit: s === 7 }
  if (s >= 3) return { label: 'Kindled Streak', bonusPct: 10, milestoneHit: s === 3 }
  return { label: 'Spark', bonusPct: 0, milestoneHit: false }
}

/** Interpolates a rival's recorded splits at current elapsed seconds for real-time Mario-Kart-style Rival Pace HUD. */
export function interpolateGhostSplit(
  splits: ReadonlyArray<{ seconds: number, score: number, settlers: number, goldBars: number }>,
  finalRun: { durationSeconds: number, score: number },
  elapsedSeconds: number,
): { expectedScore: number, expectedSettlers: number, nextSplitSec: number | null } {
  const t = Math.max(0, elapsedSeconds)
  const points = [
    { seconds: 0, score: 0, settlers: 15 },
    ...splits.filter(s => s.seconds > 0).sort((a, b) => a.seconds - b.seconds),
    { seconds: Math.max(60, finalRun.durationSeconds || 480), score: finalRun.score, settlers: 80 },
  ]
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    if (t >= a.seconds && t <= b.seconds) {
      const span = Math.max(1, b.seconds - a.seconds)
      const frac = Math.max(0, Math.min(1, (t - a.seconds) / span))
      return {
        expectedScore: Math.round(a.score + (b.score - a.score) * frac),
        expectedSettlers: Math.round(a.settlers + (b.settlers - a.settlers) * frac),
        nextSplitSec: b.seconds,
      }
    }
  }
  return { expectedScore: finalRun.score, expectedSettlers: 80, nextSplitSec: null }
}

export function recordDailyCompletion(dateKey: string, score = 0): DailyStreakState {
  const prev = loadDailyStreak(dateKey)
  const completedDates = [...new Set([...prev.completedDates, dateKey])].sort()
  const shieldedDates = prev.shieldedDates.filter(d => d !== dateKey)
  const { currentStreak, bestStreak } = computeDailyStreak(completedDates, dateKey, shieldedDates)
  const earnedShield = !prev.completedDates.includes(dateKey) && currentStreak > 0 && currentStreak % 5 === 0
  const next: DailyStreakState = {
    completedDates,
    shieldedDates,
    currentStreak,
    bestStreak: Math.max(prev.bestStreak, bestStreak),
    activityStreak: Math.max(prev.activityStreak, currentStreak),
    bestActivityStreak: Math.max(prev.bestActivityStreak, bestStreak),
    streakShields: Math.min(2, prev.streakShields + (earnedShield ? 1 : 0)),
    bestScore: Math.max(prev.bestScore, Math.round(score)),
    totalDailyWins: completedDates.length,
  }
  saveDailyStreakState(next)
  return next
}

/** Milliseconds remaining until the next UTC midnight reset for the Daily Trial. */
export function msUntilUtcMidnight(now: Date = new Date()): number {
  const nextUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  return Math.max(0, nextUtc - now.getTime())
}

/** Formats time remaining until the next UTC Daily Trial reset as `HHh MMm SSs`. */
export function formatUtcMidnightCountdown(now: Date = new Date()): string {
  const totalSec = Math.floor(msUntilUtcMidnight(now) / 1000)
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`
}
