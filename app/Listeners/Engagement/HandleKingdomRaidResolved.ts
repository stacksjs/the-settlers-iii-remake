import { db } from '@stacksjs/database'
import { defineListener } from '@stacksjs/events'
import { translatorFor } from '@stacksjs/i18n'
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
      const attacker = await translatorFor(atkLocRows[0]?.locale)
      const atkRendered = engagementTemplates.render('kingdom_raid_report', {
        attackerName: payload.attackerName,
        defenderName: payload.defenderName,
        outcome: attacker.t(payload.winner === 'attacker' ? 'notices.raid.attack_won' : 'notices.raid.attack_lost'),
        summary: payload.summary,
      }, attacker.locale)
      await useDatabase().send({
        userId: payload.attackerUserId,
        type: 'kingdom.raid_report',
        data: { title: atkRendered.subject, body: atkRendered.body, url: '/kingdom?tab=war', reportId: payload.reportId },
        idempotencyKey: `raid-report:${payload.reportId}:atk`,
      })

      if (payload.defenderUserId > 0) {
        const defLocRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [payload.defenderUserId]).execute() as unknown as { locale?: string }[]
        const defender = await translatorFor(defLocRows[0]?.locale)
        const defRendered = engagementTemplates.render('kingdom_raid_report', {
          attackerName: payload.attackerName,
          defenderName: payload.defenderName,
          outcome: defender.t(payload.winner === 'defender' ? 'notices.raid.defense_won' : 'notices.raid.defense_lost'),
          summary: payload.summary,
        }, defender.locale)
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
