import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { answer } from '../../Multiplayer/Http'
import { listPublicPlayers } from '../../Social/Store'

export default new Action({
  name: 'List Public Players',
  description: 'Search and browse public Settlers III commander profiles',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const user = await tryAuthenticateRequest(request as never).catch(() => null)
      const q = request.get('q')
      const civ = request.get('civ')
      const guild = request.get('guild')
      const sort = request.get('sort')
      const limit = Number(request.get('limit') ?? 36)
      return listPublicPlayers({
        q: typeof q === 'string' ? q : undefined,
        civ: typeof civ === 'string' ? civ : undefined,
        guild: typeof guild === 'string' ? guild : undefined,
        sort: typeof sort === 'string' ? sort : undefined,
        limit: Number.isFinite(limit) ? limit : 36,
        viewerId: user ? Number(user.id) : null,
      })
    })
  },
})
