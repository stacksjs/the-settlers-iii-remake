import { Action } from '@stacksjs/actions'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementTables } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'
import { RoomError } from '../../Multiplayer/Room'

export default new Action({
  name: 'Delete Inbox Notification',
  description: 'Owner-scoped deletion of a Royal Herald inbox notification',
  method: 'DELETE',
  async handle(request) {
    return answer(async () => {
      ensureEngagementTables()
      const player = await playerOf(request)
      const id = Number(request.getParam('id'))
      if (!Number.isInteger(id) || id < 1) throw new RoomError('Invalid notification ID.', 422)
      await useDatabase().deleteNotification(id, player.id)
      const unread = await useDatabase().unreadCount(player.id)
      return { ok: true, id, unread }
    })
  },
})
