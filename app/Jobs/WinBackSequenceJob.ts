import { config } from '@stacksjs/config'
import { db } from '@stacksjs/database'
import { filterChannelsByPreferences, notificationUnsubscribeLinks, notify, useDatabase } from '@stacksjs/notifications'
import { Job } from '@stacksjs/queue'
import { dailyChallengeFor, utcDateKey } from '../../resources/game/daily-challenge'
import { ensureEngagementBroadcastHub } from '../Engagement/BroadcastHub'
import { dispatchUserPush } from '../Engagement/PushDispatcher'
import { evaluateWinBackStep } from '../Engagement/Sequences'
import { ensureEngagementTables } from '../Engagement/Store'
import { engagementTemplates } from '../Engagement/Templates'

interface LapsedRow {
  user_id: number
  last_active_at: string
  win_back_stage: number
  win_back_next_at: string
  timezone: string
  locale: string
  quiet_hours_start: string
  quiet_hours_end: string
}

export default new Job({
  name: 'WinBackSequenceJob',
  description: 'Hourly respectful max-2-step quiet-hours win-back sequence (Day 3 & Day 10) for opted-in lapsed players across all timezones',
  queue: 'default',
  tries: 3,
  backoff: [60, 300, 900],
  async handle(payload?: { nowIso?: string }) {
    ensureEngagementTables()
    ensureEngagementBroadcastHub()
    const now = payload?.nowIso ? new Date(payload.nowIso) : new Date()
    const nowMs = now.getTime()
    const cutoffMs = nowMs - 72 * 3_600_000
    const baseUrl = String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '')
    const today = dailyChallengeFor(utcDateKey(now))

    const rows = await db.unsafe(
      `SELECT "user_id", "last_active_at", "win_back_stage", "win_back_next_at", "timezone", "locale", "quiet_hours_start", "quiet_hours_end"
       FROM "player_engagements"
       WHERE "win_back_stage" < 4 AND "last_active_at" != ''`,
    ).execute() as unknown as LapsedRow[]

    const parseUtcMs = (raw: string): number => {
      const trimmed = String(raw || '').trim()
      if (!trimmed) return Number.NaN
      const iso = trimmed.replace(' ', 'T')
      return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(iso) ? iso : `${iso}Z`)
    }

    let evaluated = 0
    let sent = 0
    for (const row of rows) {
      const lastActiveMs = parseUtcMs(row.last_active_at)
      if (!Number.isFinite(lastActiveMs) || lastActiveMs > cutoffMs) continue
      evaluated++
      if (row.win_back_next_at) {
        const nextMs = parseUtcMs(row.win_back_next_at)
        if (Number.isFinite(nextMs) && nextMs > nowMs) continue
      }

      const startIndex = row.win_back_stage === 0 ? 1 : row.win_back_stage
      const adv = evaluateWinBackStep(startIndex, now, {
        start: row.quiet_hours_start,
        end: row.quiet_hours_end,
        timeZone: row.timezone,
      })

      const nextStage = adv.next ? adv.next.index : 4
      const nextAt = adv.next ? adv.next.at.toISOString() : ''
      // Atomic CAS claim BEFORE dispatching outbound messages prevents duplicate sends on retry and avoids clobbering a concurrent login reset!
      const claim = await db.unsafe(
        'UPDATE "player_engagements" SET "win_back_stage" = ?, "win_back_next_at" = ?, "updated_at" = ? WHERE "user_id" = ? AND "win_back_stage" = ? AND "last_active_at" = ?',
        [nextStage, nextAt, now.toISOString(), row.user_id, row.win_back_stage, row.last_active_at],
      ).execute() as unknown as { changes?: number, numUpdatedRows?: number | bigint }
      if (Number(claim?.changes ?? claim?.numUpdatedRows ?? 0) <= 0) continue

      for (const item of adv.run) {
        if (item.step.type !== 'win_back_day3' && item.step.type !== 'win_back_day10') continue
        const loc = row.locale === 'de' ? 'de' : 'en'
        const rendered = engagementTemplates.render(item.step.type, { edict: today.edictTitle }, loc)
        const allowed = await filterChannelsByPreferences(row.user_id, ['database', 'push', 'email'], 'win_back').catch(() => ['database'] as string[])

        if (allowed.includes('database')) {
          await useDatabase().send({
            userId: row.user_id,
            type: `winback.${item.step.type}`,
            data: { title: rendered.subject, body: rendered.body, url: item.step.type === 'win_back_day3' ? '/kingdom' : '/daily' },
            idempotencyKey: `winback:${row.user_id}:${item.step.type}:${row.last_active_at.slice(0, 10)}`,
          })
        }
        if (allowed.includes('push')) {
          await dispatchUserPush(row.user_id, 'win_back', {
            title: rendered.subject,
            body: rendered.body,
            url: item.step.type === 'win_back_day3' ? '/kingdom' : '/daily',
            tag: `winback-${item.step.type}`,
          })
        }
        if (allowed.includes('email')) {
          try {
            const users = await db.unsafe('SELECT "email" FROM "users" WHERE "id" = ? LIMIT 1', [row.user_id]).execute() as unknown as { email?: string }[]
            if (users[0]?.email) {
              await notify(
                { userId: row.user_id, email: users[0].email, locale: loc },
                {
                  subject: rendered.subject,
                  body: rendered.body,
                  action: rendered.action,
                  locale: loc,
                  unsubscribe: notificationUnsubscribeLinks(row.user_id, {
                    channel: 'email',
                    category: 'win_back',
                    baseUrl,
                    pagePath: '/unsubscribe',
                    endpointPath: '/api/engagement/unsubscribe',
                    preferencesPath: '/profile#alerts',
                  }),
                },
                ['email'],
                { category: 'win_back' },
              )
            }
          }
          catch { /* continue */ }
        }
        sent++
      }
    }

    return { evaluated, sent }
  },
})
