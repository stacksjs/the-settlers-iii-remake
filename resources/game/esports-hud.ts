import { DEFAULT_PLAYER_SLOTS, playerCSS } from '@stacksjs/ts-game-engine/rendering/player-colors'

export interface SpectatorSeatStat {
  player: number
  name: string
  settlers: number
  soldiers: number
  buildings: number
  gold: number
  territory: number
}

export interface EsportsLeaderSummary {
  player: number
  name: string
  color: string
  armyShare: number
  territoryShare: number
  economyScore: number
  isArmyLeader: boolean
  isGoldLeader: boolean
  isLandLeader: boolean
}

export interface EsportsComparison {
  rows: EsportsLeaderSummary[]
  totalSoldiers: number
  totalTerritory: number
}

/** Computes stacked esports broadcast tug-of-war shares and leader badges across live seats. */
export function computeEsportsComparison(stats: readonly SpectatorSeatStat[]): EsportsComparison {
  if (!stats.length) return { rows: [], totalSoldiers: 0, totalTerritory: 0 }
  const totalSoldiers = stats.reduce((sum, s) => sum + Math.max(0, s.soldiers), 0)
  const totalTerritory = stats.reduce((sum, s) => sum + Math.max(0, s.territory), 0)
  const maxArmy = Math.max(...stats.map(s => s.soldiers))
  const maxGold = Math.max(...stats.map(s => s.gold))
  const maxLand = Math.max(...stats.map(s => s.territory))
  const equalShare = Math.round(100 / stats.length)

  const rows: EsportsLeaderSummary[] = stats.map(s => ({
    player: s.player,
    name: s.name,
    color: playerCSS(DEFAULT_PLAYER_SLOTS, s.player),
    armyShare: totalSoldiers > 0 ? Math.max(4, Math.round((s.soldiers / totalSoldiers) * 100)) : equalShare,
    territoryShare: totalTerritory > 0 ? Math.max(4, Math.round((s.territory / totalTerritory) * 100)) : equalShare,
    economyScore: s.settlers * 2 + s.buildings * 10 + s.gold * 15,
    isArmyLeader: maxArmy > 0 && s.soldiers === maxArmy,
    isGoldLeader: maxGold > 0 && s.gold === maxGold,
    isLandLeader: maxLand > 0 && s.territory === maxLand,
  }))
  return { rows, totalSoldiers, totalTerritory }
}

/** Picks Team 1 or Team 2 to keep lobby teams balanced when adding AI players. */
export function recommendBalancedBotTeam(seats: readonly { team: number }[]): 1 | 2 {
  let team1 = 0
  let team2 = 0
  for (const seat of seats) {
    if (seat.team === 1) team1++
    else if (seat.team === 2) team2++
  }
  return team1 <= team2 ? 1 : 2
}
