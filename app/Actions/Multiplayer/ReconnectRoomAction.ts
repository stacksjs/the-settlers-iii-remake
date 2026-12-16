import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Reconnect Match',
  description: 'Reconnect a seated player, resume a paused match, and serve incremental turns or a fresh snapshot',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const rawTurn = request.get('lastSeenTurn')
      const lastSeenTurn = typeof rawTurn === 'number' && Number.isInteger(rawTurn) ? rawTurn : -1
      const { payload, room } = rooms.reconnect(String(request.getParam('code') ?? ''), player.id, lastSeenTurn)
      return { ...payload, room: room.describe(), you: room.seatOf(player.id)!.player }
    })
  },
})
