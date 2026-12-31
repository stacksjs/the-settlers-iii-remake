import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'

/**
 * Above-the-fold interactive Royal Herald onboarding state machine for the
 * marketing homepage guest settlement demo across all four civilizations.
 */

export interface HomeDemoAdvisor {
  civ: Race
  name: string
  title: string
  settlementTitle: string
  portrait: string
  shortLabel: string
  greeting: string
}

export const HOME_DEMO_ADVISORS: Record<Race, HomeDemoAdvisor> = {
  roman: {
    civ: 'roman',
    name: 'Marcus Aurelius',
    title: 'Chief Roman Architect',
    settlementTitle: 'Roman Settlement',
    portrait: '/images/advisors/roman-herald.webp',
    shortLabel: 'Romans',
    greeting: 'Welcome, Governor!',
  },
  egyptian: {
    civ: 'egyptian',
    name: 'Imhotep',
    title: 'Royal Scribe of the Nile',
    settlementTitle: 'Egyptian Settlement',
    portrait: '/images/advisors/egyptian-herald.webp',
    shortLabel: 'Egyptians',
    greeting: 'May Horus light our shores!',
  },
  asian: {
    civ: 'asian',
    name: 'Master Shen',
    title: 'Imperial Strategist',
    settlementTitle: 'Asian Settlement',
    portrait: '/images/advisors/asian-herald.webp',
    shortLabel: 'Asians',
    greeting: 'Peace and balance, Commander!',
  },
  amazon: {
    civ: 'amazon',
    name: 'Lyra',
    title: 'Highland Pathfinder',
    settlementTitle: 'Amazon Settlement',
    portrait: '/images/advisors/amazon-herald.webp',
    shortLabel: 'Amazons',
    greeting: 'Well met under the canopy!',
  },
}

export function homeAdvisorForCiv(civ?: string | null): HomeDemoAdvisor {
  if (civ === 'egyptian' || civ === 'asian' || civ === 'amazon') return HOME_DEMO_ADVISORS[civ]
  return HOME_DEMO_ADVISORS.roman
}

export interface HomeOnboardingStep {
  id: 'woodcutter' | 'sawmill' | 'small-residence' | 'thrive'
  number: number
  title: string
  subtitle: string
  actionLabel: string
  toolId: 'woodcutter' | 'sawmill' | 'small-residence' | null
  speedBoost?: number
}

export interface HomeDemoProgressInput {
  hasWoodcutter: boolean
  hasSawmill: boolean
  hasResidence: boolean
  speed: number
  buildings: number
}

export interface HomeOnboardingState {
  steps: readonly (HomeOnboardingStep & { done: boolean })[]
  completedCount: number
  totalCount: number
  percent: number
  recommendedIndex: number
  allComplete: boolean
}

export const HOME_ONBOARDING_STEPS: readonly HomeOnboardingStep[] = Object.freeze([
  {
    id: 'woodcutter',
    number: 1,
    title: 'Fell your first timber',
    subtitle: 'Welcome, Governor! Pick Woodcutter and click the meadow (or press Enter) so your axe-bearer begins felling oak trees.',
    actionLabel: 'Select Woodcutter',
    toolId: 'woodcutter',
  },
  {
    id: 'sawmill',
    number: 2,
    title: 'Saw logs into planks',
    subtitle: 'Diggers are leveling the plot! Now raise a Sawmill nearby so carriers haul felled logs across the grass into fresh planks.',
    actionLabel: 'Select Sawmill',
    toolId: 'sawmill',
  },
  {
    id: 'small-residence',
    number: 3,
    title: 'Welcome new settlers',
    subtitle: 'Timber is moving! Place a Residence so more carriers, diggers, and builders join your growing settlement.',
    actionLabel: 'Select Residence',
    toolId: 'small-residence',
  },
  {
    id: 'thrive',
    number: 4,
    title: 'Watch the economy come alive',
    subtitle: 'Splendid work! Boost speed to 4x to watch every carrier haul real planks, or claim a free account for all 4 civilizations and 73 campaigns.',
    actionLabel: 'Boost to 4x Speed',
    toolId: null,
    speedBoost: 4,
  },
])

/** Purely evaluates completion status and the next recommended tutorial step for the homepage demo. */
export function evaluateHomeOnboarding(input: HomeDemoProgressInput): HomeOnboardingState {
  const doneMap: Record<HomeOnboardingStep['id'], boolean> = {
    woodcutter: input.hasWoodcutter,
    sawmill: input.hasSawmill,
    'small-residence': input.hasResidence,
    thrive: input.hasWoodcutter && input.hasSawmill && input.hasResidence && (input.speed >= 2 || input.buildings >= 4),
  }
  const steps = HOME_ONBOARDING_STEPS.map(step => ({ ...step, done: doneMap[step.id] }))
  const completedCount = steps.filter(s => s.done).length
  const totalCount = steps.length
  const percent = Math.round((completedCount / totalCount) * 100)
  const firstOpen = steps.findIndex(s => !s.done)
  const recommendedIndex = firstOpen === -1 ? totalCount - 1 : firstOpen
  return {
    steps,
    completedCount,
    totalCount,
    percent,
    recommendedIndex,
    allComplete: completedCount === totalCount,
  }
}
