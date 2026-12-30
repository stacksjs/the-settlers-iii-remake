import { defineListener } from '@stacksjs/events'
import { ensurePlayerEngagement, seedOptInNotificationPreferences } from '../../Engagement/Store'

export default defineListener({
  listensTo: 'user:registered',
  async handle(payload: { id?: string | number }) {
    const userId = Number(payload?.id ?? 0)
    if (!Number.isInteger(userId) || userId < 1) return
    await ensurePlayerEngagement(userId)
    await seedOptInNotificationPreferences(userId)
  },
})
