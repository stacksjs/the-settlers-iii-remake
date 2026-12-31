import { db, mutationCount } from '@stacksjs/database'
import { rankDivisionForElo, softResetElo } from '../../resources/game/social'

let rankedSeasonTablesReady = false

export function resetRankedSeasonSchemaCache(): void {
  rankedSeasonTablesReady = false
}

export function ensureRankedSeasonTables(): void {
  if (rankedSeasonTablesReady) return
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "ranked_season_archives" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "season_key" TEXT NOT NULL,
      "season_name" TEXT NOT NULL,
      "user_id" INTEGER NOT NULL,
      "final_elo" INTEGER NOT NULL,
      "division_label" TEXT NOT NULL,
      "wins" INTEGER NOT NULL DEFAULT 0,
      "losses" INTEGER NOT NULL DEFAULT 0,
      "archived_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_ranked_season_archive_pair" ON "ranked_season_archives" ("season_key", "user_id")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_ranked_season_archive_user" ON "ranked_season_archives" ("user_id", "id" DESC)').execute()
  rankedSeasonTablesReady = true
}

export interface RankedSeasonArchiveEntry {
  id: number
  seasonKey: string
  seasonName: string
  finalElo: number
  divisionLabel: string
  wins: number
  losses: number
  archivedAt: string
}

/**
 * Archives every active ranked commander's Era standing and applies soft ELO
 * compression (`1200 + round(0.6 * (elo - 1200))`) idempotently for a closed season.
 */
export async function archiveAndSoftResetRankedSeason(seasonKey: string, seasonName: string): Promise<number> {
  ensureRankedSeasonTables()
  const cleanKey = seasonKey.trim().slice(0, 40)
  if (!cleanKey) return 0
  const cleanName = seasonName.trim().slice(0, 120) || cleanKey
  const now = new Date().toISOString()

  const rows = await db.unsafe(
    'SELECT "user_id", "elo_rating", "ranked_wins", "ranked_losses" FROM "player_profiles" WHERE ("ranked_wins" + "ranked_losses") > 0',
  ).execute() as unknown as Array<{ user_id: number, elo_rating: number, ranked_wins: number, ranked_losses: number }>

  let archived = 0
  for (const r of rows) {
    const uid = Number(r.user_id)
    const elo = Number(r.elo_rating ?? 1200)
    const wins = Number(r.ranked_wins ?? 0)
    const losses = Number(r.ranked_losses ?? 0)
    const div = rankDivisionForElo(elo, wins + losses)
    const ins = await db.unsafe(
      `INSERT OR IGNORE INTO "ranked_season_archives"
       ("season_key", "season_name", "user_id", "final_elo", "division_label", "wins", "losses", "archived_at", "created_at", "updated_at")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [cleanKey, cleanName, uid, elo, div.label, wins, losses, now, now, now],
    ).execute()
    if (mutationCount(ins) > 0) {
      archived++
      const resetElo = softResetElo(elo)
      await db.unsafe(
        'UPDATE "player_profiles" SET "elo_rating" = ?, "ranked_wins" = 0, "ranked_losses" = 0, "updated_at" = ? WHERE "user_id" = ?',
        [resetElo, now, uid],
      ).execute()
    }
  }
  return archived
}

export function listRankedSeasonArchives(userId: number, limit = 12): RankedSeasonArchiveEntry[] {
  ensureRankedSeasonTables()
  try {
    const rows = db.unsafe(
      'SELECT "id", "season_key", "season_name", "final_elo", "division_label", "wins", "losses", "archived_at" FROM "ranked_season_archives" WHERE "user_id" = ? ORDER BY "id" DESC LIMIT ?',
      [userId, Math.max(1, Math.min(24, limit))],
    ).execute() as unknown as Array<{
      id: number, season_key: string, season_name: string, final_elo: number, division_label: string, wins: number, losses: number, archived_at: string
    }>
    return (Array.isArray(rows) ? rows : []).map(r => ({
      id: Number(r.id),
      seasonKey: String(r.season_key),
      seasonName: String(r.season_name),
      finalElo: Number(r.final_elo),
      divisionLabel: String(r.division_label),
      wins: Number(r.wins),
      losses: Number(r.losses),
      archivedAt: String(r.archived_at || ''),
    }))
  }
  catch {
    return []
  }
}

export interface RivalHeadToHeadSummary {
  viewerId: number
  targetUserId: number
  rankedWins: number
  rankedLosses: number
  raidWins: number
  raidLosses: number
  totalWins: number
  totalLosses: number
  lastEncounterAt: string | null
}

/** Aggregates persistent cross-mode rivalry W-L between two commanders across Ranked 1v1 and Eternal Empire Raids. */
export function getRivalHeadToHead(viewerId: number, targetUserId: number): RivalHeadToHeadSummary {
  if (!viewerId || !targetUserId || viewerId === targetUserId) {
    return { viewerId, targetUserId, rankedWins: 0, rankedLosses: 0, raidWins: 0, raidLosses: 0, totalWins: 0, totalLosses: 0, lastEncounterAt: null }
  }

  let rankedWins = 0
  let rankedLosses = 0
  let lastEncounterAt: string | null = null

  try {
    const rCols = db.unsafe('PRAGMA table_info("ranked_match_history")').execute() as unknown as { name: string }[]
    if (rCols.some(c => c.name === 'opponent_user_id')) {
      const rRows = db.unsafe(
        'SELECT "result", "created_at" FROM "ranked_match_history" WHERE "user_id" = ? AND "opponent_user_id" = ? ORDER BY "id" DESC LIMIT 100',
        [viewerId, targetUserId],
      ).execute() as unknown as Array<{ result: string, created_at: string }>
      for (const row of rRows) {
        if (row.result === 'win') rankedWins++
        else if (row.result === 'loss') rankedLosses++
        if (!lastEncounterAt || row.created_at > lastEncounterAt) lastEncounterAt = String(row.created_at)
      }
    }
  }
  catch { /* ranked history table optional */ }

  let raidWins = 0
  let raidLosses = 0
  try {
    const kRows = db.unsafe(
      `SELECT "attacker_user_id", "defender_user_id", "winner", "created_at"
       FROM "kingdom_raid_reports"
       WHERE ("attacker_user_id" = ? AND "defender_user_id" = ?)
          OR ("attacker_user_id" = ? AND "defender_user_id" = ?)
       ORDER BY "id" DESC LIMIT 100`,
      [viewerId, targetUserId, targetUserId, viewerId],
    ).execute() as unknown as Array<{ attacker_user_id: number, defender_user_id: number, winner: string, created_at: string }>
    for (const row of kRows) {
      const viewerWasAttacker = Number(row.attacker_user_id) === viewerId
      const viewerWon = (viewerWasAttacker && row.winner === 'attacker') || (!viewerWasAttacker && row.winner === 'defender')
      if (viewerWon) raidWins++
      else raidLosses++
      if (!lastEncounterAt || row.created_at > lastEncounterAt) lastEncounterAt = String(row.created_at)
    }
  }
  catch { /* raid reports table optional */ }

  return {
    viewerId,
    targetUserId,
    rankedWins,
    rankedLosses,
    raidWins,
    raidLosses,
    totalWins: rankedWins + raidWins,
    totalLosses: rankedLosses + raidLosses,
    lastEncounterAt,
  }
}
