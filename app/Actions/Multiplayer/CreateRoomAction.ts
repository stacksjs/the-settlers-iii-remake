import { Action } from '@stacksjs/actions'
import { roomOptions, RoomError } from '../../Multiplayer/Room'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Create Match',
  description: 'Host an online match and take the first seat',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const fields = request.all()
      const seed = fields.seed
      if (seed !== undefined && typeof seed !== 'number') throw new RoomError('Invalid map seed.', 422)
      const options = roomOptions(fields)
      const room = rooms.create(player, seed, options)
      return { ...room.describe(player.id), you: room.seatOf(player.id)!.player }
    })
  },
})
