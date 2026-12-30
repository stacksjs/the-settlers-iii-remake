import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { answer } from '../../Multiplayer/Http'
import { listHighscores } from '../../Highscores/Store'

export default new Action({
  name: 'List Highscores',
  description: 'Fetch the ranked Hall of Fame leaderboard and campaign chapter speedruns',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const user = await tryAuthenticateRequest(request as never).catch(() => null)
      const mode = request.get('mode')
      const civilization = request.get('civilization')
      const campaignSlot = request.get('campaignSlot')
      const mapName = request.get('mapName')
      const outcome = request.get('outcome')
      const sort = request.get('sort')
      const limit = Number(request.get('limit') ?? 50)
      return listHighscores({
        mode: typeof mode === 'string' ? mode : undefined,
        civilization: typeof civilization === 'string' ? civilization : undefined,
        campaignSlot: typeof campaignSlot === 'string' ? campaignSlot : undefined,
        mapName: typeof mapName === 'string' ? mapName : undefined,
        outcome: typeof outcome === 'string' ? outcome : undefined,
        sort: typeof sort === 'string' ? sort : undefined,
        limit: Number.isFinite(limit) ? limit : 50,
        userId: user ? Number(user.id) : null,
      })
    })
  },
})
