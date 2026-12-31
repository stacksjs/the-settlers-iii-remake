import { Action } from '@stacksjs/actions'
import { db } from '@stacksjs/database'
import { rankTierForElo } from '../../../resources/game/social'
import { answer } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export interface LiveSpectateMatchSummary {
  code: string
  hostName: string
  hostCivilization: string
  hostElo: number
  hostRankTier: string
  seatsFilled: number
  maxPlayers: number
  bots: number
  mapLabel: string
  modeLabel: string
  watchUrl: string
  updatedAt: string
}

export default new Action({
  name: 'List Live Spectatable Matches',
  description: 'Public spectator directory listing running matches with map sharing enabled',
  method: 'GET',
  async handle() {
    return answer(async () => {
      const liveRooms = rooms.listPublicRooms().filter(r => r.status === 'running' && r.sharing)
      const matches: LiveSpectateMatchSummary[] = liveRooms.map((r) => {
        let hostElo = 1200
        try {
          const rows = db.unsafe(
            'SELECT "elo_rating" FROM "player_profiles" WHERE LOWER("display_name") = LOWER(?) LIMIT 1',
            [r.hostName],
          ).execute() as unknown as Array<{ elo_rating?: number }>
          if (rows[0]?.elo_rating) hostElo = Number(rows[0].elo_rating)
        }
        catch { /* profile lookup optional */ }
        const setup = r.setup
        const mapLabel = setup.kind === 'workshop'
          ? setup.title
          : setup.kind === 'skirmish'
            ? `${setup.template} (${setup.size})`
            : setup.kind === 'restored'
              ? 'Restored Match'
              : 'Classic Duel'
        const modeLabel = setup.kind === 'workshop'
          ? 'Workshop'
          : setup.kind === 'skirmish'
            ? 'Skirmish'
            : 'Classic'
        return {
          code: r.code,
          hostName: r.hostName,
          hostCivilization: r.hostCivilization,
          hostElo,
          hostRankTier: rankTierForElo(hostElo),
          seatsFilled: r.seatsFilled,
          maxPlayers: r.maxPlayers,
          bots: r.bots,
          mapLabel,
          modeLabel,
          watchUrl: `/watch?room=${encodeURIComponent(r.code)}`,
          updatedAt: new Date(r.touched).toISOString(),
        }
      })
      return {
        matches,
        total: matches.length,
      }
    })
  },
})
