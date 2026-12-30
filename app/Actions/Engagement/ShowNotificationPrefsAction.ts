import { Action } from '@stacksjs/actions'
import { getUserNotificationPreferencesMatrix } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Show Notification Preferences',
  description: 'Return granular channel/category notification preferences, quiet hours, timezone, and push devices',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return getUserNotificationPreferencesMatrix(player.id)
    })
  },
})
