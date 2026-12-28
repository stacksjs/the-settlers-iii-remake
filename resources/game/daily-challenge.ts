import type { AIDifficulty, AIPersonality } from './engine/ai-advanced'
import { RACES, type Race } from './engine/faction-names'
import type { SkirmishArmy, SkirmishConfig, SkirmishResources, SkirmishSize, SkirmishTemplate, SkirmishVictory } from './skirmish-generator'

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
}

const DAILY_TEMPLATES: readonly SkirmishTemplate[] = ['mirror', 'oasis', 'twin-fjords', 'volcanic-ring', 'riverlands', 'highlands', 'continent']
const DAILY_VICTORIES: readonly SkirmishVictory[] = ['elimination', 'economic-gold', 'territory']
const DAILY_PERSONALITIES: readonly AIPersonality[] = ['balanced', 'rusher', 'boomer', 'mystic']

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

/** Deterministic UTC Daily Settlers III Challenge shared by every commander worldwide. */
export function dailyChallengeFor(dateOrKey: Date | string = new Date()): DailyChallenge {
  const dateKey = typeof dateOrKey === 'string' ? dateOrKey : utcDateKey(dateOrKey)
  const hash = fnv1a(`settlers-iii-daily:${dateKey}`)
  const seed = 100_000 + (hash % 899_999)
  const civIdx = hash % RACES.length
  const civilization = RACES[civIdx]!
  const rivalCiv = RACES[(civIdx + 1 + ((hash >>> 4) % 3)) % RACES.length]!
  const template = DAILY_TEMPLATES[(hash >>> 8) % DAILY_TEMPLATES.length]!
  const victory = DAILY_VICTORIES[(hash >>> 13) % DAILY_VICTORIES.length]!
  const rivalPersonality = DAILY_PERSONALITIES[(hash >>> 17) % DAILY_PERSONALITIES.length]!
  const army: SkirmishArmy = ((hash >>> 20) & 1) === 0 ? 'patrol' : 'none'
  const resources: SkirmishResources = ((hash >>> 22) % 3) === 0 ? 'high' : 'medium'
  const mapName = `Daily Challenge ${dateKey}`
  return {
    dateKey,
    title: `Daily Trial · ${dateKey}`,
    mapName,
    seed,
    civilization,
    template,
    size: 'small',
    resources,
    army,
    victory,
    rivalCiv,
    rivalDifficulty: 'normal',
    rivalPersonality,
  }
}

export function dailyChallengeConfig(challenge: DailyChallenge): SkirmishConfig {
  return {
    seed: challenge.seed,
    template: challenge.template,
    size: challenge.size,
    resources: challenge.resources,
    army: challenge.army,
    victory: challenge.victory,
    players: [
      { name: 'You', civilization: challenge.civilization, controller: 'human', team: 1 },
      { name: 'Daily Rival', civilization: challenge.rivalCiv, controller: 'computer', team: 2, difficulty: challenge.rivalDifficulty, personality: challenge.rivalPersonality },
    ],
  }
}

export type CampaignMedal = 'gold' | 'silver' | 'bronze' | null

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

export interface DailyStreakState {
  completedDates: string[]
  currentStreak: number
  bestStreak: number
  bestScore: number
}

const DAILY_STREAK_KEY = 'settlers-daily-streak-v1'

function previousUtcDateKey(dateKey: string): string {
  const parts = dateKey.split('-').map(Number)
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return ''
  const dt = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!))
  dt.setUTCDate(dt.getUTCDate() - 1)
  return utcDateKey(dt)
}

/** Computes current and best consecutive UTC Daily Trial streaks from a list of `YYYY-MM-DD` keys. */
export function computeDailyStreak(dates: readonly string[], todayKey: string = utcDateKey()): { currentStreak: number, bestStreak: number } {
  const unique = [...new Set(dates.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort()
  if (!unique.length) return { currentStreak: 0, bestStreak: 0 }
  const set = new Set(unique)
  let best = 0
  for (const d of unique) {
    if (!set.has(previousUtcDateKey(d))) {
      let run = 1
      let cursor = d
      while (true) {
        const parts = cursor.split('-').map(Number)
        const dt = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!))
        dt.setUTCDate(dt.getUTCDate() + 1)
        const next = utcDateKey(dt)
        if (!set.has(next)) break
        run++
        cursor = next
      }
      if (run > best) best = run
    }
  }
  // Current streak counts backward from today (or yesterday if today isn't done yet).
  let current = 0
  let cur = set.has(todayKey) ? todayKey : previousUtcDateKey(todayKey)
  while (cur && set.has(cur)) {
    current++
    cur = previousUtcDateKey(cur)
  }
  return { currentStreak: current, bestStreak: Math.max(best, current) }
}

export function loadDailyStreak(todayKey: string = utcDateKey()): DailyStreakState {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(DAILY_STREAK_KEY) : null
    if (!raw) return { completedDates: [], currentStreak: 0, bestStreak: 0, bestScore: 0 }
    const parsed = JSON.parse(raw) as Partial<DailyStreakState>
    const completedDates = Array.isArray(parsed.completedDates) ? parsed.completedDates.filter((d): d is string => typeof d === 'string') : []
    const { currentStreak, bestStreak } = computeDailyStreak(completedDates, todayKey)
    return {
      completedDates,
      currentStreak,
      bestStreak: Math.max(bestStreak, Number(parsed.bestStreak) || 0),
      bestScore: Number(parsed.bestScore) || 0,
    }
  }
  catch {
    return { completedDates: [], currentStreak: 0, bestStreak: 0, bestScore: 0 }
  }
}

export function recordDailyCompletion(dateKey: string, score = 0): DailyStreakState {
  const prev = loadDailyStreak(dateKey)
  const completedDates = [...new Set([...prev.completedDates, dateKey])].sort()
  const { currentStreak, bestStreak } = computeDailyStreak(completedDates, dateKey)
  const next: DailyStreakState = {
    completedDates,
    currentStreak,
    bestStreak: Math.max(prev.bestStreak, bestStreak),
    bestScore: Math.max(prev.bestScore, Math.round(score)),
  }
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(DAILY_STREAK_KEY, JSON.stringify(next))
  }
  catch { /* ignore storage restrictions */ }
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
