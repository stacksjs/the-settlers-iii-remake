import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Watch Match',
  description: 'Read a shared player perspective without joining the match',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const user = await playerOf(request)
      const room = rooms.get(String(request.getParam('code') ?? ''))
      const frame = room.watch(user.id, Number(request.getParam('player')))
      return Response.json(frame, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
