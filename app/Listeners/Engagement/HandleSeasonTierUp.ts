import { db } from '@stacksjs/database'
import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { engagementTemplates } from '../../Engagement/Templates'

export default defineListener({
  listensTo: 'season:tier-up',
  async handle(payload: { userId: number, seasonKey: string, seasonName: string, tier: number, rewardLabel: string }) {
    if (!payload?.userId) return
    try {
      ensureEngagementBroadcastHub()
      const locRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [payload.userId]).execute() as unknown as { locale?: string }[]
      const locale = locRows[0]?.locale === 'de' ? 'de' : 'en'
      const rendered = engagementTemplates.render('season_tier_up', {
        tier: payload.tier,
        seasonName: payload.seasonName,
        rewardLabel: payload.rewardLabel,
      }, locale)
      await useDatabase().send({
        userId: payload.userId,
        type: 'season.tier_up',
        data: {
          title: rendered.subject,
          body: rendered.body,
          url: '/daily#season',
          tier: payload.tier,
        },
        idempotencyKey: `season-tier:${payload.userId}:${payload.seasonKey}:${payload.tier}`,
      })
    }
    catch { /* non-fatal listener error */ }
  },
})
