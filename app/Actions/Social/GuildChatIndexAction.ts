import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { listGuildMessages } from '../../Social/Store'

export default new Action({
  name: 'List Guild Chat & Roster',
  description: 'Fetch live guild chat messages, system banners, and officer roster for the player guild',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const limit = Number(request.getParam('limit') ?? 50)
      const data = listGuildMessages(player, Number.isFinite(limit) ? limit : 50)
      return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
