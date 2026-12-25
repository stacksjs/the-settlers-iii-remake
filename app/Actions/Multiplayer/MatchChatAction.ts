import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Read Match Chat',
  description: 'Read the recent messages for your seat',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const code = String(request.getParam('code') ?? '')
      const history = rooms.readChat(code, player.id)
      return Response.json(history, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
