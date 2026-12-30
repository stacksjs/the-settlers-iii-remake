import { sendUserPush, type UserPushPayload } from '../Engagement/PushDispatcher'
import { Job } from '@stacksjs/queue'

export default new Job({
  name: 'SendPushNoticeJob',
  description: 'Queued multi-driver push notification fan-out (Web Push VAPID, APNs, FCM) with quiet-hours & dead-token pruning',
  queue: 'push',
  tries: 3,
  backoff: [15, 60, 300],
  async handle(payload: { userId: number, category: string, notification: UserPushPayload, bypassQuietHours?: boolean }) {
    if (!payload?.userId || !payload?.notification) return { attempted: 0, delivered: 0, pruned: 0 }
    return sendUserPush(payload.userId, payload.category || 'rivals', payload.notification, {
      bypassQuietHours: Boolean(payload.bypassQuietHours),
    })
  },
})
