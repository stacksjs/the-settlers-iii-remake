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
      if (!room.seatOf(player.id)) throw new RoomError('You are not in this match.', 403)
      return Response.json({ ...room.snapshotFor(player.id), you: room.seatOf(player.id)!.player }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
