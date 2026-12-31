import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { answer } from '../../Multiplayer/Http'
import { RoomError } from '../../Multiplayer/Room'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Public Watch Match',
  description: 'Read a shared player perspective of a public match without requiring login',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const user = await tryAuthenticateRequest(request as never).catch(() => null)
      const room = rooms.get(String(request.getParam('code') ?? ''))
      if (!room.isPublic) throw new RoomError('Private matches cannot be spectated.', 403)
      const viewerId = user ? Number(user.id) : 0
      const frame = room.watch(viewerId, Number(request.getParam('player')))
      return Response.json(frame, { headers: { 'Cache-Control': 'no-store' } })
    })
  },
})
