import { db } from '@stacksjs/database'
import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { dispatchUserPush } from '../../Engagement/PushDispatcher'
import { engagementTemplates } from '../../Engagement/Templates'

export default defineListener({
  listensTo: 'kingdom:raid-resolved',
  async handle(payload: {
    reportId: number
    attackerUserId: number
    defenderUserId: number
    attackerName: string
    defenderName: string
    winner: 'attacker' | 'defender'
    summary: string
  }) {
    if (!payload?.reportId) return
    try {
      ensureEngagementBroadcastHub()
      const atkLocRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [payload.attackerUserId]).execute() as unknown as { locale?: string }[]
      const atkLocale = atkLocRows[0]?.locale === 'de' ? 'de' : 'en'
      const atkRendered = engagementTemplates.render('kingdom_raid_report', {
        attackerName: payload.attackerName,
        defenderName: payload.defenderName,
        outcome: payload.winner === 'attacker' ? (atkLocale === 'de' ? 'Sieg' : 'Victory') : (atkLocale === 'de' ? 'Abgewehrt' : 'Repelled'),
        summary: payload.summary,
      }, atkLocale)
      await useDatabase().send({
        userId: payload.attackerUserId,
        type: 'kingdom.raid_report',
        data: { title: atkRendered.subject, body: atkRendered.body, url: '/kingdom?tab=war', reportId: payload.reportId },
        idempotencyKey: `raid-report:${payload.reportId}:atk`,
      })

      if (payload.defenderUserId > 0) {
        const defLocRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [payload.defenderUserId]).execute() as unknown as { locale?: string }[]
        const defLocale = defLocRows[0]?.locale === 'de' ? 'de' : 'en'
        const defRendered = engagementTemplates.render('kingdom_raid_report', {
          attackerName: payload.attackerName,
          defenderName: payload.defenderName,
          outcome: payload.winner === 'defender' ? (defLocale === 'de' ? 'Verteidigt' : 'Walls Held') : (defLocale === 'de' ? '12h Friedensschild aktiv' : '12h Peace Shield'),
          summary: payload.summary,
        }, defLocale)
        await useDatabase().send({
          userId: payload.defenderUserId,
          type: 'kingdom.raid_report',
          data: { title: defRendered.subject, body: defRendered.body, url: '/kingdom?tab=war', reportId: payload.reportId },
          idempotencyKey: `raid-report:${payload.reportId}:def`,
        })
        await dispatchUserPush(payload.defenderUserId, 'kingdom_raids', {
          title: defRendered.subject,
          body: defRendered.body,
          url: '/kingdom?tab=war',
          tag: `raid-report-${payload.reportId}`,
        })
      }
    }
    catch { /* non-fatal listener error */ }
  },
})
