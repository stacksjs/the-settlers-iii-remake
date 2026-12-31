import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { dispatchUserPush } from '../../Engagement/PushDispatcher'
import { ensureEngagementTables } from '../../Engagement/Store'

export default defineListener({
  listensTo: 'social:friend-request',
  async handle(payload: { recipientUserId: number, senderUserId: number, senderName: string, senderHandle: string, friendshipId: number }) {
    ensureEngagementTables()
    ensureEngagementBroadcastHub()
    if (!payload?.recipientUserId) return
    const title = `New Ally Request from ${payload.senderName}`
    const body = `@${payload.senderHandle} wants to join your commander circle.`
    try {
      await useDatabase().send({
        userId: payload.recipientUserId,
        type: 'social.friend_request',
        data: { title, body, url: '/players?tab=friends', friendshipId: payload.friendshipId },
        idempotencyKey: `friend-req:${payload.friendshipId}`,
      })
      await dispatchUserPush(payload.recipientUserId, 'rivals', {
        title,
        body,
        url: '/players?tab=friends',
        tag: `friend-req-${payload.friendshipId}`,
      })
    }
    catch { /* non-blocking */ }
  },
})
