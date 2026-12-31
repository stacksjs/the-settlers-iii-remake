import { db } from '@stacksjs/database'
import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { postGuildRallyWebhook } from '../../Engagement/CommunityWebhooks'
import { dispatchUserPush } from '../../Engagement/PushDispatcher'
import { ensureEngagementTables } from '../../Engagement/Store'
import { engagementTemplates } from '../../Engagement/Templates'
import { normalizeLocale } from '../../Mail/WinBackMail'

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
        const locale = normalizeLocale(locRows[0]?.locale)
        const rendered = engagementTemplates.render('guild_rally_forming', {
          leaderName: payload.leaderName,
          guildTag: payload.guildTag,
          targetName: payload.targetName,
          minutes: 10,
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

    // Also deliver to the guild's optional configured Discord/Slack Rally Horn webhook
    try {
      const citRows = await db.unsafe(
        'SELECT "webhook_url" FROM "guild_citadels" WHERE "guild_tag" = ? LIMIT 1',
        [payload.guildTag.toUpperCase()],
      ).execute() as unknown as { webhook_url?: string }[]
      const hookUrl = String(citRows?.[0]?.webhook_url || '').trim()
      if (hookUrl) {
        await postGuildRallyWebhook(hookUrl, {
          guildTag: payload.guildTag,
          leaderName: payload.leaderName,
          targetName: payload.targetName,
          rallyMinutes: 10,
        })
      }
    }
    catch { /* webhook delivery is non-fatal */ }
  },
})
