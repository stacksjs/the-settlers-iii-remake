import { Action } from '@stacksjs/actions'
import { removePushDevice } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Unsubscribe Push Device',
  description: 'Remove a registered Web Push or native push token for the signed-in commander',
  method: 'DELETE',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return removePushDevice(player.id, String(body.endpoint ?? body.token ?? body.tokenHash ?? ''))
    })
  },
})
