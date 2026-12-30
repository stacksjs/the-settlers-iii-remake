import { db } from '@stacksjs/database'
import { defineListener } from '@stacksjs/events'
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
      const isDe = locRows[0]?.locale === 'de'
      if (payload.earnedShield) {
        await useDatabase().send({
          userId: payload.userId,
          type: 'streak.shield_earned',
          data: {
            title: isDe ? `Serien-Schild geschmiedet (${payload.streak}-Tage-Serie)!` : `Streak Shield forged (${payload.streak}-day streak)!`,
            body: isDe
              ? `Deine ${payload.streak} aufeinanderfolgenden Tages-Siege haben einen neuen Serien-Schild geschmiedet (max. 2).`
              : `Your ${payload.streak} consecutive Daily Trial victories forged a new Streak Shield (max 2 banked).`,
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
            title: isDe ? `${payload.streak}-Tage Tages-Trial-Flamme!` : `${payload.streak}-Day Daily Trial Flame!`,
            body: isDe
              ? `Du hast Tages-Trial ${payload.dateKey} (${payload.score.toLocaleString('de-DE')} Pkt., ${payload.medal.toUpperCase()}) gewonnen!`
              : `You won Daily Trial ${payload.dateKey} (${payload.score.toLocaleString('en-US')} pts, ${payload.medal.toUpperCase()} medal) for a ${payload.streak}-day streak!`,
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
