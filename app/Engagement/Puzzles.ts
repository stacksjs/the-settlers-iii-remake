import { db } from '@stacksjs/database'
import { previousUtcDateKey, utcDateKey } from '../../resources/game/daily-challenge'
import { dailyPuzzleFor, puzzleMedalFor, type DailyPuzzle, type PuzzleMedal } from '../../resources/game/daily-puzzle'
import { RoomError } from '../Multiplayer/Room'
import { handleForUser } from '../Social/Store'
import { awardSeasonRenown, grantOrBankEmpireCrate } from './Store'

let puzzleSchemaReady = false

export function resetDailyPuzzleSchemaCache(): void {
  puzzleSchemaReady = false
}

export function ensureDailyPuzzleTables(): void {
  if (puzzleSchemaReady) return
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "daily_puzzle_runs" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "date_key" TEXT NOT NULL,
      "user_id" INTEGER NOT NULL,
      "player_name" TEXT NOT NULL,
      "archetype" TEXT NOT NULL,
      "seed" INTEGER NOT NULL DEFAULT 0,
      "duration_seconds" INTEGER NOT NULL,
      "score" INTEGER NOT NULL DEFAULT 0,
      "medal" TEXT NOT NULL DEFAULT 'bronze',
      "reward_claimed" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_daily_puzzle_user_day" ON "daily_puzzle_runs" ("date_key", "user_id")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_daily_puzzle_board" ON "daily_puzzle_runs" ("date_key", "duration_seconds" ASC, "score" DESC)').execute()
  puzzleSchemaReady = true
}

export interface DailyPuzzleBoardEntry {
  rank: number
  id: number
  userId: number
  playerName: string
  handle: string
  durationSeconds: number
  score: number
  medal: PuzzleMedal
  createdAt: string
}

export interface DailyPuzzleHubPayload {
  dateKey: string
  puzzle: DailyPuzzle
  participantCount: number
  entries: DailyPuzzleBoardEntry[]
  myBest: DailyPuzzleBoardEntry | null
}

export async function listDailyPuzzleLeaderboard(options: {
  dateKey?: string
  viewerId?: number | null
  limit?: number
} = {}): Promise<DailyPuzzleHubPayload> {
  ensureDailyPuzzleTables()
  const rawDate = String(options.dateKey ?? '').trim()
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : utcDateKey()
  const puzzle = dailyPuzzleFor(dateKey)
  const limit = Math.max(1, Math.min(50, Math.round(Number(options.limit) || 20)))

  const rows = await db.unsafe(
    'SELECT "id", "user_id", "player_name", "duration_seconds", "score", "medal", "created_at" FROM "daily_puzzle_runs" WHERE "date_key" = ? ORDER BY "duration_seconds" ASC, "score" DESC LIMIT ?',
    [dateKey, limit],
  ).execute() as unknown as Array<{
    id: number, user_id: number, player_name: string, duration_seconds: number, score: number, medal: string, created_at: string
  }>

  const countRows = await db.unsafe(
    'SELECT COUNT(*) AS cnt FROM "daily_puzzle_runs" WHERE "date_key" = ?',
    [dateKey],
  ).execute() as unknown as Array<{ cnt: number }>

  const entries: DailyPuzzleBoardEntry[] = (Array.isArray(rows) ? rows : []).map((r, idx) => ({
    rank: idx + 1,
    id: Number(r.id),
    userId: Number(r.user_id),
    playerName: String(r.player_name),
    handle: handleForUser(Number(r.user_id), String(r.player_name)),
    durationSeconds: Number(r.duration_seconds),
    score: Number(r.score),
    medal: r.medal === 'gold' ? 'gold' : r.medal === 'silver' ? 'silver' : 'bronze',
    createdAt: String(r.created_at || ''),
  }))

  let myBest: DailyPuzzleBoardEntry | null = null
  if (options.viewerId && Number.isInteger(options.viewerId)) {
    myBest = entries.find(e => e.userId === options.viewerId) ?? null
    if (!myBest) {
      const mine = await db.unsafe(
        'SELECT "id", "user_id", "player_name", "duration_seconds", "score", "medal", "created_at" FROM "daily_puzzle_runs" WHERE "date_key" = ? AND "user_id" = ? LIMIT 1',
        [dateKey, options.viewerId],
      ).execute() as unknown as Array<{
        id: number, user_id: number, player_name: string, duration_seconds: number, score: number, medal: string, created_at: string
      }>
      if (mine[0]) {
        const m = mine[0]
        myBest = {
          rank: 0,
          id: Number(m.id),
          userId: Number(m.user_id),
          playerName: String(m.player_name),
          handle: handleForUser(Number(m.user_id), String(m.player_name)),
          durationSeconds: Number(m.duration_seconds),
          score: Number(m.score),
          medal: m.medal === 'gold' ? 'gold' : m.medal === 'silver' ? 'silver' : 'bronze',
          createdAt: String(m.created_at || ''),
        }
      }
    }
  }

  return {
    dateKey,
    puzzle,
    participantCount: Number(countRows[0]?.cnt ?? entries.length),
    entries,
    myBest,
  }
}

export async function submitDailyPuzzleRun(
  player: { id: number, name: string },
  fields: Record<string, unknown>,
): Promise<{
  ok: true
  dateKey: string
  puzzle: DailyPuzzle
  medal: PuzzleMedal
  durationSeconds: number
  score: number
  renownAwarded: number
  hasteAwarded: number
  alreadyRewarded: boolean
  improved: boolean
}> {
  ensureDailyPuzzleTables()
  const todayKey = utcDateKey()
  const yesterdayKey = previousUtcDateKey(todayKey)
  const rawDate = String(fields.dateKey ?? todayKey).trim()
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayKey
  if (dateKey !== todayKey && dateKey !== yesterdayKey) {
    throw new RoomError('Daily Puzzle runs can only be submitted for today or yesterday (UTC).', 422)
  }
  const durationSeconds = Math.round(Number(fields.durationSeconds ?? 0))
  if (!Number.isFinite(durationSeconds) || durationSeconds < 10 || durationSeconds > 7200) {
    throw new RoomError('Puzzle completion time must be between 10 seconds and 2 hours.', 422)
  }
  const score = Math.max(0, Math.min(250_000, Math.round(Number(fields.score ?? 0) || 0)))
  const puzzle = dailyPuzzleFor(dateKey)
  const medal = puzzleMedalFor(durationSeconds, puzzle)
  const cleanName = String(player.name || 'Commander').trim().slice(0, 64) || 'Commander'
  const now = new Date().toISOString()

  const existing = await db.unsafe(
    'SELECT "id", "duration_seconds", "score", "reward_claimed" FROM "daily_puzzle_runs" WHERE "date_key" = ? AND "user_id" = ? LIMIT 1',
    [dateKey, player.id],
  ).execute() as unknown as Array<{ id: number, duration_seconds: number, score: number, reward_claimed: number }>

  let alreadyRewarded = false
  let improved = false

  if (!existing[0]) {
    improved = true
    await db.unsafe(
      `INSERT INTO "daily_puzzle_runs" ("date_key", "user_id", "player_name", "archetype", "seed", "duration_seconds", "score", "medal", "reward_claimed", "created_at", "updated_at")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [dateKey, player.id, cleanName, puzzle.archetype, puzzle.seed, durationSeconds, score, medal, now, now],
    ).execute()
  }
  else {
    alreadyRewarded = Number(existing[0].reward_claimed ?? 0) === 1
    const prevDur = Number(existing[0].duration_seconds)
    const prevScore = Number(existing[0].score)
    improved = durationSeconds < prevDur || (durationSeconds === prevDur && score > prevScore)
    if (improved) {
      await db.unsafe(
        'UPDATE "daily_puzzle_runs" SET "player_name" = ?, "duration_seconds" = ?, "score" = ?, "medal" = ?, "reward_claimed" = 1, "updated_at" = ? WHERE "id" = ?',
        [cleanName, durationSeconds, score, medal, now, existing[0].id],
      ).execute()
    }
    else if (!alreadyRewarded) {
      await db.unsafe(
        'UPDATE "daily_puzzle_runs" SET "reward_claimed" = 1, "updated_at" = ? WHERE "id" = ?',
        [now, existing[0].id],
      ).execute()
    }
  }

  let renownAwarded = 0
  let hasteAwarded = 0
  if (!alreadyRewarded) {
    renownAwarded = puzzle.rewardRenown
    hasteAwarded = puzzle.rewardHasteMinutes
    awardSeasonRenown(player.id, renownAwarded, `daily_puzzle:${dateKey}`)
    grantOrBankEmpireCrate(player.id, {
      source: `daily-puzzle:${dateKey}:${player.id}`,
      label: `Daily Tactical Puzzle Crate (${puzzle.title})`,
      planks: 60,
      stone: 45,
      gold: medal === 'gold' ? 30 : 15,
      manna: 15,
      relicShards: medal === 'gold' ? 10 : 5,
      hasteMinutes: hasteAwarded,
    })
  }

  return {
    ok: true,
    dateKey,
    puzzle,
    medal,
    durationSeconds,
    score,
    renownAwarded,
    hasteAwarded,
    alreadyRewarded,
    improved,
  }
}
