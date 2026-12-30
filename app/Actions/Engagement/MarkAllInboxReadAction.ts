import { Action } from '@stacksjs/actions'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementTables } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Mark All Inbox Read',
  description: 'Mark every Royal Herald inbox notification as read for the signed-in commander',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      ensureEngagementTables()
      const player = await playerOf(request)
      await useDatabase().markAllAsRead(player.id)
      return { ok: true, unread: 0 }
    })
  },
})
