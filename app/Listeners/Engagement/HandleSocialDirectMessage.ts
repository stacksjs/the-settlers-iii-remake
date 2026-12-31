import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { dispatchUserPush } from '../../Engagement/PushDispatcher'
import { ensureEngagementTables } from '../../Engagement/Store'

const lastWhisperAlert = new Map<string, number>()

export default defineListener({
  listensTo: 'social:direct-message',
  async handle(payload: { recipientUserId: number, senderUserId: number, senderName: string, senderHandle: string, messageId: number, preview: string, roomCode?: string }) {
    ensureEngagementTables()
    ensureEngagementBroadcastHub()
    if (!payload?.recipientUserId) return
    // Rate-limit whisper alerts per sender->recipient pair to at most 1 per 2 minutes
    const key = `${payload.senderUserId}:${payload.recipientUserId}`
    const now = Date.now()
    // W13: Bound in-memory cooldown map to prevent unbounded growth over months of uptime
    if (lastWhisperAlert.size > 500) {
      for (const [k, ts] of lastWhisperAlert) {
        if (now - ts >= 120_000) lastWhisperAlert.delete(k)
      }
    }
    const prev = lastWhisperAlert.get(key) ?? 0
    if (now - prev < 120_000) return
    lastWhisperAlert.set(key, now)

    const url = payload.roomCode ? `/multiplayer?code=${encodeURIComponent(payload.roomCode)}` : '/players?tab=friends'
    const title = `Whisper from ${payload.senderName}`
    const body = payload.preview || 'Sent you a message.'
    try {
      await useDatabase().send({
        userId: payload.recipientUserId,
        type: 'social.direct_message',
        data: { title, body, url, messageId: payload.messageId },
        idempotencyKey: `dm:${payload.messageId}`,
      })
      await dispatchUserPush(payload.recipientUserId, 'rivals', {
        title,
        body,
        url,
        tag: `dm-${payload.senderUserId}`,
      })
    }
    catch { /* non-blocking */ }
  },
})
