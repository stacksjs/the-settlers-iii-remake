import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Rematch Room',
  description: 'Open a fresh lobby with the same settings as a finished match and invite previous opponents',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const room = rooms.rematch(request.getParam('code'), player)
      return { ...room.describe(player.id), you: room.seatOf(player.id)!.player }
    })
  },
})
