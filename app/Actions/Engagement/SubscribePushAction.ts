import { Action } from '@stacksjs/actions'
import { registerPushDevice } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Subscribe Push Device',
  description: 'Register an opt-in browser Web Push (VAPID) subscription or native APNs/FCM token',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return registerPushDevice(player.id, request.all() as Record<string, unknown>)
    })
  },
})
