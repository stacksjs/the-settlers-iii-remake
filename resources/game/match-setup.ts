import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { SkirmishArmy, SkirmishFog, SkirmishResources, SkirmishSize, SkirmishTemplate, SkirmishVictory } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

export type MatchSetup = { kind: 'duel' } | { kind: 'restored' } | { kind: 'workshop', mapId: number, title: string } | {
  kind: 'skirmish'
  template: SkirmishTemplate
  size: SkirmishSize
  resources: SkirmishResources
  army: SkirmishArmy
  victory: SkirmishVictory
  fog?: SkirmishFog
}

export const CIVILIZATIONS: Record<Race, string> = { roman: 'Romans', egyptian: 'Egyptians', asian: 'Asians', amazon: 'Amazons' }
const LANDSCAPES: Record<SkirmishTemplate, string> = {
  continent: 'Continent',
  archipelago: 'Archipelago',
  riverlands: 'Riverlands',
  highlands: 'Highlands',
  mirror: 'Tournament Mirror',
  oasis: 'Desert Oasis',
  'twin-fjords': 'Twin Fjords',
  'volcanic-ring': 'Volcanic Ring',
  'king-of-the-hill': 'King of the Hill',
}
const SIZE = { small: 96, medium: 128, large: 160 }
const VICTORY: Record<SkirmishVictory, string> = {
  elimination: 'Capture enemy forts',
  'economic-gold': 'Store 20 gold bars or capture enemy forts',
  territory: 'Control 35% of the map or capture enemy forts',
  'timed-score': 'Highest score at 30 min or capture enemy forts',
  'temple-supremacy': 'Reach 150 divine manna or capture enemy forts',
}
const FOG: Record<SkirmishFog, string> = {
  shroud: 'Classic shroud',
  explored: 'Explored map',
  revealed: 'Full vision',
}

export function matchSummary(setup: MatchSetup): string {
  if (setup.kind === 'duel') return 'Classic duel · 128 × 128 · 6 soldiers each · Capture enemy forts'
  if (setup.kind === 'restored') return 'Restored skirmish'
  if (setup.kind === 'workshop') return `Workshop Map · ${setup.title}`
  const size = SIZE[setup.size]
  const army = setup.army === 'patrol' ? '7 soldiers each' : 'Workers only'
  const fogText = setup.fog && setup.fog !== 'shroud' ? ` · ${FOG[setup.fog]}` : ''
  return `${LANDSCAPES[setup.template]} · ${size} × ${size} · ${setup.resources} resources · ${army}${fogText} · ${VICTORY[setup.victory]}`
}

/** Generated skirmishes assign corners in player order. The duel uses a west/east pair. */
export function castlePosition(duel: boolean, player: number): string {
  const positions = duel ? ['West', 'East'] : ['Northwest', 'Southeast', 'Northeast', 'Southwest']
  return positions[player - 1] ?? 'Home'
}
