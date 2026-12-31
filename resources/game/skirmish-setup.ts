import type { AIDifficulty, AIPersonality } from './engine/ai-advanced'
import type { Race } from './engine/faction-names'
import type { SkirmishDepletion, SkirmishPlayerConfig, SkirmishTreasures } from './skirmish-generator'

export interface SkirmishAdvancedRules {
  treasures: SkirmishTreasures
  depletion: SkirmishDepletion
  trails: boolean
  gatehouseDoors: boolean
  pikemanArmor: boolean
  elevationBonus: boolean
  gemWealth: boolean
  factionSiegeEffects: boolean
  spellCostIncrease: number
}

export const DEFAULT_SKIRMISH_RULES: SkirmishAdvancedRules = {
  treasures: 'off',
  depletion: 'normal',
  trails: true,
  gatehouseDoors: false,
  pikemanArmor: false,
  elevationBonus: true,
  gemWealth: true,
  factionSiegeEffects: true,
  spellCostIncrease: 25,
}

// Human starts northwest. Computer starts run southeast, northeast, southwest,
// so the fourth player shares the human's island on archipelago maps.
const TEAMS = {
  '1v1': [2],
  '1v2': [2, 2],
  '2v1': [2, 1],
  '1v3': [2, 2, 2],
  '2v2': [2, 2, 1],
  'ffa3': [2, 3],
  'ffa4': [2, 3, 4],
}

export type SkirmishTeams = keyof typeof TEAMS
export interface ComputerChoice { civilization: Race, difficulty: AIDifficulty, personality?: AIPersonality, hardcore?: boolean }

export function skirmishSeats(mode: SkirmishTeams) {
  return TEAMS[mode].map((team, index) => ({ team, index, name: team === 1 ? 'Ally' : `Rival ${index + 1}` }))
}

export function skirmishPlayers(mode: SkirmishTeams, civilization: Race, computers: ComputerChoice[], humanHardcore = false): SkirmishPlayerConfig[] {
  return [
    { name: 'You', civilization, controller: 'human', team: 1, ...(humanHardcore ? { hardcore: true } : {}) },
    ...skirmishSeats(mode).map(({ team, name, index }) => {
      const choice = computers[index]
      if (!choice) throw new RangeError(`Choose a civilization and difficulty for ${name}.`)
      return { name, team, controller: 'computer' as const, ...choice }
    }),
  ]
}
