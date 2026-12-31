import type { Session } from './engine'
import { wordsOf } from './engine/perception'
import type { ScoreBreakdown } from './highscore-client'

export type { HighscoreBoardResponse, HighscoreRecord, HighscoreReplayResponse, HighscoreSubmission, ScoreBreakdown, ScoreMode } from './highscore-client'
export { fetchHighscoreReplay, fetchHighscores, formatScoreDuration, readLocalHighscores, saveLocalHighscore, submitHighscore } from './highscore-client'

/**
 * Deterministic Settlers III settlement score derived strictly from live world state.
 * Matches classic breakdown categories: Settlers, Buildings, Economy/Gold, Territory, and Victory bonus.
 */
export function computeSettlementScore(session: Session, player: number, won = false): ScoreBreakdown {
  const { state, rules, context } = session
  let population = 0
  let soldiers = 0
  let priests = 0
  let liveGold = 0
  const priestProf = rules.religion?.priest
  for (const s of state.settlers.values()) {
    if (s.owner !== player) continue
    population++
    if (s.cargo === 'gold') liveGold++
    if (s.soldier) soldiers++
    else if (priestProf && s.profession === priestProf) priests++
  }
  for (const st of state.stacks.values()) {
    if (st.owner === player && st.amount > 0 && st.good === 'gold') liveGold += st.amount
  }
  if (state.ships?.length) {
    for (let i = 0; i < state.ships.length; i++) {
      const cargo = state.ships[i]!.cargo
      for (let j = 0; j < cargo.length; j++) {
        const item = cargo[j]!
        if (item.owner === player && item.good === 'gold') liveGold++
      }
    }
  }
  if (state.donkeys?.length) {
    for (let i = 0; i < state.donkeys.length; i++) {
      const d = state.donkeys[i]!
      if (d.cargo === 'gold' && (d.cargoOwner ?? d.owner) === player) liveGold++
    }
  }

  let activeBuildings = 0
  let buildingPoints = 0
  const buildingRecord = context.buildingRecord
  for (const b of state.buildings.values()) {
    if (b.owner !== player || b.phase !== 'active') continue
    activeBuildings++
    const rule = buildingRecord[b.type]
    buildingPoints += rule?.temple === 'large' || b.type === 'castle' ? 120
      : rule?.garrison || rule?.temple === 'small' ? 75
        : 45
  }

  let ownedTiles = 0
  const ownerArr = state.map.owner
  const ownerWords = wordsOf(ownerArr)
  const words = ownerWords ? ownerArr.length >> 2 : 0
  let w = 0
  const words4 = words - 3
  while (w < words4) {
    const w0 = ownerWords![w]!, w1 = ownerWords![w + 1]!, w2 = ownerWords![w + 2]!, w3 = ownerWords![w + 3]!
    if ((w0 | w1 | w2 | w3) !== 0) {
      if (w0 !== 0) {
        if ((w0 & 0xFF) === player) ownedTiles++
        if (((w0 >>> 8) & 0xFF) === player) ownedTiles++
        if (((w0 >>> 16) & 0xFF) === player) ownedTiles++
        if ((w0 >>> 24) === player) ownedTiles++
      }
      if (w1 !== 0) {
        if ((w1 & 0xFF) === player) ownedTiles++
        if (((w1 >>> 8) & 0xFF) === player) ownedTiles++
        if (((w1 >>> 16) & 0xFF) === player) ownedTiles++
        if ((w1 >>> 24) === player) ownedTiles++
      }
      if (w2 !== 0) {
        if ((w2 & 0xFF) === player) ownedTiles++
        if (((w2 >>> 8) & 0xFF) === player) ownedTiles++
        if (((w2 >>> 16) & 0xFF) === player) ownedTiles++
        if ((w2 >>> 24) === player) ownedTiles++
      }
      if (w3 !== 0) {
        if ((w3 & 0xFF) === player) ownedTiles++
        if (((w3 >>> 8) & 0xFF) === player) ownedTiles++
        if (((w3 >>> 16) & 0xFF) === player) ownedTiles++
        if ((w3 >>> 24) === player) ownedTiles++
      }
    }
    w += 4
  }
  while (w < words) {
    const ow = ownerWords![w]!
    if (ow !== 0) {
      if ((ow & 0xFF) === player) ownedTiles++
      if (((ow >>> 8) & 0xFF) === player) ownedTiles++
      if (((ow >>> 16) & 0xFF) === player) ownedTiles++
      if ((ow >>> 24) === player) ownedTiles++
    }
    w++
  }
  for (let i = words << 2; i < ownerArr.length; i++) {
    if (ownerArr[i] === player) ownedTiles++
  }

  let totalProduced = 0
  const produced = state.ledger[player]?.produced
  if (produced) {
    for (const k in produced) totalProduced += produced[k] ?? 0
  }
  const goldBars = liveGold + (produced?.gold ?? 0)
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
