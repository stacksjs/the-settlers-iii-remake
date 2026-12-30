import { Action } from '@stacksjs/actions'
import { listGuildLeaderboard } from '../../Kingdom/Store'
import { answer } from '../../Multiplayer/Http'

export default new Action({
  name: 'Guild Frontier Leaderboard',
  description: 'List top alliances ranked by weekly frontier points, Guild Citadel stages, and Regional Monuments',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const limit = Number(request.get('limit') ?? 20)
      return { guilds: await listGuildLeaderboard(limit) }
    })
  },
})
