import type { Session } from './engine'
import { statistics } from './engine/statistics'
import type { ScoreBreakdown } from './highscore-client'

export type { HighscoreBoardResponse, HighscoreRecord, HighscoreReplayResponse, HighscoreSubmission, ScoreBreakdown, ScoreMode } from './highscore-client'
export { fetchHighscoreReplay, fetchHighscores, formatScoreDuration, readLocalHighscores, saveLocalHighscore, submitHighscore } from './highscore-client'

/**
 * Deterministic Settlers III settlement score derived strictly from live world state.
 * Matches classic breakdown categories: Settlers, Buildings, Economy/Gold, Territory, and Victory bonus.
 */
export function computeSettlementScore(session: Session, player: number, won = false): ScoreBreakdown {
  const { state, rules } = session
  const stats = statistics(session, player)
  let population = 0
  let soldiers = 0
  let priests = 0
  const priestProf = rules.religion?.priest
  for (const s of state.settlers.values()) {
    if (s.owner !== player) continue
    population++
    if (s.soldier) soldiers++
    else if (priestProf && s.profession === priestProf) priests++
  }

  let activeBuildings = 0
  let buildingPoints = 0
  for (const b of state.buildings.values()) {
    if (b.owner !== player || b.phase !== 'active') continue
    activeBuildings++
    const rule = session.context.building.get(b.type)
    buildingPoints += rule?.temple === 'large' || b.type === 'castle' ? 120
      : rule?.garrison || rule?.temple === 'small' ? 75
        : 45
  }

  let ownedTiles = 0
  const ownerArr = state.map.owner
  for (let i = 0; i < ownerArr.length; i++) {
    if (ownerArr[i] === player) ownedTiles++
  }

  let totalProduced = 0
  for (const n of Object.values(stats.produced)) totalProduced += n ?? 0
  const goldBars = (stats.total.gold ?? 0) + (stats.produced.gold ?? 0)
  const manna = state.players[player - 1]?.religion?.manna ?? 0

  const settlers = population * 12 + soldiers * 18 + priests * 40
  const buildings = buildingPoints
  const economy = totalProduced * 3 + goldBars * 65 + manna * 15
  const territory = ownedTiles
  const durationSeconds = Math.max(0, Math.floor(state.tick / Math.max(1, rules.tickRate)))
  // Reward decisive victories and brisk completion times without punishing thorough builders.
  const speedBonus = won ? Math.max(0, Math.round(1800 - Math.min(1800, durationSeconds / 2))) : 0
  const victoryBonus = won ? 2500 + speedBonus : 0
  const total = Math.max(0, Math.min(999_999, settlers + buildings + economy + territory + victoryBonus))

  return {
    total,
    settlers,
    buildings,
    economy,
    territory,
    victoryBonus,
    population,
    activeBuildings,
    ownedTiles,
    goldBars,
    soldiers,
    durationSeconds,
  }
}
