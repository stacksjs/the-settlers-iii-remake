import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { quickMatchQueue } from '../../Multiplayer/Matchmaking'

export default new Action({
  name: 'Quick Match 1v1',
  description: 'Join or poll the 1v1 ranked Tournament Mirror matchmaking queue',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const fields = request.all() as Record<string, unknown>
      return quickMatchQueue.enqueue(player, fields.civilization)
    })
  },
})
