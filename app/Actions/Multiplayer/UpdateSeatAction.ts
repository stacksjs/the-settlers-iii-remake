import { Action } from '@stacksjs/actions'
import { seatOptions } from '../../Multiplayer/Room'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Update Seat',
  description: 'Choose a civilization and team for your own seat in a lobby',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const options = seatOptions(request.all())
      const room = rooms.updateSeat(String(request.getParam('code') ?? ''), player.id, options)
      return { ...room.describe(player.id), you: room.seatOf(player.id)!.player }
    })
  },
})
