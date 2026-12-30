import { db } from '@stacksjs/database'
import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { dispatchUserPush } from '../../Engagement/PushDispatcher'
import { engagementTemplates } from '../../Engagement/Templates'

export default defineListener({
  listensTo: 'spotlight:featured',
  async handle(payload: { dateKey: string, workshopMapId: number, mapTitle: string, authorUserId: number }) {
    if (!payload?.authorUserId) return
    try {
      ensureEngagementBroadcastHub()
      const locRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [payload.authorUserId]).execute() as unknown as { locale?: string }[]
      const locale = locRows[0]?.locale === 'de' ? 'de' : 'en'
      const rendered = engagementTemplates.render('spotlight_featured', {
        mapTitle: payload.mapTitle,
      }, locale)
      await useDatabase().send({
        userId: payload.authorUserId,
        type: 'spotlight.featured',
        data: {
          title: rendered.subject,
          body: rendered.body,
          url: `/workshop?map=${payload.workshopMapId}`,
          workshopMapId: payload.workshopMapId,
        },
        idempotencyKey: `spotlight:${payload.dateKey}:${payload.workshopMapId}`,
      })
      await dispatchUserPush(payload.authorUserId, 'spotlight', {
        title: rendered.subject,
        body: rendered.body,
        url: `/workshop?map=${payload.workshopMapId}`,
        tag: `spotlight-${payload.dateKey}`,
      })
    }
    catch { /* non-fatal listener error */ }
  },
})
