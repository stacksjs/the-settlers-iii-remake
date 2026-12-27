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
