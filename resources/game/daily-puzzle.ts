import type { AIDifficulty, AIPersonality } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { RACES, type Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import { utcDateKey } from './daily-challenge'
import type { SkirmishArmy, SkirmishConfig, SkirmishResources, SkirmishTemplate, SkirmishVictory } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

export type DailyPuzzleArchetype = 'holdout-siege' | 'broken-supply-rescue' | 'miracle-ambush' | 'gold-sprint'
export type PuzzleMedal = 'gold' | 'silver' | 'bronze'

export interface DailyPuzzleSpec {
  archetype: DailyPuzzleArchetype
  title: string
  tagline: string
  objectiveSummary: string
  template: SkirmishTemplate
  resources: SkirmishResources
  army: SkirmishArmy
  victory: SkirmishVictory
  rivalPersonality: AIPersonality
  rivalDifficulty: AIDifficulty
  goldParSeconds: number
  silverParSeconds: number
}

export const DAILY_PUZZLE_SPECS: Readonly<Record<DailyPuzzleArchetype, DailyPuzzleSpec>> = Object.freeze({
  'holdout-siege': {
    archetype: 'holdout-siege',
    title: 'Holdout Siege',
    tagline: 'Break the besieging vanguard and capture the forward tower before the 5-minute bell.',
    objectiveSummary: 'Eliminate the rival garrison on a tight volcanic ring with full starting forces.',
    template: 'volcanic-ring',
    resources: 'high',
    army: 'patrol',
    victory: 'elimination',
    rivalPersonality: 'rusher',
    rivalDifficulty: 'normal',
    goldParSeconds: 300,
    silverParSeconds: 480,
  },
  'broken-supply-rescue': {
    archetype: 'broken-supply-rescue',
    title: 'Broken Supply Rescue',
    tagline: 'Restore severed timber and stone chains and claim the central river crossing.',
    objectiveSummary: 'Stabilize a lean economy and win Territory Supremacy in record time.',
    template: 'riverlands',
    resources: 'low',
    army: 'patrol',
    victory: 'territory',
    rivalPersonality: 'balanced',
    rivalDifficulty: 'normal',
    goldParSeconds: 300,
    silverParSeconds: 480,
  },
  'miracle-ambush': {
    archetype: 'miracle-ambush',
    title: 'Miracle Ambush',
    tagline: 'Channel swift divine offerings and seize Temple Supremacy across the twin fjords.',
    objectiveSummary: 'Consecrate temples rapidly and outpace the rival mystic.',
    template: 'twin-fjords',
    resources: 'medium',
    army: 'patrol',
    victory: 'temple-supremacy',
    rivalPersonality: 'mystic',
    rivalDifficulty: 'normal',
    goldParSeconds: 300,
    silverParSeconds: 480,
  },
  'gold-sprint': {
    archetype: 'gold-sprint',
    title: 'Gold Sprint',
    tagline: 'Claim the desert gold veins and smelt an imperial treasury before your rival.',
    objectiveSummary: 'Rush gold production on a compact oasis map for Economic Gold Victory.',
    template: 'oasis',
    resources: 'high',
    army: 'none',
    victory: 'economic-gold',
    rivalPersonality: 'boomer',
    rivalDifficulty: 'normal',
    goldParSeconds: 300,
    silverParSeconds: 480,
  },
})

export const DAILY_PUZZLE_ARCHETYPES: readonly DailyPuzzleArchetype[] = [
  'holdout-siege',
  'broken-supply-rescue',
  'miracle-ambush',
  'gold-sprint',
]

export interface DailyPuzzle extends DailyPuzzleSpec {
  dateKey: string
  seed: number
  civilization: Race
  rivalCiv: Race
  mapName: string
  rewardRenown: number
  rewardHasteMinutes: number
}

function fnv1a(input: string): number {
  let hash = 0x811C9DC5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/** Deterministic daily 5-minute tactical puzzle for a UTC date key (`YYYY-MM-DD`). */
export function dailyPuzzleFor(dateKey: string = utcDateKey()): DailyPuzzle {
  const cleanKey = /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : utcDateKey()
  const h1 = fnv1a(`settlers-iii-puzzle-v1:${cleanKey}`)
  const h2 = fnv1a(`settlers-iii-puzzle-civ:${cleanKey}`)
  const archetype = DAILY_PUZZLE_ARCHETYPES[h1 % DAILY_PUZZLE_ARCHETYPES.length]!
  const spec = DAILY_PUZZLE_SPECS[archetype]
  const civIdx = h2 % RACES.length
  const rivalIdx = (civIdx + 1 + ((h2 >>> 4) % (RACES.length - 1))) % RACES.length
  const civilization = RACES[civIdx]!
  const rivalCiv = RACES[rivalIdx]!
  const seed = ((h1 ^ (h2 << 1)) >>> 0) || 7771337
  return {
    ...spec,
    dateKey: cleanKey,
    seed,
    civilization,
    rivalCiv,
    mapName: `Daily Puzzle ${cleanKey}: ${spec.title}`,
    rewardRenown: 40,
    rewardHasteMinutes: 10,
  }
}

export function puzzleMedalFor(durationSeconds: number, puzzle: Pick<DailyPuzzleSpec, 'goldParSeconds' | 'silverParSeconds'>): PuzzleMedal {
  const sec = Math.max(1, Math.round(durationSeconds))
  if (sec <= puzzle.goldParSeconds) return 'gold'
  if (sec <= puzzle.silverParSeconds) return 'silver'
  return 'bronze'
}

export function dailyPuzzleConfig(puzzle: DailyPuzzle): SkirmishConfig {
  return {
    seed: puzzle.seed,
    template: puzzle.template,
    size: 'small',
    resources: puzzle.resources,
    army: puzzle.army,
    victory: puzzle.victory,
    timeLimitMinutes: 10,
    players: [
      { name: 'Commander', civilization: puzzle.civilization, team: 1, controller: 'human' },
      {
        name: 'Puzzle Garrison',
        civilization: puzzle.rivalCiv,
        team: 2,
        controller: 'computer',
        difficulty: puzzle.rivalDifficulty,
        personality: puzzle.rivalPersonality,
      },
    ],
  }
}
