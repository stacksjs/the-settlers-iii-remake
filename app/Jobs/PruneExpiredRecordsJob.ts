import { db, mutationCount } from '@stacksjs/database'
import { log } from '@stacksjs/logging'
import { Job } from '@stacksjs/queue'
import { ensureSqliteTuned } from '../Database/SqliteTuning'

/**
 * Daily 03:15 UTC database maintenance & pruning job.
 * Bounds unbounded operational tables and runs SQLite `PRAGMA optimize` + TRUNCATE WAL checkpoint.
 */
export default new Job({
  name: 'PruneExpiredRecordsJob',
  description: 'Prune expired live sieges, old resolved marches, stale notifications, dead push devices, and optimize SQLite WAL',
  queue: 'default',
  tries: 2,
  backoff: [60, 300],
  async handle(payload?: { nowIso?: string }) {
    await ensureSqliteTuned()
    const now = payload?.nowIso ? new Date(payload.nowIso) : new Date()
    const nowMs = now.getTime()
    const isoDaysAgo = (days: number) => new Date(nowMs - days * 86_400_000).toISOString()

    const safeDelete = async (label: string, sqlText: string, params: unknown[] = []): Promise<number> => {
      try {
        const res = await db.unsafe(sqlText, params).execute()
        return mutationCount(res)
      }
      catch (err) {
        log.warn?.(`[PruneExpiredRecordsJob] skipped ${label}: ${err instanceof Error ? err.message : String(err)}`)
        return 0
      }
    }

    const pruned = {
      liveSieges: await safeDelete(
        'live_siege_sessions',
        'DELETE FROM "live_siege_sessions" WHERE "expires_at" < ? OR ("consumed_at" != \'\' AND "started_at" < ?)',
        [isoDaysAgo(2), isoDaysAgo(7)],
      ),
      roomInvites: await safeDelete(
        'room_invites',
        'DELETE FROM "room_invites" WHERE "dismissed" = 1 OR "created_at" < ?',
        [isoDaysAgo(14)],
      ),
      worldMarches: await safeDelete(
        'world_marches',
        'DELETE FROM "world_marches" WHERE "status" IN (\'resolved\', \'cancelled\') AND "updated_at" < ?',
        [isoDaysAgo(30)],
      ),
      readNotifications: await safeDelete(
        'notifications',
        'DELETE FROM "notifications" WHERE "read_at" IS NOT NULL AND "read_at" != \'\' AND "read_at" < ?',
        [isoDaysAgo(60)],
      ),
      oldRaidReports: await safeDelete(
        'raid_reports',
        `DELETE FROM "raid_reports"
         WHERE "created_at" < ?
           AND "id" NOT IN (
             SELECT "id" FROM (
               SELECT "id", ROW_NUMBER() OVER (PARTITION BY "attacker_user_id" ORDER BY "id" DESC) AS rn FROM "raid_reports"
             ) WHERE rn <= 50
           )
           AND "id" NOT IN (
             SELECT "id" FROM (
               SELECT "id", ROW_NUMBER() OVER (PARTITION BY "defender_user_id" ORDER BY "id" DESC) AS rn FROM "raid_reports"
             ) WHERE rn <= 50
           )`,
        [isoDaysAgo(90)],
      ),
      deadPushDevices: await safeDelete(
        'push_devices',
        'DELETE FROM "push_devices" WHERE "failed_count" >= 5',
      ),
    }

    try { await db.unsafe('PRAGMA optimize').execute() } catch { /* non-SQLite */ }
    try { await db.unsafe('PRAGMA wal_checkpoint(TRUNCATE)').execute() } catch { /* non-SQLite */ }

    return { ok: true, pruned, ranAt: now.toISOString() }
  },
})
