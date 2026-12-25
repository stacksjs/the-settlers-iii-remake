import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Send Match Message',
  description: 'Send a message to the match or your starting team',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const code = String(request.getParam('code') ?? '')
      const history = rooms.postChat(code, player.id, request.get('audience'), request.get('text'))
      return Response.json(history, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
