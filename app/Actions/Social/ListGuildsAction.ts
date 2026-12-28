import { Action } from '@stacksjs/actions'
import { answer } from '../../Multiplayer/Http'
import { listGuildStandings } from '../../Social/Store'

export default new Action({
  name: 'List Public Guilds',
  description: 'Return competitive Settlers III guild leaderboard standings aggregated by [TAG]',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const limit = Number(request.get('limit') ?? 20)
      return {
        guilds: listGuildStandings(Number.isFinite(limit) ? limit : 20),
      }
    })
  },
})
