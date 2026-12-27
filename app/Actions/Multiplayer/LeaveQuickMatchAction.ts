import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { quickMatchQueue } from '../../Multiplayer/Matchmaking'

export default new Action({
  name: 'Leave Quick Match',
  description: 'Leave the 1v1 ranked matchmaking queue',
  method: 'DELETE',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return quickMatchQueue.leave(player.id)
    })
  },
})
