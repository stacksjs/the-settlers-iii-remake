import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Disconnect Match',
  description: 'Pause an active match safely when a seated player disconnects or backgrounds the app',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const room = rooms.disconnect(String(request.getParam('code') ?? ''), player.id)
      return { ...room.describe(), you: room.seatOf(player.id)!.player }
    })
  },
})
