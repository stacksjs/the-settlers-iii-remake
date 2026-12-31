import { db, mutationCount } from '@stacksjs/database'

export type RetentionMilestone =
  | 'first_daily'
  | 'push_opt_in'
  | 'first_raid'
  | 'guild_join'
  | 'age_2'
  | 'age_3'
  | 'age_4'
  | 'age_5'
  | 'ascension_1'
  | `deed_${number}`

let telemetryReady = false

export function resetTelemetrySchemaCache(): void {
  telemetryReady = false
}

export async function ensureRetentionTelemetryTable(): Promise<void> {
  if (telemetryReady) return
  await db.unsafe(`
    CREATE TABLE IF NOT EXISTS "retention_funnel_events" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "milestone" TEXT NOT NULL,
      "meta_json" TEXT NOT NULL DEFAULT '{}',
      "occurred_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  await db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_retention_funnel_user_milestone" ON "retention_funnel_events" ("user_id", "milestone")').execute()
  await db.unsafe('CREATE INDEX IF NOT EXISTS "idx_retention_funnel_milestone_time" ON "retention_funnel_events" ("milestone", "occurred_at")').execute()
  telemetryReady = true
}

/** Idempotently records a verified server-side retention funnel milestone per commander. */
export async function recordRetentionMilestone(
  userId: number,
  milestone: RetentionMilestone,
  meta: Record<string, unknown> = {},
): Promise<boolean> {
  if (!userId || userId <= 0) return false
  await ensureRetentionTelemetryTable()
  try {
    const res = await db.unsafe(
      'INSERT OR IGNORE INTO "retention_funnel_events" ("user_id", "milestone", "meta_json", "occurred_at") VALUES (?, ?, ?, ?)',
      [userId, milestone, JSON.stringify(meta).slice(0, 1024), new Date().toISOString()],
    ).execute()
    return mutationCount(res) > 0
  }
  catch {
    return false
  }
}

/** Returns aggregated milestone conversion counts (optionally restricted to the last `windowDays` days). */
export async function getRetentionFunnelSummary(windowDays?: number): Promise<{
  totalCommanders: number
  windowDays: number | null
  milestones: Record<string, number>
}> {
  await ensureRetentionTelemetryTable()
  const useWindow = typeof windowDays === 'number' && Number.isFinite(windowDays) && windowDays > 0
  const cutoffIso = useWindow ? new Date(Date.now() - Math.floor(windowDays!) * 86_400_000).toISOString() : ''

  const totalRows = (useWindow
    ? await db.unsafe('SELECT COUNT(DISTINCT "user_id") AS cnt FROM "retention_funnel_events" WHERE "occurred_at" >= ?', [cutoffIso]).execute()
    : await db.unsafe('SELECT COUNT(DISTINCT "user_id") AS cnt FROM "retention_funnel_events"').execute()
  ) as unknown as { cnt: number }[]

  const rows = (useWindow
    ? await db.unsafe(
        'SELECT "milestone", COUNT(*) AS cnt FROM "retention_funnel_events" WHERE "occurred_at" >= ? GROUP BY "milestone" ORDER BY cnt DESC',
        [cutoffIso],
      ).execute()
    : await db.unsafe(
        'SELECT "milestone", COUNT(*) AS cnt FROM "retention_funnel_events" GROUP BY "milestone" ORDER BY cnt DESC',
      ).execute()
  ) as unknown as { milestone: string, cnt: number }[]

  const milestones: Record<string, number> = {}
  for (const r of rows ?? []) milestones[String(r.milestone)] = Number(r.cnt ?? 0)
  return {
    totalCommanders: Number(totalRows?.[0]?.cnt ?? 0),
    windowDays: useWindow ? Math.floor(windowDays!) : null,
    milestones,
  }
}
