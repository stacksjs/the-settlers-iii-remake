import { Buffer } from 'node:buffer'
import { db, mutationCount } from '@stacksjs/database'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { importScenario } from '@stacksjs/ts-game-engine/editor/editor'
import { buildWorkshopPreview, type WorkshopPreview } from '../../resources/game/workshop-preview'
import type { WorkshopComment, WorkshopListResponse, WorkshopMapDetail, WorkshopMapSummary } from '../../resources/game/workshop'
import { getDailySpotlight } from '../Engagement/Store'
import { RoomError } from '../Multiplayer/Room'
import { assertCleanUgcText, assertUserNotMuted, getBlockedUserIdsFor } from '../Security/Moderation'
import { handleForUser, handlesForUsersBatch } from '../Social/Store'
import { checkWorkshopCreatorMilestones } from './Collections'

const MAX_SCENARIO_BYTES = 2 * 1024 * 1024

let schemaReady = false

function ensureWorkshopTables(): void {
  if (schemaReady) return
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "workshop_maps" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "author_name" TEXT NOT NULL,
      "title" TEXT NOT NULL,
      "description" TEXT NOT NULL DEFAULT '',
      "width" INTEGER NOT NULL DEFAULT 48,
      "height" INTEGER NOT NULL DEFAULT 48,
      "player_count" INTEGER NOT NULL DEFAULT 2,
      "goal_count" INTEGER NOT NULL DEFAULT 0,
      "tags" TEXT NOT NULL DEFAULT '',
      "scenario_json" TEXT NOT NULL,
      "preview_json" TEXT NOT NULL DEFAULT '',
      "upvotes" INTEGER NOT NULL DEFAULT 0,
      "plays" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  const cols = db.unsafe('PRAGMA table_info("workshop_maps")').execute() as unknown as { name: string }[]
  if (!cols.some(c => c.name === 'preview_json')) {
    db.unsafe('ALTER TABLE "workshop_maps" ADD COLUMN "preview_json" TEXT NOT NULL DEFAULT \'\'').execute()
  }
  if (!cols.some(c => c.name === 'version_num')) {
    db.unsafe('ALTER TABLE "workshop_maps" ADD COLUMN "version_num" INTEGER NOT NULL DEFAULT 1').execute()
  }
  if (!cols.some(c => c.name === 'changelog')) {
    db.unsafe('ALTER TABLE "workshop_maps" ADD COLUMN "changelog" TEXT NOT NULL DEFAULT \'\'').execute()
  }
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "workshop_map_votes" (
      "map_id" INTEGER NOT NULL,
      "user_id" INTEGER NOT NULL,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY ("map_id", "user_id")
    )
  `).execute()
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "workshop_comments" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "map_id" INTEGER NOT NULL,
      "user_id" INTEGER NOT NULL,
      "author_name" TEXT NOT NULL,
      "body" TEXT NOT NULL,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_workshop_comments_map" ON "workshop_comments" ("map_id", "id" DESC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_workshop_maps_upvotes" ON "workshop_maps" ("upvotes" DESC, "plays" DESC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_workshop_maps_players" ON "workshop_maps" ("player_count", "upvotes" DESC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_workshop_maps_user_id" ON "workshop_maps" ("user_id")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_workshop_maps_plays" ON "workshop_maps" ("plays" DESC)').execute()
  schemaReady = true
}

export function resetWorkshopSchemaCache(): void {
  schemaReady = false
}

interface RawMapRow {
  id: number
  user_id: number
  author_name: string
  title: string
  description: string
  width: number
  height: number
  player_count: number
  goal_count: number
  tags: string
  scenario_json?: string
  preview_json?: string
  upvotes: number
  plays: number
  version_num?: number
  changelog?: string
  created_at: string
}

function splitTags(raw: string): string[] {
  return raw
    .split(',')
    .map(part => part.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 6)
}

function normalizeTags(raw: unknown): string {
  const input = Array.isArray(raw) ? raw.join(',') : String(raw ?? '')
  const cleaned = Array.from(new Set(
    input
      .split(',')
      .map(t => t.replace(/[^a-z0-9 -]/gi, '').trim().toLowerCase().slice(0, 24))
      .filter(Boolean),
  )).slice(0, 6)
  return cleaned.join(', ')
}

function parsePreview(raw?: string): WorkshopPreview | undefined {
  if (!raw || raw.length < 10) return undefined
  try {
    const parsed = JSON.parse(raw) as WorkshopPreview
    if (parsed && typeof parsed.size === 'number' && typeof parsed.cells === 'string' && Array.isArray(parsed.starts)) return parsed
  }
  catch { /* ignore malformed preview */ }
  return undefined
}

function toSummary(
  row: RawMapRow,
  votedIds: Set<number>,
  handleMap?: Map<number, string>,
  spotlight?: { workshopMapId: number, playsToday: number } | null,
): WorkshopMapSummary {
  const authorName = String(row.author_name || 'Mapmaker')
  const userId = Number(row.user_id)
  const preview = parsePreview(row.preview_json)
  const id = Number(row.id)
  const isSpotlight = Boolean(spotlight && spotlight.workshopMapId === id)
  return {
    id,
    authorName,
    authorHandle: Number.isInteger(userId) && userId > 0
      ? (handleMap?.get(userId) ?? handleForUser(userId, authorName))
      : undefined,
    title: String(row.title || 'Untitled Map'),
    description: String(row.description || ''),
    width: Number(row.width) || 48,
    height: Number(row.height) || 48,
    playerCount: Number(row.player_count) || 2,
    goalCount: Number(row.goal_count) || 0,
    tags: splitTags(String(row.tags || '')),
    upvotes: Number(row.upvotes) || 0,
    plays: Number(row.plays) || 0,
    versionNum: Math.max(1, Number(row.version_num ?? 1)),
    ...(row.changelog ? { changelog: String(row.changelog) } : {}),
    upvoted: votedIds.has(id),
    ...(isSpotlight ? { isDailySpotlight: true, spotlightPlays: spotlight!.playsToday } : {}),
    ...(preview ? { preview } : {}),
    createdAt: String(row.created_at || ''),
  }
}

export function listWorkshopMaps(options: {
  q?: string
  players?: number
  sort?: string
  limit?: number
  userId?: number | null
} = {}): WorkshopListResponse {
  ensureWorkshopTables()
  const limit = Math.max(1, Math.min(60, Math.round(Number(options.limit) || 30)))
  const clauses: string[] = []
  const params: unknown[] = []

  const q = (options.q ?? '').trim().toLowerCase()
  if (q) {
    const escaped = q.replace(/[\\%_]/g, '\\$&')
    const pattern = `%${escaped}%`
    clauses.push('(LOWER("title") LIKE ? ESCAPE \'\\\' OR LOWER("description") LIKE ? ESCAPE \'\\\' OR LOWER("author_name") LIKE ? ESCAPE \'\\\' OR LOWER("tags") LIKE ? ESCAPE \'\\\')')
    params.push(pattern, pattern, pattern, pattern)
  }
  if (options.players && Number.isInteger(options.players) && options.players >= 1 && options.players <= 8) {
    clauses.push('"player_count" = ?')
    params.push(options.players)
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const orderBy = options.sort === 'newest'
    ? '"id" DESC'
    : options.sort === 'plays'
      ? '"plays" DESC, "upvotes" DESC, "id" DESC'
      : '"upvotes" DESC, "plays" DESC, "id" DESC'

  const rows = db.unsafe(
    `SELECT "id", "user_id", "author_name", "title", "description", "width", "height", "player_count", "goal_count", "tags", "preview_json", "upvotes", "plays", "version_num", "changelog", "created_at"
     FROM "workshop_maps" ${where} ORDER BY ${orderBy} LIMIT ?`,
    [...params, limit],
  ).execute() as unknown as RawMapRow[]

  const totals = db.unsafe(
    'SELECT COUNT(*) as total FROM "workshop_maps"',
  ).execute() as unknown as { total: number }[]

  const votedIds = new Set<number>()
  if (options.userId && Number.isInteger(options.userId) && rows.length) {
    const votes = db.unsafe(
      'SELECT "map_id" FROM "workshop_map_votes" WHERE "user_id" = ?',
      [options.userId],
    ).execute() as unknown as { map_id: number }[]
    for (const v of votes) votedIds.add(Number(v.map_id))
  }

  const handleMap = handlesForUsersBatch(
    rows.map(r => ({ userId: Number(r.user_id), fallbackName: String(r.author_name || 'Mapmaker') })),
  )
  let spotlight: { workshopMapId: number, playsToday: number } | null = null
  try {
    const sp = getDailySpotlight()
    if (sp) spotlight = { workshopMapId: sp.workshopMapId, playsToday: sp.plays }
  }
  catch { /* engagement tables may be empty */ }

  return {
    maps: rows.map(row => toSummary(row, votedIds, handleMap, spotlight)),
    total: Number(totals[0]?.total ?? 0),
  }
}

export function getWorkshopMap(id: number, userId?: number | null): WorkshopMapDetail {
  ensureWorkshopTables()
  if (!Number.isInteger(id) || id < 1) throw new RoomError('Invalid workshop map ID.', 404)
  const rows = db.unsafe(
    'SELECT * FROM "workshop_maps" WHERE "id" = ? LIMIT 1',
    [id],
  ).execute() as unknown as RawMapRow[]
  const row = rows[0]
  if (!row) throw new RoomError('Workshop map not found.', 404)

  const votedIds = new Set<number>()
  if (userId && Number.isInteger(userId)) {
    const vote = db.unsafe(
      'SELECT "map_id" FROM "workshop_map_votes" WHERE "map_id" = ? AND "user_id" = ? LIMIT 1',
      [id, userId],
    ).execute() as unknown as { map_id: number }[]
    if (vote[0]) votedIds.add(id)
  }

  return {
    ...toSummary(row, votedIds),
    scenarioJson: String(row.scenario_json || ''),
  }
}

export async function publishWorkshopMap(
  player: { id: number, name: string },
  fields: Record<string, unknown>,
): Promise<WorkshopMapDetail> {
  ensureWorkshopTables()
  const rawJson = typeof fields.scenarioJson === 'string' ? fields.scenarioJson.trim() : ''
  if (!rawJson) throw new RoomError('Provide exported scenario JSON to publish.', 422)
  if (Buffer.byteLength(rawJson, 'utf8') > MAX_SCENARIO_BYTES) throw new RoomError('Scenario exceeds the 2 MB Workshop size limit.', 422)

  // Validate against the live Settlers III engine schema before storing.
  let doc: ReturnType<typeof importScenario>
  try {
    doc = importScenario(rawJson, GOLD_ENGINEERING)
  }
  catch (err) {
    throw new RoomError(err instanceof Error ? err.message : 'Scenario JSON is not valid.', 422)
  }

  const title = assertCleanUgcText(String(fields.title ?? doc.name ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120), 'Map title')
  if (title.length < 2) throw new RoomError('Give your map a title of at least 2 characters.', 422)

  const description = assertCleanUgcText(String(fields.description ?? '').replace(/\r/g, '').trim().slice(0, 600), 'Map description')
  const tags = normalizeTags(fields.tags)
  const authorName = player.name.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 64) || 'Mapmaker'
  const goalCount = doc.mission?.objectives.filter(o => o.player === 1).length ?? 0
  const previewJson = JSON.stringify(buildWorkshopPreview(doc))
  const changelog = String(fields.changelog ?? '').replace(/\r/g, '').trim().slice(0, 240)
  const updateMapId = fields.updateMapId !== undefined && fields.updateMapId !== null && fields.updateMapId !== '' ? Number(fields.updateMapId) : 0
  const now = new Date().toISOString()

  if (Number.isInteger(updateMapId) && updateMapId > 0) {
    const existing = await db.unsafe('SELECT * FROM "workshop_maps" WHERE "id" = ? LIMIT 1', [updateMapId]).execute() as unknown as RawMapRow[]
    const prior = existing[0]
    if (!prior) throw new RoomError('Workshop map to update was not found.', 404)
    if (Number(prior.user_id) !== player.id) throw new RoomError('Only the map author can publish a new version.', 403)
    const nextVer = Math.max(1, Number(prior.version_num ?? 1)) + 1
    await db.unsafe(
      `UPDATE "workshop_maps"
       SET "title" = ?, "description" = ?, "width" = ?, "height" = ?, "player_count" = ?, "goal_count" = ?, "tags" = ?, "scenario_json" = ?, "preview_json" = ?, "version_num" = ?, "changelog" = ?, "updated_at" = ?
       WHERE "id" = ?`,
      [title, description, doc.width, doc.height, doc.players.length, goalCount, tags, rawJson, previewJson, nextVer, changelog, now, updateMapId],
    ).execute()
    return getWorkshopMap(updateMapId, player.id)
  }

  const inserted = await db.unsafe(
    `INSERT INTO "workshop_maps" ("user_id", "author_name", "title", "description", "width", "height", "player_count", "goal_count", "tags", "scenario_json", "preview_json", "version_num", "changelog", "upvotes", "plays", "created_at", "updated_at")
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, 0, ?, ?)
     RETURNING *`,
    [player.id, authorName, title, description, doc.width, doc.height, doc.players.length, goalCount, tags, rawJson, previewJson, changelog, now, now],
  ).execute() as unknown as RawMapRow[]
  const row = inserted[0]
  if (!row) throw new Error('Could not save workshop map.')

  return {
    ...toSummary(row, new Set()),
    scenarioJson: String(row.scenario_json || ''),
  }
}

export async function upvoteWorkshopMap(id: number, userId: number): Promise<{ id: number, upvotes: number, upvoted: boolean }> {
  ensureWorkshopTables()
  if (!Number.isInteger(id) || id < 1) throw new RoomError('Invalid workshop map ID.', 404)
  const exists = await db.unsafe('SELECT "id" FROM "workshop_maps" WHERE "id" = ? LIMIT 1', [id]).execute() as unknown as { id: number }[]
  if (!exists[0]) throw new RoomError('Workshop map not found.', 404)

  const now = new Date().toISOString()
  // Atomic toggle without read-then-write duplicate-PK race
  const ins = await db.unsafe(
    'INSERT OR IGNORE INTO "workshop_map_votes" ("map_id", "user_id", "created_at") VALUES (?, ?, ?)',
    [id, userId, now],
  ).execute()
  let upvoted: boolean
  if (mutationCount(ins) > 0) {
    upvoted = true
  }
  else {
    await db.unsafe('DELETE FROM "workshop_map_votes" WHERE "map_id" = ? AND "user_id" = ?', [id, userId]).execute()
    upvoted = false
  }

  const countRow = await db.unsafe('SELECT COUNT(*) as cnt FROM "workshop_map_votes" WHERE "map_id" = ?', [id]).execute() as unknown as { cnt: number }[]
  const upvotes = Number(countRow[0]?.cnt ?? 0)
  await db.unsafe('UPDATE "workshop_maps" SET "upvotes" = ?, "updated_at" = ? WHERE "id" = ?', [upvotes, now, id]).execute()
  if (upvoted) void checkWorkshopCreatorMilestones(id).catch(() => {})

  return { id, upvotes, upvoted }
}

const workshopPlayDedup = new Map<string, number>()

export async function recordWorkshopPlay(
  id: number,
  options: { userId?: number | null, clientIp?: string } = {},
): Promise<{ id: number, plays: number, counted: boolean }> {
  ensureWorkshopTables()
  if (!Number.isInteger(id) || id < 1) throw new RoomError('Invalid workshop map ID.', 404)
  const existing = await db.unsafe('SELECT "plays" FROM "workshop_maps" WHERE "id" = ? LIMIT 1', [id]).execute() as unknown as { plays: number }[]
  if (!existing[0]) throw new RoomError('Workshop map not found.', 404)

  // V7: Deduplicate play counts per (map, user/IP, UTC day) to block curl play-count & milestone farming
  const now = new Date()
  const dayKey = now.toISOString().slice(0, 10)
  const actorKey = options.userId && options.userId > 0 ? `u:${options.userId}` : `ip:${(options.clientIp || 'anon').slice(0, 48)}`
  const dedupKey = `${id}:${actorKey}:${dayKey}`
  if (workshopPlayDedup.size > 5000) {
    const cutoff = now.getTime() - 24 * 3_600_000
    for (const [k, ts] of workshopPlayDedup) if (ts < cutoff) workshopPlayDedup.delete(k)
  }
  if (workshopPlayDedup.has(dedupKey)) {
    return { id, plays: Number(existing[0].plays) || 0, counted: false }
  }
  workshopPlayDedup.set(dedupKey, now.getTime())

  const updated = await db.unsafe(
    'UPDATE "workshop_maps" SET "plays" = "plays" + 1, "updated_at" = ? WHERE "id" = ? RETURNING "plays"',
    [now.toISOString(), id],
  ).execute() as unknown as { plays: number }[]
  if (!updated[0]) throw new RoomError('Workshop map not found.', 404)
  if (options.userId && options.userId > 0) {
    void checkWorkshopCreatorMilestones(id).catch(() => {})
  }
  return { id, plays: Number(updated[0].plays) || 0, counted: true }
}

export function listWorkshopComments(mapId: number, limit = 40, viewerId?: number | null): WorkshopComment[] {
  ensureWorkshopTables()
  if (!Number.isInteger(mapId) || mapId < 1) throw new RoomError('Invalid workshop map ID.', 404)
  const cap = Math.max(1, Math.min(100, Math.round(limit)))
  const blocked = getBlockedUserIdsFor(viewerId)
  const rows = (db.unsafe(
    'SELECT "id", "map_id", "user_id", "author_name", "body", "created_at" FROM "workshop_comments" WHERE "map_id" = ? ORDER BY "id" DESC LIMIT ?',
    [mapId, cap],
  ).execute() as unknown as { id: number, map_id: number, user_id: number, author_name: string, body: string, created_at: string }[])
    .filter(r => !blocked.has(Number(r.user_id)))
  const handleMap = handlesForUsersBatch(
    rows.map(r => ({ userId: Number(r.user_id), fallbackName: String(r.author_name || 'Commander') })),
  )
  return rows.map((row) => {
    const authorName = String(row.author_name || 'Commander')
    const userId = Number(row.user_id)
    return {
      id: Number(row.id),
      mapId: Number(row.map_id),
      authorName,
      authorHandle: Number.isInteger(userId) && userId > 0 ? handleMap.get(userId) : undefined,
      body: String(row.body || ''),
      createdAt: String(row.created_at || ''),
    }
  })
}

export async function addWorkshopComment(mapId: number, player: { id: number, name: string }, rawBody: string): Promise<WorkshopComment> {
  ensureWorkshopTables()
  assertUserNotMuted(player.id)
  if (!Number.isInteger(mapId) || mapId < 1) throw new RoomError('Invalid workshop map ID.', 404)
  const exists = await db.unsafe('SELECT "id" FROM "workshop_maps" WHERE "id" = ? LIMIT 1', [mapId]).execute() as unknown as { id: number }[]
  if (!exists[0]) throw new RoomError('Workshop map not found.', 404)
  const body = assertCleanUgcText(rawBody.replace(/\r/g, '').trim().slice(0, 400), 'Comment')
  if (body.length < 2) throw new RoomError('Comment must be at least 2 characters long.', 422)
  const authorName = player.name.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 64) || 'Commander'
  const now = new Date().toISOString()
  const inserted = await db.unsafe(
    'INSERT INTO "workshop_comments" ("map_id", "user_id", "author_name", "body", "created_at") VALUES (?, ?, ?, ?, ?) RETURNING "id", "map_id", "user_id", "author_name", "body", "created_at"',
    [mapId, player.id, authorName, body, now],
  ).execute() as unknown as { id: number, map_id: number, user_id: number, author_name: string, body: string, created_at: string }[]
  const row = inserted[0]!
  return {
    id: Number(row.id),
    mapId: Number(row.map_id),
    authorName,
    authorHandle: handleForUser(player.id, authorName),
    body: String(row.body),
    createdAt: String(row.created_at),
  }
}

export async function deleteWorkshopMap(id: number, actorUserId: number, isModerator = false): Promise<{ ok: true, id: number }> {
  ensureWorkshopTables()
  if (!Number.isInteger(id) || id < 1) throw new RoomError('Invalid workshop map ID.', 404)
  const rows = await db.unsafe('SELECT "id", "user_id" FROM "workshop_maps" WHERE "id" = ? LIMIT 1', [id]).execute() as unknown as { id: number, user_id: number }[]
  if (!rows?.[0]) throw new RoomError('Workshop map not found.', 404)
  if (!isModerator && Number(rows[0].user_id) !== actorUserId) {
    throw new RoomError('Only the map author or a moderator can delete this map.', 403)
  }
  await db.unsafe('DELETE FROM "workshop_comments" WHERE "map_id" = ?', [id]).execute()
  await db.unsafe('DELETE FROM "workshop_map_votes" WHERE "map_id" = ?', [id]).execute()
  await db.unsafe('DELETE FROM "workshop_maps" WHERE "id" = ?', [id]).execute()
  return { ok: true, id }
}

export async function deleteWorkshopComment(commentId: number, actorUserId: number, isModerator = false): Promise<{ ok: true, id: number }> {
  ensureWorkshopTables()
  if (!Number.isInteger(commentId) || commentId < 1) throw new RoomError('Invalid comment ID.', 404)
  const rows = await db.unsafe('SELECT "id", "user_id" FROM "workshop_comments" WHERE "id" = ? LIMIT 1', [commentId]).execute() as unknown as { id: number, user_id: number }[]
  if (!rows?.[0]) throw new RoomError('Comment not found.', 404)
  if (!isModerator && Number(rows[0].user_id) !== actorUserId) {
    throw new RoomError('Only the comment author or a moderator can delete this comment.', 403)
  }
  await db.unsafe('DELETE FROM "workshop_comments" WHERE "id" = ?', [commentId]).execute()
  return { ok: true, id: commentId }
}
