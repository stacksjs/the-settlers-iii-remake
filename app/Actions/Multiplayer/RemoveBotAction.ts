import { Action } from '@stacksjs/actions'
import { RoomError } from '../../Multiplayer/Room'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Remove AI Player',
  description: 'Remove an AI player seat from a lobby (host only)',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const seat = Number(request.all().player)
      if (!Number.isInteger(seat) || seat < 2 || seat > 4) throw new RoomError('Invalid AI seat.', 422)
      const room = rooms.removeBot(String(request.getParam('code') ?? ''), player.id, seat)
      return { ...room.describe(), you: room.seatOf(player.id)!.player }
    })
  },
})
