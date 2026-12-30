import { defineCommand } from '@stacksjs/cli'
import { db } from '@stacksjs/database'
import { ensureEngagementTables } from '../Engagement/Store'

export default defineCommand({
  name: 'engagement:report',
  description: 'Report Daily Trial, streak, contract, Eternal Empire, and notification delivery health metrics',
  options: {
    '--days, -d': { description: 'Lookback window in days', default: '30' },
  },
  handle(options) {
    ensureEngagementTables()
    const days = Math.max(1, Math.min(365, Math.round(Number(options.days ?? 30) || 30)))
    const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString()

    const countOf = (sqlText: string, params: unknown[] = []): number => {
      try {
        const rows = db.unsafe(sqlText, params).execute() as unknown as { cnt: number }[]
        return Number(rows[0]?.cnt ?? 0)
      }
      catch {
        return 0
      }
    }

    const totalPlayers = countOf('SELECT COUNT(*) as cnt FROM "player_engagements"')
    const activeWindow = countOf('SELECT COUNT(*) as cnt FROM "player_engagements" WHERE "last_active_at" >= ?', [sinceIso])
    const activeStreaks = countOf('SELECT COUNT(*) as cnt FROM "player_engagements" WHERE "current_streak" >= 2')
    const dailyRuns = countOf('SELECT COUNT(*) as cnt FROM "daily_trial_runs" WHERE "created_at" >= ?', [sinceIso])
    const contractsClaimed = countOf('SELECT COUNT(*) as cnt FROM "daily_contract_progresses" WHERE "claimed_at" != \'\' AND "claimed_at" >= ?', [sinceIso])
    const kingdomsFounded = countOf('SELECT COUNT(*) as cnt FROM "kingdoms"')
    const raidsLogged = countOf('SELECT COUNT(*) as cnt FROM "raid_reports" WHERE "created_at" >= ?', [sinceIso])
    const pushDevices = countOf('SELECT COUNT(*) as cnt FROM "push_devices"')
    const unreadInbox = countOf('SELECT COUNT(*) as cnt FROM "notifications" WHERE "read_at" IS NULL')
    const deliveredLogs = countOf('SELECT COUNT(*) as cnt FROM "notification_deliveries" WHERE "created_at" >= ?', [sinceIso])

    console.log(`\n=== Settlers III Engagement & Eternal Empire Report (Last ${days}d) ===`)
    console.log(`Players tracked:       ${totalPlayers}`)
    console.log(`Active in ${days}d window:  ${activeWindow}`)
    console.log(`Active streaks (>=2d): ${activeStreaks}`)
    console.log(`Daily Trial runs:      ${dailyRuns}`)
    console.log(`Contracts claimed:     ${contractsClaimed}`)
    console.log(`Eternal Kingdoms:      ${kingdomsFounded}`)
    console.log(`World Raid chronicles: ${raidsLogged}`)
    console.log(`Opt-in Push devices:   ${pushDevices}`)
    console.log(`Unread Herald inbox:   ${unreadInbox}`)
    console.log(`Delivery log rows:     ${deliveredLogs}\n`)
  },
})
