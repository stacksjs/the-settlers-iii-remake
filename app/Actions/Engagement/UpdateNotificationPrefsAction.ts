import { Action } from '@stacksjs/actions'
import { updateUserNotificationPreferences } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Update Notification Preferences',
  description: 'Atomically update opt-in notification preferences, quiet hours, timezone, and locale',
  method: 'PUT',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return updateUserNotificationPreferences(player.id, request.all() as Record<string, unknown>)
    })
  },
})
