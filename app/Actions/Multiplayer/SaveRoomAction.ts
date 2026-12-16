import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Save Match',
  description: 'Export an authoritative network save envelope for an active multiplayer match',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return rooms.networkSave(String(request.getParam('code') ?? ''), player.id)
    })
  },
})
