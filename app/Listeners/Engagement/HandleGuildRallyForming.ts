import { db } from '@stacksjs/database'
import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { dispatchUserPush } from '../../Engagement/PushDispatcher'
import { ensureEngagementTables } from '../../Engagement/Store'
import { engagementTemplates } from '../../Engagement/Templates'

export default defineListener({
  listensTo: 'guild:rally-forming',
  async handle(payload: { guildTag: string, leaderUserId: number, leaderName: string, targetName: string, marchId: number, memberUserIds: number[] }) {
    ensureEngagementTables()
    ensureEngagementBroadcastHub()
    const recipients = (payload.memberUserIds ?? []).filter(uid => uid > 0 && uid !== payload.leaderUserId)
    if (!recipients.length) return

    for (const uid of recipients.slice(0, 100)) {
      try {
        const locRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [uid]).execute() as unknown as { locale?: string }[]
        const locale = locRows[0]?.locale === 'de' ? 'de' : 'en'
        const rendered = engagementTemplates.render('guild_rally_forming', {
          leaderName: payload.leaderName,
          guildTag: payload.guildTag,
          targetName: payload.targetName,
        }, locale)
        await useDatabase().send({
          userId: uid,
          type: 'guild.rally_forming',
          data: {
            title: rendered.subject,
            body: rendered.body,
            url: '/kingdom?tab=war',
            marchId: payload.marchId,
          },
          idempotencyKey: `guild-rally:${payload.marchId}:${uid}`,
        })
        await dispatchUserPush(uid, 'guild_rallies', {
          title: rendered.subject,
          body: rendered.body,
          url: '/kingdom?tab=war',
          tag: `guild-rally-${payload.marchId}`,
          priority: 'high',
        })
      }
      catch { /* continue notifying other guildmates */ }
    }
  },
})
