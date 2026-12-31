import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { answer } from '../../Multiplayer/Http'
import { ensureStarterWorkshopMaps } from '../../Workshop/StarterMaps'
import { listWorkshopMaps } from '../../Workshop/Store'

export default new Action({
  name: 'List Workshop Maps',
  description: 'Browse community-created maps and custom scenarios with search, player count, and sort filters',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      await ensureStarterWorkshopMaps().catch(() => {})
      const user = await tryAuthenticateRequest(request as never).catch(() => null)
      const q = request.get('q')
      const playersRaw = request.get('players')
      const sort = request.get('sort')
      const limit = Number(request.get('limit') ?? 30)
      const players = playersRaw ? Number(playersRaw) : undefined
      return listWorkshopMaps({
        q: typeof q === 'string' ? q : undefined,
        players: players && Number.isInteger(players) ? players : undefined,
        sort: typeof sort === 'string' ? sort : undefined,
        limit: Number.isFinite(limit) ? limit : 30,
        userId: user ? Number(user.id) : null,
      })
    })
  },
})
