import { Action } from '@stacksjs/actions'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementTables } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'
import { RoomError } from '../../Multiplayer/Room'

export default new Action({
  name: 'Mark Inbox Item Read',
  description: 'Owner-scoped mutation marking one Royal Herald notification read',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      ensureEngagementTables()
      const player = await playerOf(request)
      const id = Number(request.getParam('id'))
      if (!Number.isInteger(id) || id < 1) throw new RoomError('Invalid notification ID.', 422)
      // Always pass authenticated userId so callers cannot mutate another user's inbox row.
      await useDatabase().markAsRead(id, player.id)
      const unread = await useDatabase().unreadCount(player.id)
      return { ok: true, id, unread }
    })
  },
})
