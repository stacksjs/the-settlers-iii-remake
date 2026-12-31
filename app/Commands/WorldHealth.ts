import { defineCommand } from '@stacksjs/cli'
import { db } from '@stacksjs/database'
import { utcDateKey } from '../../resources/game/daily-challenge'
import { ensureEngagementTables } from '../Engagement/Store'
import { ensureKingdomTables, reconcileDueWorldMarches } from '../Kingdom/Store'

export default defineCommand({
  name: 'world:health',
  description: 'Audit Eternal Empire world regions, marches, landmarks, and push delivery health',
  options: {
    '--fix-stuck': { description: 'Reconcile overdue marches and reset stalled resolving locks', default: false },
  },
  async handle(options) {
    ensureEngagementTables()
    ensureKingdomTables()
    const nowIso = new Date().toISOString()
    const fixStuck = Boolean(options.fixStuck)

    if (fixStuck) {
      // Reset marches stuck in 'resolving' for >5 minutes
      const staleIso = new Date(Date.now() - 5 * 60_000).toISOString()
      await db.unsafe(
        'UPDATE "world_marches" SET "status" = \'marching\', "updated_at" = ? WHERE "status" = \'resolving\' AND "updated_at" <= ?',
        [nowIso, staleIso],
      ).execute()
      const res = await reconcileDueWorldMarches()
      console.log(`[world:health] Reconciled ${res.marchesResolved} due marches (${res.storageAlerts} storage alerts).`)
    }

    const countOf = async (sqlText: string, params: unknown[] = []): Promise<number> => {
      try {
        const rows = await db.unsafe(sqlText, params).execute() as unknown as { cnt: number }[]
        return Number(rows?.[0]?.cnt ?? 0)
      }
      catch {
        return 0
      }
    }

    const kingdoms = await countOf('SELECT COUNT(*) as cnt FROM "kingdoms"')
    const regions = await countOf('SELECT COUNT(*) as cnt FROM "world_regions"')
    const landmarks = await countOf('SELECT COUNT(*) as cnt FROM "world_landmarks"')
    const activeMarches = await countOf('SELECT COUNT(*) as cnt FROM "world_marches" WHERE "status" IN (\'marching\', \'returning\', \'rallying\')')
    const overdueMarches = await countOf('SELECT COUNT(*) as cnt FROM "world_marches" WHERE "status" IN (\'marching\', \'returning\', \'rallying\') AND "arrives_at" <= ?', [nowIso])
    const stuckResolving = await countOf('SELECT COUNT(*) as cnt FROM "world_marches" WHERE "status" = \'resolving\'')
    const failingPush = await countOf('SELECT COUNT(*) as cnt FROM "push_devices" WHERE "failed_count" >= 3')
    const spotlightToday = await countOf('SELECT COUNT(*) as cnt FROM "daily_spotlights" WHERE "date_key" = ?', [utcDateKey()])

    console.log('\n=== Eternal Empire World Health ===')
    console.log(`Kingdoms & Colonies:  ${kingdoms}`)
    console.log(`World Regions:        ${regions}`)
    console.log(`World Landmarks:      ${landmarks}`)
    console.log(`Active Marches:       ${activeMarches}`)
    console.log(`Overdue Marches:      ${overdueMarches}`)
    console.log(`Stuck Resolving:      ${stuckResolving}`)
    console.log(`Failing Push Devices: ${failingPush}`)
    console.log(`Today Spotlight Set:  ${spotlightToday > 0 ? 'yes' : 'no'}\n`)
  },
})
