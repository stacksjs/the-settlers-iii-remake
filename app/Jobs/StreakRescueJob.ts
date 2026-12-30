import { db, mutationCount } from '@stacksjs/database'
import { filterChannelsByPreferences, useDatabase } from '@stacksjs/notifications'
import { Job } from '@stacksjs/queue'
import { dailyChallengeFor, msUntilUtcMidnight, previousUtcDateKey, utcDateKey } from '../../resources/game/daily-challenge'
import { ensureEngagementBroadcastHub } from '../Engagement/BroadcastHub'
import { dispatchUserPush } from '../Engagement/PushDispatcher'
import { isInPlayerQuietHours } from '../Engagement/Sequences'
import { ensureEngagementTables } from '../Engagement/Store'
import { engagementTemplates } from '../Engagement/Templates'
import { sendStreakRescueEmail } from '../Mail/StreakRescueMail'

interface AtRiskRow {
  user_id: number
  current_streak: number
  last_completed_date: string
  last_streak_rescue_date: string
  timezone: string
  locale: string
  quiet_hours_start: string
  quiet_hours_end: string
}

export default new Job({
  name: 'StreakRescueJob',
  description: 'Hourly quiet-hours-respecting streak rescue alert (at most once per UTC day) for players with an active streak >= 2',
  queue: 'default',
  tries: 3,
  backoff: [60, 300, 900],
  async handle(payload?: { nowIso?: string }) {
    ensureEngagementTables()
    ensureEngagementBroadcastHub()
    const now = payload?.nowIso ? new Date(payload.nowIso) : new Date()
    const todayKey = utcDateKey(now)
    const yesterdayKey = previousUtcDateKey(todayKey)
    const msLeft = msUntilUtcMidnight(now)
    const hoursLeft = Math.max(1, Math.ceil(msLeft / 3_600_000))
    if (hoursLeft > 6) return { skipped: 'too-early', hoursLeft, alerted: 0 }

    const today = dailyChallengeFor(todayKey)
    // Only alert truly active streaks whose last win was yesterday and who haven't been alerted today
    const rows = await db.unsafe(
      `SELECT "user_id", "current_streak", "last_completed_date", COALESCE("last_streak_rescue_date", '') AS "last_streak_rescue_date",
              "timezone", "locale", "quiet_hours_start", "quiet_hours_end"
       FROM "player_engagements"
       WHERE "current_streak" >= 2 AND "last_completed_date" = ? AND COALESCE("last_streak_rescue_date", '') != ?`,
      [yesterdayKey, todayKey],
    ).execute() as unknown as AtRiskRow[]

    let alerted = 0
    for (const row of rows) {
      if (isInPlayerQuietHours(now, row.quiet_hours_start, row.quiet_hours_end, row.timezone)) continue

      // Atomic daily claim so concurrent workers/retries never send twice
      const claimRes = await db.unsafe(
        'UPDATE "player_engagements" SET "last_streak_rescue_date" = ?, "updated_at" = ? WHERE "user_id" = ? AND COALESCE("last_streak_rescue_date", \'\') != ?',
        [todayKey, now.toISOString(), row.user_id, todayKey],
      ).execute()
      if (mutationCount(claimRes) === 0) continue

      const locale = row.locale === 'de' ? 'de' : 'en'
      const rendered = engagementTemplates.render('streak_at_risk', {
        streak: row.current_streak,
        hoursLeft,
        edict: today.edictTitle,
        civ: today.civilization,
        rivalCiv: today.rivalCiv,
        seed: today.seed,
      }, locale)
      const allowed = await filterChannelsByPreferences(row.user_id, ['database', 'push', 'email'], 'streak_rescue').catch(() => ['database'] as string[])

      if (allowed.includes('database')) {
        await useDatabase().send({
          userId: row.user_id,
          type: 'streak.at_risk',
          data: { title: rendered.subject, body: rendered.body, url: '/play?daily=1', streak: row.current_streak, hoursLeft },
          idempotencyKey: `streak-rescue:${row.user_id}:${todayKey}`,
        })
      }

      if (allowed.includes('push')) {
        await dispatchUserPush(row.user_id, 'streak_rescue', {
          title: rendered.subject,
          body: rendered.body,
          url: '/play?daily=1',
          tag: `streak-${todayKey}`,
        })
      }

      if (allowed.includes('email')) {
        try {
          const users = await db.unsafe('SELECT "email", "name" FROM "users" WHERE "id" = ? LIMIT 1', [row.user_id]).execute() as unknown as { email?: string, name?: string }[]
          if (users[0]?.email) {
            await sendStreakRescueEmail({
              userId: row.user_id,
              email: users[0].email,
              playerName: users[0].name || 'Governor',
              streak: row.current_streak,
              hoursLeft,
              edictTitle: today.edictTitle,
              seed: today.seed,
              matchup: `${today.civilization} vs ${today.rivalCiv}`,
              dateKey: todayKey,
              locale,
            })
          }
        }
        catch { /* non-fatal per-recipient email failure */ }
      }
      alerted++
    }

    return { todayKey, hoursLeft, alerted }
  },
})
