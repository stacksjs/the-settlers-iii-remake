import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'List Public Matches',
  description: 'Lists open public lobbies and live spectatable matches',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      await playerOf(request)
      return { rooms: rooms.listPublicRooms() }
    })
  },
})
