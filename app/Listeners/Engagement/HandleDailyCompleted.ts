import { db } from '@stacksjs/database'
import { defineListener } from '@stacksjs/events'
import { translatorFor } from '@stacksjs/i18n'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'

const MILESTONE_DAYS = new Set([3, 5, 7, 14, 30, 50, 100])

export default defineListener({
  listensTo: 'daily:completed',
  async handle(payload: { userId: number, dateKey: string, score: number, streak: number, medal: string, earnedShield: boolean }) {
    if (!payload?.userId) return
    try {
      ensureEngagementBroadcastHub()
      const locRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [payload.userId]).execute() as unknown as { locale?: string }[]
      const { t, formatNumber } = await translatorFor(locRows[0]?.locale)
      if (payload.earnedShield) {
        await useDatabase().send({
          userId: payload.userId,
          type: 'streak.shield_earned',
          data: {
            title: t('notices.streak_shield.title', { streak: payload.streak }),
            body: t('notices.streak_shield.body', { streak: payload.streak }),
            url: '/daily',
            streak: payload.streak,
          },
          idempotencyKey: `shield-earned:${payload.userId}:${payload.dateKey}`,
        })
      }
      else if (MILESTONE_DAYS.has(payload.streak)) {
        await useDatabase().send({
          userId: payload.userId,
          type: 'streak.milestone',
          data: {
            title: t('notices.streak_milestone.title', { streak: payload.streak }),
            body: t('notices.streak_milestone.body', {
              date: payload.dateKey,
              score: formatNumber(payload.score),
              medal: payload.medal.toUpperCase(),
              streak: payload.streak,
            }),
            url: '/daily',
            streak: payload.streak,
          },
          idempotencyKey: `streak-milestone:${payload.userId}:${payload.streak}`,
        })
      }
    }
    catch { /* non-fatal listener error */ }
  },
})
