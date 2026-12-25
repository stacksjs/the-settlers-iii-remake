import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { RoomError } from '../../Multiplayer/Room'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Match Snapshot',
  description: 'The signed-in seat’s current observation for joining or recovery',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const room = rooms.get(String(request.getParam('code') ?? ''))
      const seat = room.seatOf(player.id)
      if (!seat) throw new RoomError('You are not in this match.', 403)
      return Response.json({ ...room.snapshotFor(player.id), you: seat.player }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
