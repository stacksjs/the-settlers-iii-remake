import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { dispatchUserPush } from '../../Engagement/PushDispatcher'
import { ensureEngagementTables } from '../../Engagement/Store'

export default defineListener({
  listensTo: 'social:room-invite',
  async handle(payload: { recipientUserId: number, senderUserId: number, senderName: string, senderHandle: string, roomCode: string, note: string }) {
    ensureEngagementTables()
    ensureEngagementBroadcastHub()
    if (!payload?.recipientUserId) return
    const url = `/multiplayer?code=${encodeURIComponent(payload.roomCode)}`
    const title = `${payload.senderName} invited you to match ${payload.roomCode}`
    const body = payload.note ? payload.note : 'Join the multiplayer lobby before the horn sounds!'
    try {
      await useDatabase().send({
        userId: payload.recipientUserId,
        type: 'social.room_invite',
        data: { title, body, url, roomCode: payload.roomCode },
        idempotencyKey: `room-inv:${payload.roomCode}:${payload.senderUserId}:${payload.recipientUserId}`,
      })
      await dispatchUserPush(payload.recipientUserId, 'rivals', {
        title,
        body,
        url,
        tag: `room-inv-${payload.roomCode}`,
        priority: 'high',
      })
    }
    catch { /* non-blocking */ }
  },
})
