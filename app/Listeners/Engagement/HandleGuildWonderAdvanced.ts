import { db } from '@stacksjs/database'
import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { engagementTemplates } from '../../Engagement/Templates'

export default defineListener({
  listensTo: 'guild:wonder-advanced',
  async handle(payload: { guildTag: string, wonderName: string, stage: number, memberUserIds: number[] }) {
    if (!payload?.memberUserIds?.length) return
    ensureEngagementBroadcastHub()
    for (const userId of payload.memberUserIds) {
      try {
        const locRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as { locale?: string }[]
        const locale = locRows[0]?.locale === 'de' ? 'de' : 'en'
        const rendered = engagementTemplates.render('guild_wonder_stage', {
          guildTag: payload.guildTag,
          wonderName: payload.wonderName,
          stage: payload.stage,
        }, locale)
        await useDatabase().send({
          userId,
          type: 'guild.wonder_stage',
          data: { title: rendered.subject, body: rendered.body, url: '/kingdom?tab=wonder', guildTag: payload.guildTag, stage: payload.stage },
          idempotencyKey: `guild-wonder:${payload.guildTag}:${payload.stage}:${userId}`,
        })
      }
      catch { /* non-fatal */ }
    }
  },
})
