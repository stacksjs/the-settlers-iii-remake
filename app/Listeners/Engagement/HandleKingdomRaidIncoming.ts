import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { dispatchUserPush } from '../../Engagement/PushDispatcher'
import { ensurePlayerEngagement } from '../../Engagement/Store'
import { engagementTemplates } from '../../Engagement/Templates'

export default defineListener({
  listensTo: 'kingdom:raid-incoming',
  async handle(payload: {
    defenderUserId: number
    attackerUserId: number
    attackerName: string
    kingdomName: string
    marchId: number
    minutes: number
    arrivesAt: string
  }) {
    if (!payload?.defenderUserId) return
    try {
      ensureEngagementBroadcastHub()
      const eng = await ensurePlayerEngagement(payload.defenderUserId)
      const locale = eng.locale === 'de' ? 'de' : 'en'
      const rendered = engagementTemplates.render('kingdom_raid_incoming', {
        attackerName: payload.attackerName,
        kingdomName: payload.kingdomName,
        minutes: Math.max(1, Math.round(payload.minutes)),
      }, locale)
      await useDatabase().send({
        userId: payload.defenderUserId,
        type: 'kingdom.raid_incoming',
        data: {
          title: rendered.subject,
          body: rendered.body,
          url: '/kingdom?tab=war',
          marchId: payload.marchId,
          arrivesAt: payload.arrivesAt,
          attackerName: payload.attackerName,
        },
        idempotencyKey: `raid-incoming:${payload.marchId}`,
      })

      await dispatchUserPush(
        payload.defenderUserId,
        'kingdom_raids',
        {
          title: rendered.subject,
          body: rendered.body,
          url: '/kingdom?tab=war',
          tag: `raid-${payload.marchId}`,
          priority: 'high',
        },
        { bypassQuietHours: true },
      )
    }
    catch { /* non-fatal listener error */ }
  },
})
