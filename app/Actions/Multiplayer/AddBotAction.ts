import { Action } from '@stacksjs/actions'
import { botOptions } from '../../Multiplayer/Room'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Add AI Player',
  description: 'Add a deterministic computer AI player to a free seat in a lobby (host only)',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const options = botOptions(request.all())
      const room = rooms.addBot(String(request.getParam('code') ?? ''), player.id, options)
      return { ...room.describe(), you: room.seatOf(player.id)!.player }
    })
  },
})
