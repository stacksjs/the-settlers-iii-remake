import { db, mutationCount } from '@stacksjs/database'
import { filterChannelsByPreferences } from '@stacksjs/notifications'
import { Job } from '@stacksjs/queue'
import { utcDateKey } from '../../resources/game/daily-challenge'
import { utcIsoWeekKey, weeklyDecreeFor } from '../../resources/game/daily-contracts'
import { currentSeasonFor } from '../../resources/game/seasons'
import { isInPlayerQuietHours } from '../Engagement/Sequences'
import { ensureEngagementTables, ensurePlayerEngagement, getDailySpotlight } from '../Engagement/Store'
import { sendWeeklyChronicleEmail } from '../Mail/WeeklyChronicleMail'
import { normalizeLocale } from '../Mail/WinBackMail'

export default new Job({
  name: 'WeeklyChronicleDigestJob',
  description: 'Send Sunday Weekly Royal Chronicle email digest to opted-in commanders respecting quiet hours',
  queue: 'emails',
  tries: 3,
  backoff: [60, 300, 900],
  async handle(payload?: { weekKey?: string, nowIso?: string }) {
    ensureEngagementTables()
    const now = payload?.nowIso ? new Date(payload.nowIso) : new Date()
    // Anchor the Sunday-to-Monday digest window to Sunday so Monday 00:00 UTC rollover never sends a duplicate digest
    const anchor = now.getUTCDay() === 1 ? new Date(now.getTime() - 86_400_000) : now
    const weekKey = payload?.weekKey || utcIsoWeekKey(anchor)
    const season = currentSeasonFor(now)
    const spotlight = getDailySpotlight(utcDateKey(now))
    const decree = weeklyDecreeFor(weekKey)
    const sevenDaysAgoIso = new Date(now.getTime() - 7 * 86_400_000).toISOString()

    const optedIn = await db.unsafe(
      `SELECT DISTINCT "user_id" FROM "notification_preferences"
       WHERE "channel" = 'email' AND "category" = 'weekly_chronicle' AND "enabled" = 1`,
    ).execute() as unknown as { user_id: number }[]

    let sent = 0
    for (const entry of optedIn) {
      const userId = Number(entry.user_id)
      const allowed = await filterChannelsByPreferences(userId, ['email'], 'weekly_chronicle').catch(() => [] as string[])
      if (!allowed.includes('email')) continue
      const users = await db.unsafe('SELECT "email", "name" FROM "users" WHERE "id" = ? LIMIT 1', [userId]).execute() as unknown as { email?: string, name?: string }[]
      const email = users[0]?.email
      if (!email) continue

      let engRows = await db.unsafe(
        'SELECT "current_streak", "locale", "timezone", "quiet_hours_start", "quiet_hours_end", "last_weekly_digest_week" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1',
        [userId],
      ).execute() as unknown as { current_streak: number, locale: string, timezone: string, quiet_hours_start: string, quiet_hours_end: string, last_weekly_digest_week?: string }[]
      if (!engRows[0]) {
        // Ensure an engagement row exists so the per-week idempotency CAS is never skipped
        await ensurePlayerEngagement(userId, utcDateKey(now), false)
        engRows = await db.unsafe(
          'SELECT "current_streak", "locale", "timezone", "quiet_hours_start", "quiet_hours_end", "last_weekly_digest_week" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1',
          [userId],
        ).execute() as unknown as { current_streak: number, locale: string, timezone: string, quiet_hours_start: string, quiet_hours_end: string, last_weekly_digest_week?: string }[]
      }
      const eng = engRows[0]
      if (!eng) continue
      if (eng.last_weekly_digest_week === weekKey) continue
      if (isInPlayerQuietHours(now, eng.quiet_hours_start, eng.quiet_hours_end, eng.timezone)) continue

      // Atomic per-week idempotency claim before sending outbound email (safe across SQLite/Postgres/MySQL)
      const claim = await db.unsafe(
        'UPDATE "player_engagements" SET "last_weekly_digest_week" = ?, "updated_at" = ? WHERE "user_id" = ? AND COALESCE("last_weekly_digest_week", \'\') != ?',
        [weekKey, now.toISOString(), userId, weekKey],
      ).execute()
      if (mutationCount(claim) <= 0) continue

      // Read existing season row without fabricating rows for inactive players
      const sRows = await db.unsafe(
        'SELECT "renown" FROM "season_progresses" WHERE "user_id" = ? AND "season_key" = ? LIMIT 1',
        [userId, season.seasonKey],
      ).execute() as unknown as { renown: number }[]

      // Count contracts claimed during THIS 7-day window (column is claimed_at, not claimed)
      const weekContracts = await db.unsafe(
        `SELECT COUNT(*) AS cnt FROM "daily_contract_progresses"
         WHERE "user_id" = ? AND "claimed_at" != '' AND "updated_at" >= ?`,
        [userId, sevenDaysAgoIso],
      ).execute() as unknown as { cnt: number }[]

      try {
        await sendWeeklyChronicleEmail({
          userId,
          email,
          playerName: users[0]?.name || 'Governor',
          weekKey,
          streak: Number(eng.current_streak ?? 0),
          renown: Number(sRows[0]?.renown ?? 0),
          seasonName: season.name,
          contracts: Number(weekContracts[0]?.cnt ?? 0),
          spotlightTitle: spotlight?.title || 'Community Frontier',
          decreeTitle: decree.title,
          locale: normalizeLocale(eng.locale),
        })
        sent++
      }
      catch { /* continue batch */ }
    }
    return { weekKey, candidates: optedIn.length, sent }
  },
})
