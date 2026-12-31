import { Buffer } from 'node:buffer'
import { db } from '@stacksjs/database'
import { CAMPAIGN_BY_SLOT } from '../../resources/game/campaigns'
import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { HighscoreBoardResponse, HighscoreRecord, HighscoreReplayResponse, ScoreMode } from '../../resources/game/highscore'
import { RoomError } from '../Multiplayer/Room'
import { verifySubmittedReplayJson } from '../Security/ReplayVerifier'
import { handleForUser, handlesForUsersBatch } from '../Social/Store'

const VALID_RACES = new Set<Race>(['roman', 'egyptian', 'asian', 'amazon'])
const VALID_MODES = new Set<ScoreMode>(['campaign', 'skirmish', 'multiplayer', 'original', 'sandbox'])
const VALID_OUTCOMES = new Set<'won' | 'milestone'>(['won', 'milestone'])
const MAX_REPLAY_BYTES = 512 * 1024

let schemaReady = false

export function ensureHighscoreTable(): void {
  if (schemaReady) return
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "highscores" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "player_name" TEXT NOT NULL,
      "civilization" TEXT NOT NULL,
      "mode" TEXT NOT NULL,
      "map_name" TEXT NOT NULL,
      "outcome" TEXT NOT NULL DEFAULT 'won',
      "score" INTEGER NOT NULL,
      "settlers" INTEGER NOT NULL DEFAULT 0,
      "buildings" INTEGER NOT NULL DEFAULT 0,
      "territory" INTEGER NOT NULL DEFAULT 0,
      "gold_bars" INTEGER NOT NULL DEFAULT 0,
      "duration_seconds" INTEGER NOT NULL DEFAULT 0,
      "checksum" TEXT NOT NULL DEFAULT '',
      "campaign_slot" TEXT NOT NULL DEFAULT '',
      "replay_json" TEXT NOT NULL DEFAULT '',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()

  // Idempotently upgrade existing SQLite tables created before Slice 6.
  const cols = db.unsafe('PRAGMA table_info("highscores")').execute() as unknown as { name: string }[]
  const colNames = new Set(cols.map(c => c.name))
  if (!colNames.has('campaign_slot')) {
    db.unsafe('ALTER TABLE "highscores" ADD COLUMN "campaign_slot" TEXT NOT NULL DEFAULT \'\'').execute()
  }
  if (!colNames.has('replay_json')) {
    db.unsafe('ALTER TABLE "highscores" ADD COLUMN "replay_json" TEXT NOT NULL DEFAULT \'\'').execute()
  }

  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_highscores_mode_score" ON "highscores" ("mode", "score" DESC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_highscores_score_duration" ON "highscores" ("score" DESC, "duration_seconds" ASC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_highscores_civ_score" ON "highscores" ("civilization", "score" DESC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_highscores_user_checksum" ON "highscores" ("user_id", "checksum", "mode")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_highscores_campaign_speedrun" ON "highscores" ("campaign_slot", "outcome", "duration_seconds" ASC, "score" DESC)').execute()
  schemaReady = true
}

const LIST_COLUMNS = `"id", "user_id", "player_name", "civilization", "mode", "map_name", "outcome", "score", "settlers", "buildings", "territory", "gold_bars", "duration_seconds", "checksum", "campaign_slot", CASE WHEN LENGTH("replay_json") > 2 THEN 1 ELSE 0 END AS "has_replay", "created_at"`

interface RawRow {
  id: number
  user_id: number
  player_name: string
  civilization: string
  mode: string
  map_name: string
  outcome: string
  score: number
  settlers: number
  buildings: number
  territory: number
  gold_bars: number
  duration_seconds: number
  checksum: string
  campaign_slot?: string
  has_replay?: number
  replay_json?: string
  created_at: string
}

function toRecord(row: RawRow, rank: number, handleMap?: Map<number, string>): HighscoreRecord {
  const playerName = String(row.player_name || 'Commander')
  const userId = Number(row.user_id)
  const playerHandle = Number.isInteger(userId) && userId > 0
    ? (handleMap?.get(userId) ?? handleForUser(userId, playerName))
    : undefined
  const campaignSlot = String(row.campaign_slot || '').trim()
  const hasReplay = Boolean(row.has_replay) || (typeof row.replay_json === 'string' && row.replay_json.length > 2)
  return {
    id: Number(row.id),
    rank,
    playerName,
    playerHandle,
    civilization: (VALID_RACES.has(row.civilization as Race) ? row.civilization : 'roman') as Race,
    mode: (VALID_MODES.has(row.mode as ScoreMode) ? row.mode : 'skirmish') as ScoreMode,
    mapName: String(row.map_name || 'Generated landscape'),
    outcome: row.outcome === 'milestone' ? 'milestone' : 'won',
    score: Number(row.score) || 0,
    settlers: Number(row.settlers) || 0,
    buildings: Number(row.buildings) || 0,
    territory: Number(row.territory) || 0,
    goldBars: Number(row.gold_bars) || 0,
    durationSeconds: Number(row.duration_seconds) || 0,
    ...(campaignSlot ? { campaignSlot } : {}),
    hasReplay,
    createdAt: String(row.created_at || ''),
  }
}

function clampInt(value: unknown, min: number, max: number, label: string): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) throw new RoomError(`Invalid ${label}.`, 422)
  const rounded = Math.round(n)
  if (rounded < min || rounded > max) throw new RoomError(`${label} is out of range.`, 422)
  return rounded
}

export function resetHighscoreSchemaCache(): void {
  schemaReady = false
}

export function listHighscores(options: {
  mode?: string
  civilization?: string
  campaignSlot?: string
  mapName?: string
  outcome?: string
  sort?: string
  limit?: number
  userId?: number | null
} = {}): HighscoreBoardResponse {
  ensureHighscoreTable()
  const limit = Math.max(1, Math.min(100, Math.round(Number(options.limit) || 50)))
  const mode = options.mode && VALID_MODES.has(options.mode as ScoreMode) ? (options.mode as ScoreMode) : null
  const civ = options.civilization && VALID_RACES.has(options.civilization as Race) ? (options.civilization as Race) : null
  const slot = options.campaignSlot && CAMPAIGN_BY_SLOT.has(options.campaignSlot) ? options.campaignSlot : null
  const mapName = typeof options.mapName === 'string' ? options.mapName.trim().slice(0, 120) : ''
  const outcome = options.outcome && VALID_OUTCOMES.has(options.outcome as 'won' | 'milestone') ? options.outcome : null
  const speedrun = options.sort === 'speedrun'

  const clauses: string[] = []
  const params: unknown[] = []
  if (mode) {
    clauses.push('"mode" = ?')
    params.push(mode)
  }
  else {
    // V2: Exclude sandbox entries from unfiltered global Hall of Fame rankings
    clauses.push('"mode" != ?')
    params.push('sandbox')
  }
  if (civ) { clauses.push('"civilization" = ?'); params.push(civ) }
  if (slot) { clauses.push('"campaign_slot" = ?'); params.push(slot) }
  if (mapName) { clauses.push('"map_name" = ?'); params.push(mapName) }
  if (outcome) { clauses.push('"outcome" = ?'); params.push(outcome) }
  if (speedrun && !outcome) {
    clauses.push('"outcome" = ?')
    params.push('won')
    clauses.push('"duration_seconds" > 0')
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const orderBy = speedrun
    ? '"duration_seconds" ASC, "score" DESC, "id" ASC'
    : '"score" DESC, "duration_seconds" ASC, "id" ASC'

  const rows = db.unsafe(
    `SELECT ${LIST_COLUMNS} FROM "highscores" ${where} ORDER BY ${orderBy} LIMIT ?`,
    [...params, limit],
  ).execute() as unknown as RawRow[]

  const totals = db.unsafe(
    'SELECT COUNT(*) as total, COALESCE(MAX("score"), 0) as top_score FROM "highscores"',
  ).execute() as unknown as { total: number, top_score: number }[]

  const civRows = db.unsafe(
    'SELECT "civilization", COUNT(*) as cnt FROM "highscores" GROUP BY "civilization"',
  ).execute() as unknown as { civilization: string, cnt: number }[]

  const byCivilization: Record<Race, number> = { roman: 0, egyptian: 0, asian: 0, amazon: 0 }
  for (const row of civRows) {
    if (VALID_RACES.has(row.civilization as Race)) byCivilization[row.civilization as Race] = Number(row.cnt) || 0
  }

  let personalRows: RawRow[] = []
  if (options.userId && Number.isInteger(options.userId)) {
    personalRows = db.unsafe(
      `SELECT ${LIST_COLUMNS} FROM "highscores" WHERE "user_id" = ? ORDER BY "score" DESC, "duration_seconds" ASC LIMIT 10`,
      [options.userId],
    ).execute() as unknown as RawRow[]
  }
  const handleMap = handlesForUsersBatch(
    [...rows, ...personalRows].map(r => ({ userId: Number(r.user_id), fallbackName: String(r.player_name || 'Commander') })),
  )
  const personal = personalRows.map((row, idx) => toRecord(row, idx + 1, handleMap))

  return {
    entries: rows.map((row, idx) => toRecord(row, idx + 1, handleMap)),
    summary: {
      totalEntries: Number(totals[0]?.total ?? 0),
      topScore: Number(totals[0]?.top_score ?? 0),
      byCivilization,
    },
    personal,
  }
}

export function getHighscoreReplay(id: number): HighscoreReplayResponse {
  ensureHighscoreTable()
  if (!Number.isInteger(id) || id < 1) throw new RoomError('Invalid highscore ID.', 404)
  const rows = db.unsafe(
    'SELECT * FROM "highscores" WHERE "id" = ? LIMIT 1',
    [id],
  ).execute() as unknown as RawRow[]
  const row = rows[0]
  if (!row) throw new RoomError('Highscore record not found.', 404)
  const replayJson = String(row.replay_json || '')
  if (replayJson.length <= 2) throw new RoomError('This Hall of Fame record has no replay attached.', 404)
  return {
    id: Number(row.id),
    playerName: String(row.player_name || 'Commander'),
    mapName: String(row.map_name || 'Settlement'),
    civilization: (VALID_RACES.has(row.civilization as Race) ? row.civilization : 'roman') as Race,
    mode: (VALID_MODES.has(row.mode as ScoreMode) ? row.mode : 'skirmish') as ScoreMode,
    score: Number(row.score) || 0,
    durationSeconds: Number(row.duration_seconds) || 0,
    ...(row.campaign_slot ? { campaignSlot: String(row.campaign_slot) } : {}),
    replayJson,
  }
}

export async function recordHighscore(
  player: { id: number, name: string },
  fields: Record<string, unknown>,
): Promise<{ entry: HighscoreRecord, rank: number, duplicate: boolean }> {
  ensureHighscoreTable()
  const civilization = String(fields.civilization ?? '').trim().toLowerCase() as Race
  if (!VALID_RACES.has(civilization)) throw new RoomError('Choose a valid civilization.', 422)

  const mode = String(fields.mode ?? '').trim().toLowerCase() as ScoreMode
  if (!VALID_MODES.has(mode)) throw new RoomError('Choose a valid game mode.', 422)

  const outcome = String(fields.outcome ?? 'won').trim().toLowerCase() as 'won' | 'milestone'
  if (!VALID_OUTCOMES.has(outcome)) throw new RoomError('Invalid match outcome.', 422)

  const mapName = String(fields.mapName ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120)
  if (!mapName) throw new RoomError('Provide a map or mission name.', 422)

  const score = clampInt(fields.score, 1, 999_999, 'score')
  const settlers = clampInt(fields.settlers ?? 0, 0, 50_000, 'settlers')
  const buildings = clampInt(fields.buildings ?? 0, 0, 5_000, 'buildings')
  const territory = clampInt(fields.territory ?? 0, 0, 1_048_576, 'territory')
  const goldBars = clampInt(fields.goldBars ?? 0, 0, 50_000, 'gold bars')
  const durationSeconds = clampInt(fields.durationSeconds ?? 0, 0, 864_000, 'duration')
  const checksum = String(fields.checksum ?? '').trim().replace(/[^a-f0-9]/gi, '').slice(0, 64)
  const rawSlot = typeof fields.campaignSlot === 'string' ? fields.campaignSlot.trim() : ''
  const campaignSlot = rawSlot && CAMPAIGN_BY_SLOT.has(rawSlot) ? rawSlot : ''
  const playerName = player.name.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 64) || 'Commander'

  let replayJson = ''
  if (typeof fields.replayJson === 'string' && fields.replayJson.trim()) {
    const candidate = fields.replayJson.trim()
    if (Buffer.byteLength(candidate, 'utf8') <= MAX_REPLAY_BYTES) {
      try {
        const parsed = JSON.parse(candidate)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if ((parsed as { format?: unknown }).format === 'settlers-replay' && Array.isArray((parsed as { checksums?: unknown }).checksums)) {
            const check = verifySubmittedReplayJson(candidate)
            if (!check.ok) {
              throw new RoomError(`Replay verification failed: ${check.reason || 'invalid checksum'}`, 422)
            }
          }
          replayJson = candidate
        }
      }
      catch (err) {
        if (err instanceof RoomError) throw err
        // Ignore malformed optional non-replay attachment
      }
    }
  }

  if (checksum) {
    const existing = await db.unsafe(
      `SELECT ${LIST_COLUMNS} FROM "highscores" WHERE "user_id" = ? AND "checksum" = ? AND "mode" = ? LIMIT 1`,
      [player.id, checksum, mode],
    ).execute() as unknown as RawRow[]
    if (existing[0]) {
      const rankRow = await db.unsafe(
        'SELECT COUNT(*) as above FROM "highscores" WHERE "score" > ? OR ("score" = ? AND "duration_seconds" < ?)',
        [existing[0].score, existing[0].score, existing[0].duration_seconds],
      ).execute() as unknown as { above: number }[]
      const rank = Number(rankRow[0]?.above ?? 0) + 1
      return { entry: toRecord(existing[0], rank), rank, duplicate: true }
    }
  }

  const now = new Date().toISOString()
  const inserted = await db.unsafe(
    `INSERT INTO "highscores" ("user_id", "player_name", "civilization", "mode", "map_name", "outcome", "score", "settlers", "buildings", "territory", "gold_bars", "duration_seconds", "checksum", "campaign_slot", "replay_json", "created_at", "updated_at")
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING ${LIST_COLUMNS}`,
    [player.id, playerName, civilization, mode, mapName, outcome, score, settlers, buildings, territory, goldBars, durationSeconds, checksum, campaignSlot, replayJson, now, now],
  ).execute() as unknown as RawRow[]

  const row = inserted[0]
  if (!row) throw new Error('Could not save highscore.')

  const rankRow = await db.unsafe(
    'SELECT COUNT(*) as above FROM "highscores" WHERE "score" > ? OR ("score" = ? AND "duration_seconds" < ?)',
    [row.score, row.score, row.duration_seconds],
  ).execute() as unknown as { above: number }[]
  const rank = Number(rankRow[0]?.above ?? 0) + 1

  return { entry: toRecord(row, rank), rank, duplicate: false }
}
