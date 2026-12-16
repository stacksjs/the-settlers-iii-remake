import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Restore Match',
  description: 'Restore a saved authoritative multiplayer match back into the live registry',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const room = rooms.restoreMatch(player, request.get('save'))
      return { ...room.describe(), you: room.seatOf(player.id)!.player }
    })
  },
})
