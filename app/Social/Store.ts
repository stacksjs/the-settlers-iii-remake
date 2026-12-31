import { db } from '@stacksjs/database'
import { dispatch } from '@stacksjs/events'
import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { HighscoreRecord, ScoreMode } from '../../resources/game/highscore'
import { chatText } from '../../resources/game/match-chat'
import { SEASON_TITLE_LABELS } from '../../resources/game/seasons'
import type {
  BannerStyle,
  BlockedPlayerItem,
  DirectMessage,
  FriendItem,
  FriendRequestItem,
  FriendshipStatus,
  FriendsOverview,
  PlayerProfileSummary,
  PublicProfileDetail,
  RankedMatchEntry,
  RoomInviteItem,
} from '../../resources/game/social'
import { computeCommanderBadges, computeCommanderRank, rankDivisionForElo, rankTierForElo, sanitizeHandle } from '../../resources/game/social'
import { ensureSqliteTunedSync } from '../Database/SqliteTuning'
import { readGuildWeeklyRenown, readProfileEngagementExtras, readProfileEngagementExtrasBatch, syncPlayerDeeds, type ProfileEngagementExtras } from '../Engagement/Store'
import { recordRetentionMilestone } from '../Engagement/Telemetry'
import { RoomError } from '../Multiplayer/Room'
import { assertCleanUgcText, assertUserNotMuted, getBlockedUserIdsFor } from '../Security/Moderation'
import { listRankedSeasonArchives } from './RankedSeasons'

const VALID_RACES = new Set<Race>(['roman', 'egyptian', 'asian', 'amazon'])
const BASE_BANNERS = new Set<BannerStyle>(['imperial', 'nile', 'jade', 'amazon'])
const VALID_BANNERS = new Set<BannerStyle>(['imperial', 'nile', 'jade', 'amazon', 'olympus', 'pharaoh', 'celestial', 'grove', 'obsidian'])
const VALID_MODES = new Set<ScoreMode>(['campaign', 'skirmish', 'multiplayer', 'original', 'sandbox'])
const ONLINE_WINDOW_MS = 5 * 60_000
const DM_MAX_LENGTH = 320
const DM_RATE_WINDOW_MS = 10_000
const DM_RATE_LIMIT = 12

const dmSentWindow = new Map<number, number[]>()

function pruneDmRateWindow(nowMs: number): void {
  if (dmSentWindow.size <= 250) return
  for (const [uid, times] of dmSentWindow) {
    const fresh = times.filter(at => nowMs - at < DM_RATE_WINDOW_MS)
    if (fresh.length === 0) dmSentWindow.delete(uid)
    else dmSentWindow.set(uid, fresh)
  }
}

let schemaReady = false

/** Optional hook wired by Rooms so friends can see active joinable lobbies without circular imports. */
let activeLobbyLookup: ((userId: number) => string | null) | null = null
let activeRoomExistsLookup: ((code: string) => boolean) | null = null

export function registerRoomPresenceHooks(hooks: {
  activeLobbyForUser: (userId: number) => string | null
  isRoomJoinable: (code: string) => boolean
}): void {
  activeLobbyLookup = hooks.activeLobbyForUser
  activeRoomExistsLookup = hooks.isRoomJoinable
}

export function resetSocialSchemaCache(): void {
  schemaReady = false
  dmSentWindow.clear()
}

export function ensureSocialTables(): void {
  if (schemaReady) return
  ensureSqliteTunedSync()
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "player_profiles" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL UNIQUE,
      "handle" TEXT NOT NULL UNIQUE,
      "display_name" TEXT NOT NULL,
      "favorite_civ" TEXT NOT NULL DEFAULT 'roman',
      "motto" TEXT NOT NULL DEFAULT '',
      "bio" TEXT NOT NULL DEFAULT '',
      "banner_style" TEXT NOT NULL DEFAULT 'imperial',
      "is_public" INTEGER NOT NULL DEFAULT 1,
      "allow_friend_requests" INTEGER NOT NULL DEFAULT 1,
      "status_message" TEXT NOT NULL DEFAULT '',
      "elo_rating" INTEGER NOT NULL DEFAULT 1200,
      "ranked_wins" INTEGER NOT NULL DEFAULT 0,
      "ranked_losses" INTEGER NOT NULL DEFAULT 0,
      "last_seen_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  const pCols = db.unsafe('PRAGMA table_info("player_profiles")').execute() as unknown as { name: string }[]
  const pNames = new Set(pCols.map(c => c.name))
  if (!pNames.has('elo_rating')) db.unsafe('ALTER TABLE "player_profiles" ADD COLUMN "elo_rating" INTEGER NOT NULL DEFAULT 1200').execute()
  if (!pNames.has('ranked_wins')) db.unsafe('ALTER TABLE "player_profiles" ADD COLUMN "ranked_wins" INTEGER NOT NULL DEFAULT 0').execute()
  if (!pNames.has('ranked_losses')) db.unsafe('ALTER TABLE "player_profiles" ADD COLUMN "ranked_losses" INTEGER NOT NULL DEFAULT 0').execute()
  if (!pNames.has('guild_tag')) db.unsafe('ALTER TABLE "player_profiles" ADD COLUMN "guild_tag" TEXT NOT NULL DEFAULT \'\'').execute()
  if (!pNames.has('guild_tag_changed_at')) db.unsafe('ALTER TABLE "player_profiles" ADD COLUMN "guild_tag_changed_at" TEXT NOT NULL DEFAULT \'\'').execute()
  if (!pNames.has('equipped_title')) db.unsafe('ALTER TABLE "player_profiles" ADD COLUMN "equipped_title" TEXT NOT NULL DEFAULT \'\'').execute()
  if (!pNames.has('equipped_frame')) db.unsafe('ALTER TABLE "player_profiles" ADD COLUMN "equipped_frame" TEXT NOT NULL DEFAULT \'\'').execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_profiles_user_id" ON "player_profiles" ("user_id")').execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_profiles_handle" ON "player_profiles" ("handle")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_player_profiles_guild_tag" ON "player_profiles" ("guild_tag")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "friendships" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "requester_id" INTEGER NOT NULL,
      "addressee_id" INTEGER NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'pending',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_friendships_pair" ON "friendships" ("requester_id", "addressee_id")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_friendships_addressee" ON "friendships" ("addressee_id", "status")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_friendships_requester" ON "friendships" ("requester_id", "status")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "direct_messages" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "sender_id" INTEGER NOT NULL,
      "recipient_id" INTEGER NOT NULL,
      "body" TEXT NOT NULL,
      "room_code" TEXT NOT NULL DEFAULT '',
      "read_at" TEXT,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_dm_pair" ON "direct_messages" ("sender_id", "recipient_id", "id")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_dm_unread" ON "direct_messages" ("recipient_id", "read_at")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "room_invites" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "room_code" TEXT NOT NULL,
      "sender_id" INTEGER NOT NULL,
      "recipient_id" INTEGER NOT NULL,
      "note" TEXT NOT NULL DEFAULT '',
      "dismissed" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_room_invites_recipient" ON "room_invites" ("recipient_id", "dismissed", "id")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "ranked_match_history" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "opponent_user_id" INTEGER NOT NULL DEFAULT 0,
      "opponent_name" TEXT NOT NULL DEFAULT 'Rival',
      "result" TEXT NOT NULL,
      "elo_before" INTEGER NOT NULL,
      "elo_after" INTEGER NOT NULL,
      "delta" INTEGER NOT NULL,
      "map_name" TEXT NOT NULL DEFAULT 'Ranked Match',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  const rCols = db.unsafe('PRAGMA table_info("ranked_match_history")').execute() as unknown as { name: string }[]
  if (!rCols.some(c => c.name === 'opponent_user_id')) {
    db.unsafe('ALTER TABLE "ranked_match_history" ADD COLUMN "opponent_user_id" INTEGER NOT NULL DEFAULT 0').execute()
  }
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_ranked_history_user" ON "ranked_match_history" ("user_id", "id" DESC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_ranked_history_h2h" ON "ranked_match_history" ("user_id", "opponent_user_id")').execute()

  schemaReady = true
}

interface RawProfile {
  id: number
  user_id: number
  handle: string
  display_name: string
  favorite_civ: string
  motto: string
  bio: string
  banner_style: string
  is_public: number
  allow_friend_requests: number
  status_message: string
  elo_rating?: number
  ranked_wins?: number
  ranked_losses?: number
  guild_tag?: string
  guild_tag_changed_at?: string
  equipped_title?: string
  equipped_frame?: string
  last_seen_at: string
  created_at: string
  updated_at: string
}

interface RawFriendship {
  id: number
  requester_id: number
  addressee_id: number
  status: 'pending' | 'accepted' | 'blocked'
  created_at: string
  updated_at: string
}

interface RawHighscore {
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
  created_at: string
}

interface RawDirectMessage {
  id: number
  sender_id: number
  recipient_id: number
  body: string
  room_code: string
  read_at: string | null
  created_at: string
}

function cleanText(value: unknown, max: number): string {
  return chatText(String(value ?? '')).slice(0, max)
}

function uniqueHandle(baseName: string, userId: number): string {
  const base = sanitizeHandle(baseName) || `commander-${userId}`
  const existing = db.unsafe('SELECT "user_id" FROM "player_profiles" WHERE "handle" = ? LIMIT 1', [base]).execute() as unknown as { user_id: number }[]
  if (!existing[0] || Number(existing[0].user_id) === userId) return base
  for (let suffix = 2; suffix < 999; suffix++) {
    const candidate = `${base.slice(0, 23)}-${suffix}`
    const hit = db.unsafe('SELECT "user_id" FROM "player_profiles" WHERE "handle" = ? LIMIT 1', [candidate]).execute() as unknown as { user_id: number }[]
    if (!hit[0] || Number(hit[0].user_id) === userId) return candidate
  }
  return `commander-${userId}`
}

/** Ensures a user row has a companion profile row and refreshes last_seen_at when active. */
export function ensurePlayerProfile(player: { id: number, name: string }, touch = false): RawProfile {
  ensureSocialTables()
  const existing = db.unsafe('SELECT * FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [player.id]).execute() as unknown as RawProfile[]
  const now = new Date().toISOString()
  if (existing[0]) {
    if (touch) {
      db.unsafe('UPDATE "player_profiles" SET "last_seen_at" = ? WHERE "user_id" = ?', [now, player.id]).execute()
      return { ...existing[0], last_seen_at: now }
    }
    return existing[0]
  }
  const displayName = cleanText(player.name, 64) || `Commander ${player.id}`
  const handle = uniqueHandle(displayName, player.id)
  db.unsafe(
    `INSERT INTO "player_profiles" ("user_id", "handle", "display_name", "favorite_civ", "motto", "bio", "banner_style", "is_public", "allow_friend_requests", "status_message", "last_seen_at", "created_at", "updated_at")
     VALUES (?, ?, ?, 'roman', '', '', 'imperial', 1, 1, '', ?, ?, ?)`,
    [player.id, handle, displayName, now, now, now],
  ).execute()
  const created = db.unsafe('SELECT * FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [player.id]).execute() as unknown as RawProfile[]
  if (!created[0]) throw new Error('Could not initialize player profile.')
  return created[0]
}

let lastBackfillAt = 0

/** Syncs any existing `users` or `highscores` accounts into `player_profiles` at most once per 60s. */
function backfillProfilesFromUsersAndScores(force = false): void {
  ensureSocialTables()
  const now = Date.now()
  if (!force && now - lastBackfillAt < 60_000) return
  lastBackfillAt = now
  try {
    const users = db.unsafe('SELECT "id", "name" FROM "users" WHERE "id" NOT IN (SELECT "user_id" FROM "player_profiles") LIMIT 200').execute() as unknown as { id: number, name: string | null }[]
    for (const u of users) {
      if (Number.isInteger(Number(u.id)) && Number(u.id) > 0) {
        ensurePlayerProfile({ id: Number(u.id), name: String(u.name || `Commander ${u.id}`) }, false)
      }
    }
  }
  catch { /* users table may not exist in isolated unit tests */ }
  try {
    const scorers = db.unsafe('SELECT DISTINCT "user_id", "player_name" FROM "highscores" WHERE "user_id" NOT IN (SELECT "user_id" FROM "player_profiles") LIMIT 200').execute() as unknown as { user_id: number, player_name: string }[]
    for (const s of scorers) {
      if (Number.isInteger(Number(s.user_id)) && Number(s.user_id) > 0) {
        ensurePlayerProfile({ id: Number(s.user_id), name: String(s.player_name || `Commander ${s.user_id}`) }, false)
      }
    }
  }
  catch { /* highscores table may not exist yet */ }
}

export function handleForUser(userId: number, fallbackName = 'Commander'): string {
  ensureSocialTables()
  const row = db.unsafe('SELECT "handle" FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as { handle: string }[]
  if (row[0]?.handle) return row[0].handle
  return ensurePlayerProfile({ id: userId, name: fallbackName }, false).handle
}

export function handlesForUsersBatch(entries: readonly { userId: number, fallbackName?: string }[]): Map<number, string> {
  ensureSocialTables()
  const out = new Map<number, string>()
  const uniqueIds = Array.from(new Set(entries.map(e => Number(e.userId)).filter(id => Number.isInteger(id) && id > 0)))
  if (!uniqueIds.length) return out
  const placeholders = uniqueIds.map(() => '?').join(', ')
  const rows = db.unsafe(
    `SELECT "user_id", "handle" FROM "player_profiles" WHERE "user_id" IN (${placeholders})`,
    uniqueIds,
  ).execute() as unknown as { user_id: number, handle: string }[]
  for (const r of rows) {
    if (r.handle) out.set(Number(r.user_id), String(r.handle))
  }
  for (const entry of entries) {
    const uid = Number(entry.userId)
    if (Number.isInteger(uid) && uid > 0 && !out.has(uid)) {
      out.set(uid, ensurePlayerProfile({ id: uid, name: entry.fallbackName || 'Commander' }, false).handle)
    }
  }
  return out
}

function readUserStatsBatch(userIds: readonly number[]): Map<number, ReturnType<typeof readUserStats>> {
  const out = new Map<number, ReturnType<typeof readUserStats>>()
  const uniqueIds = Array.from(new Set(userIds.filter(id => Number.isInteger(id) && id > 0)))
  const emptyStats = (): ReturnType<typeof readUserStats> => ({
    bestScore: 0,
    victories: 0,
    matchesRecorded: 0,
    civCounts: { roman: 0, egyptian: 0, asian: 0, amazon: 0 },
    totalSettlers: 0,
    totalBuildings: 0,
    totalGold: 0,
    maxSettlers: 0,
    maxBuildings: 0,
    maxGold: 0,
    fastestWinSeconds: null,
    recentScores: [],
  })
  for (const id of uniqueIds) out.set(id, emptyStats())
  if (!uniqueIds.length) return out
  try {
    const placeholders = uniqueIds.map(() => '?').join(', ')
    const rows = db.unsafe(
      `SELECT "user_id", "civilization", "outcome", "score", "settlers", "buildings", "gold_bars", "duration_seconds"
       FROM "highscores" WHERE "user_id" IN (${placeholders})`,
      uniqueIds,
    ).execute() as unknown as Array<{
      user_id: number
      civilization: string
      outcome: string
      score: number
      settlers: number
      buildings: number
      gold_bars: number
      duration_seconds: number
    }>
    for (const r of rows) {
      const s = out.get(Number(r.user_id))
      if (!s) continue
      const score = Number(r.score) || 0
      const settlers = Number(r.settlers) || 0
      const buildings = Number(r.buildings) || 0
      const gold = Number(r.gold_bars) || 0
      const duration = Number(r.duration_seconds) || 0
      s.matchesRecorded++
      if (score > s.bestScore) s.bestScore = score
      if (r.outcome === 'won') {
        s.victories++
        if (duration > 0 && (s.fastestWinSeconds === null || duration < s.fastestWinSeconds)) s.fastestWinSeconds = duration
      }
      s.totalSettlers += settlers
      s.totalBuildings += buildings
      s.totalGold += gold
      if (settlers > s.maxSettlers) s.maxSettlers = settlers
      if (buildings > s.maxBuildings) s.maxBuildings = buildings
      if (gold > s.maxGold) s.maxGold = gold
      if (VALID_RACES.has(r.civilization as Race)) s.civCounts[r.civilization as Race]++
    }
  }
  catch { /* highscores table may not exist yet */ }
  return out
}

function friendCountsBatch(userIds: readonly number[]): Map<number, number> {
  const out = new Map<number, number>()
  const uniqueIds = Array.from(new Set(userIds.filter(id => Number.isInteger(id) && id > 0)))
  for (const id of uniqueIds) out.set(id, 0)
  if (!uniqueIds.length) return out
  const placeholders = uniqueIds.map(() => '?').join(', ')
  const rows = db.unsafe(
    `SELECT "requester_id", "addressee_id" FROM "friendships"
     WHERE "status" = 'accepted' AND ("requester_id" IN (${placeholders}) OR "addressee_id" IN (${placeholders}))`,
    [...uniqueIds, ...uniqueIds],
  ).execute() as unknown as Array<{ requester_id: number, addressee_id: number }>
  for (const r of rows) {
    const req = Number(r.requester_id)
    const add = Number(r.addressee_id)
    if (out.has(req)) out.set(req, (out.get(req) ?? 0) + 1)
    if (out.has(add)) out.set(add, (out.get(add) ?? 0) + 1)
  }
  return out
}

function relationsForViewerBatch(viewerId: number | null, userIds: readonly number[]): Map<number, { status: FriendshipStatus, friendshipId: number | null }> {
  const out = new Map<number, { status: FriendshipStatus, friendshipId: number | null }>()
  for (const id of userIds) {
    out.set(id, viewerId && viewerId === id ? { status: 'self', friendshipId: null } : { status: 'none', friendshipId: null })
  }
  if (!viewerId || !userIds.length) return out
  const rows = db.unsafe(
    'SELECT * FROM "friendships" WHERE "requester_id" = ? OR "addressee_id" = ?',
    [viewerId, viewerId],
  ).execute() as unknown as RawFriendship[]
  for (const rel of rows) {
    const req = Number(rel.requester_id)
    const add = Number(rel.addressee_id)
    const other: number = req === viewerId ? add : req
    if (!out.has(other) || other === viewerId) continue
    if (rel.status === 'accepted') out.set(other, { status: 'friend', friendshipId: Number(rel.id) })
    else if (rel.status === 'blocked') out.set(other, { status: req === viewerId ? 'blocked' : 'blocked_by', friendshipId: Number(rel.id) })
    else out.set(other, { status: req === viewerId ? 'outgoing' : 'incoming', friendshipId: Number(rel.id) })
  }
  return out
}

function readUserStats(userId: number): {
  bestScore: number
  victories: number
  matchesRecorded: number
  civCounts: Record<Race, number>
  totalSettlers: number
  totalBuildings: number
  totalGold: number
  maxSettlers: number
  maxBuildings: number
  maxGold: number
  fastestWinSeconds: number | null
  recentScores: HighscoreRecord[]
} {
  const civCounts: Record<Race, number> = { roman: 0, egyptian: 0, asian: 0, amazon: 0 }
  try {
    const rows = db.unsafe(
      'SELECT * FROM "highscores" WHERE "user_id" = ? ORDER BY "score" DESC, "duration_seconds" ASC LIMIT 50',
      [userId],
    ).execute() as unknown as RawHighscore[]
    let bestScore = 0
    let victories = 0
    let totalSettlers = 0
    let totalBuildings = 0
    let totalGold = 0
    let maxSettlers = 0
    let maxBuildings = 0
    let maxGold = 0
    let fastestWinSeconds: number | null = null

    for (const r of rows) {
      const score = Number(r.score) || 0
      const settlers = Number(r.settlers) || 0
      const buildings = Number(r.buildings) || 0
      const gold = Number(r.gold_bars) || 0
      const duration = Number(r.duration_seconds) || 0
      if (score > bestScore) bestScore = score
      if (r.outcome === 'won') {
        victories++
        if (duration > 0 && (fastestWinSeconds === null || duration < fastestWinSeconds)) fastestWinSeconds = duration
      }
      totalSettlers += settlers
      totalBuildings += buildings
      totalGold += gold
      if (settlers > maxSettlers) maxSettlers = settlers
      if (buildings > maxBuildings) maxBuildings = buildings
      if (gold > maxGold) maxGold = gold
      if (VALID_RACES.has(r.civilization as Race)) civCounts[r.civilization as Race]++
    }

    const recentScores: HighscoreRecord[] = rows.slice(0, 12).map((r, idx) => ({
      id: Number(r.id),
      rank: idx + 1,
      playerName: String(r.player_name || 'Commander'),
      civilization: (VALID_RACES.has(r.civilization as Race) ? r.civilization : 'roman') as Race,
      mode: (VALID_MODES.has(r.mode as ScoreMode) ? r.mode : 'skirmish') as ScoreMode,
      mapName: String(r.map_name || 'Generated landscape'),
      outcome: r.outcome === 'milestone' ? 'milestone' : 'won',
      score: Number(r.score) || 0,
      settlers: Number(r.settlers) || 0,
      buildings: Number(r.buildings) || 0,
      territory: Number(r.territory) || 0,
      goldBars: Number(r.gold_bars) || 0,
      durationSeconds: Number(r.duration_seconds) || 0,
      createdAt: String(r.created_at || ''),
    }))

    return {
      bestScore,
      victories,
      matchesRecorded: rows.length,
      civCounts,
      totalSettlers,
      totalBuildings,
      totalGold,
      maxSettlers,
      maxBuildings,
      maxGold,
      fastestWinSeconds,
      recentScores,
    }
  }
  catch {
    return {
      bestScore: 0,
      victories: 0,
      matchesRecorded: 0,
      civCounts,
      totalSettlers: 0,
      totalBuildings: 0,
      totalGold: 0,
      maxSettlers: 0,
      maxBuildings: 0,
      maxGold: 0,
      fastestWinSeconds: null,
      recentScores: [],
    }
  }
}

function friendCountOf(userId: number): number {
  const rows = db.unsafe(
    'SELECT COUNT(*) as cnt FROM "friendships" WHERE "status" = \'accepted\' AND ("requester_id" = ? OR "addressee_id" = ?)',
    [userId, userId],
  ).execute() as unknown as { cnt: number }[]
  return Number(rows[0]?.cnt ?? 0)
}

function escapeSqlLike(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&')
}

function findRelation(a: number, b: number): RawFriendship | null {
  const rows = db.unsafe(
    `SELECT * FROM "friendships"
     WHERE ("requester_id" = ? AND "addressee_id" = ?) OR ("requester_id" = ? AND "addressee_id" = ?)
     ORDER BY CASE WHEN "status" = 'blocked' THEN 0 ELSE 1 END, CASE WHEN "requester_id" = ? THEN 0 ELSE 1 END
     LIMIT 1`,
    [a, b, b, a, a],
  ).execute() as unknown as RawFriendship[]
  return rows[0] ?? null
}

function relationForViewer(viewerId: number | null, targetId: number): { status: FriendshipStatus, friendshipId: number | null } {
  if (!viewerId) return { status: 'none', friendshipId: null }
  if (viewerId === targetId) return { status: 'self', friendshipId: null }
  const rel = findRelation(viewerId, targetId)
  if (!rel) return { status: 'none', friendshipId: null }
  if (rel.status === 'accepted') return { status: 'friend', friendshipId: Number(rel.id) }
  if (rel.status === 'blocked') {
    return { status: Number(rel.requester_id) === viewerId ? 'blocked' : 'blocked_by', friendshipId: Number(rel.id) }
  }
  return { status: Number(rel.requester_id) === viewerId ? 'outgoing' : 'incoming', friendshipId: Number(rel.id) }
}

function isOnline(lastSeenAt: string, activeRoomCode: string | null): boolean {
  if (activeRoomCode) return true
  const parsed = Date.parse(lastSeenAt)
  if (!Number.isFinite(parsed)) return false
  return Date.now() - parsed <= ONLINE_WINDOW_MS
}

function buildSummary(
  row: RawProfile,
  viewerId: number | null,
  overrides?: {
    stats?: ReturnType<typeof readUserStats>
    extras?: ProfileEngagementExtras
    friendCount?: number
    rel?: { status: FriendshipStatus, friendshipId: number | null }
  },
): PlayerProfileSummary {
  const userId = Number(row.user_id)
  const stats = overrides?.stats ?? readUserStats(userId)
  const friendCount = overrides?.friendCount ?? friendCountOf(userId)
  const rel = overrides?.rel ?? relationForViewer(viewerId, userId)
  const canSeeRoom = rel.status === 'self' || rel.status === 'friend'
  const rawRoom = activeLobbyLookup?.(userId) ?? null
  const activeRoomCode = canSeeRoom ? rawRoom : null

  const eloRating = Number(row.elo_rating ?? 1200) || 1200
  const rankedWins = Number(row.ranked_wins ?? 0) || 0
  const rankedLosses = Number(row.ranked_losses ?? 0) || 0
  const extras = overrides?.extras ?? readProfileEngagementExtras(userId)

  return {
    userId,
    handle: String(row.handle),
    displayName: String(row.display_name || 'Commander'),
    favoriteCiv: (VALID_RACES.has(row.favorite_civ as Race) ? row.favorite_civ : 'roman') as Race,
    title: String(row.equipped_title || '').trim() || computeCommanderRank(stats),
    motto: String(row.motto || ''),
    bannerStyle: (VALID_BANNERS.has(row.banner_style as BannerStyle) ? row.banner_style : 'imperial') as BannerStyle,
    equippedTitle: String(row.equipped_title || ''),
    equippedFrame: String(row.equipped_frame || ''),
    guildTag: String(row.guild_tag ?? '').trim().toUpperCase().slice(0, 5),
    currentStreak: extras.currentStreak,
    bestStreak: extras.bestStreak,
    seasonTier: extras.seasonTier,
    empirePower: extras.empirePower,
    empireAge: extras.empireAge,
    empireHonor: extras.empireHonor,
    isPublic: Boolean(row.is_public),
    allowFriendRequests: Boolean(row.allow_friend_requests),
    statusMessage: String(row.status_message || ''),
    bestScore: stats.bestScore,
    victories: stats.victories,
    matchesRecorded: stats.matchesRecorded,
    eloRating,
    rankedWins,
    rankedLosses,
    rankTier: rankTierForElo(eloRating),
    friendCount,
    online: isOnline(String(row.last_seen_at || ''), rawRoom),
    activeRoomCode,
    friendshipStatus: rel.status,
    friendshipId: rel.friendshipId,
    lastSeenAt: String(row.last_seen_at || row.updated_at || ''),
  }
}

function resolveProfileRow(handleOrId: string, allowNumericId = false): RawProfile | null {
  ensureSocialTables()
  backfillProfilesFromUsersAndScores()
  const raw = handleOrId.trim()
  if (!raw) return null
  const byHandle = db.unsafe('SELECT * FROM "player_profiles" WHERE LOWER("handle") = LOWER(?) LIMIT 1', [raw]).execute() as unknown as RawProfile[]
  if (byHandle[0]) return byHandle[0]
  // W11: Only allow numeric user_id lookup for authenticated callers to prevent unauthenticated sequential enumeration
  if (allowNumericId && /^\d+$/.test(raw)) {
    const byId = db.unsafe('SELECT * FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [Number(raw)]).execute() as unknown as RawProfile[]
    if (byId[0]) return byId[0]
  }
  return null
}

function mutualFriendsCount(userA: number, userB: number): number {
  const getFriends = (id: number): Set<number> => {
    const rows = db.unsafe(
      'SELECT "requester_id", "addressee_id" FROM "friendships" WHERE "status" = \'accepted\' AND ("requester_id" = ? OR "addressee_id" = ?)',
      [id, id],
    ).execute() as unknown as { requester_id: number, addressee_id: number }[]
    const set = new Set<number>()
    for (const r of rows) set.add(Number(r.requester_id) === id ? Number(r.addressee_id) : Number(r.requester_id))
    return set
  }
  const a = getFriends(userA)
  const b = getFriends(userB)
  let count = 0
  for (const id of a) if (b.has(id)) count++
  return count
}

export function getPublicProfile(handleOrId: string, viewerId: number | null): PublicProfileDetail {
  const row = resolveProfileRow(handleOrId, viewerId !== null && viewerId > 0)
  if (!row) throw new RoomError('Commander profile not found.', 404)
  const targetId = Number(row.user_id)
  const rel = relationForViewer(viewerId, targetId)
  if (rel.status === 'blocked_by') throw new RoomError(viewerId ? 'This profile is unavailable.' : 'Commander profile not found.', viewerId ? 403 : 404)
  if (!row.is_public && rel.status !== 'self' && rel.status !== 'friend') {
    throw new RoomError(viewerId ? 'This commander keeps their profile private to friends.' : 'Commander profile not found.', viewerId ? 403 : 404)
  }

  const stats = readUserStats(targetId)
  const extras = readProfileEngagementExtras(targetId)
  const summary = buildSummary(row, viewerId, { stats, extras })
  const badges = computeCommanderBadges({
    bestScore: stats.bestScore,
    victories: stats.victories,
    matchesRecorded: stats.matchesRecorded,
    friendCount: summary.friendCount,
    civCounts: stats.civCounts,
    maxSettlers: stats.maxSettlers,
    maxBuildings: stats.maxBuildings,
    maxGold: stats.maxGold,
    fastestWinSeconds: stats.fastestWinSeconds,
  })

  return {
    ...summary,
    bio: String(row.bio || ''),
    joinedAt: String(row.created_at || ''),
    badges,
    civCounts: stats.civCounts,
    totalSettlers: stats.totalSettlers,
    totalBuildings: stats.totalBuildings,
    totalGold: stats.totalGold,
    fastestWinSeconds: stats.fastestWinSeconds,
    recentScores: stats.recentScores,
    eloHistory: readEloHistory(targetId),
    rankedDivision: rankDivisionForElo(summary.eloRating, summary.rankedWins + summary.rankedLosses),
    rankedSeasonArchives: listRankedSeasonArchives(targetId),
    mutualFriendsCount: viewerId && viewerId !== targetId ? mutualFriendsCount(viewerId, targetId) : 0,
    syncedDeeds: extras.syncedDeeds,
    unlockedCosmetics: extras.unlockedCosmetics,
  }
}

export function getMyProfile(player: { id: number, name: string }): PublicProfileDetail {
  const row = ensurePlayerProfile(player, true)
  return getPublicProfile(row.handle, player.id)
}

export function updatePlayerProfile(
  player: { id: number, name: string },
  patch: Record<string, unknown>,
): PublicProfileDetail {
  const current = ensurePlayerProfile(player, true)
  let handle = current.handle
  if (patch.handle !== undefined) {
    const cleaned = sanitizeHandle(String(patch.handle))
    if (cleaned.length < 2 || cleaned.length > 28) {
      throw new RoomError('Handle must be 2–28 letters, numbers, or hyphens.', 422)
    }
    assertCleanUgcText(cleaned, 'Handle')
    const taken = db.unsafe('SELECT "user_id" FROM "player_profiles" WHERE LOWER("handle") = LOWER(?) AND "user_id" != ? LIMIT 1', [cleaned, player.id]).execute() as unknown as { user_id: number }[]
    if (taken[0]) throw new RoomError('That commander handle is already taken.', 409)
    handle = cleaned
  }

  const displayName = patch.displayName !== undefined ? assertCleanUgcText(cleanText(patch.displayName, 64), 'Display name') : current.display_name
  if (!displayName) throw new RoomError('Display name cannot be empty.', 422)

  let favoriteCiv = current.favorite_civ as Race
  if (patch.favoriteCiv !== undefined) {
    const civ = String(patch.favoriteCiv).trim().toLowerCase() as Race
    if (!VALID_RACES.has(civ)) throw new RoomError('Choose a valid civilization.', 422)
    favoriteCiv = civ
  }

  const unlocked = new Set(readProfileEngagementExtras(player.id).unlockedCosmetics)
  let bannerStyle = current.banner_style as BannerStyle
  if (patch.bannerStyle !== undefined) {
    const style = String(patch.bannerStyle).trim().toLowerCase() as BannerStyle
    if (!VALID_BANNERS.has(style)) throw new RoomError('Choose a valid banner style.', 422)
    if (!BASE_BANNERS.has(style) && !unlocked.has(`banner:${style}`)) {
      throw new RoomError('Unlock this seasonal banner in the Royal Chronicle before equipping it.', 403)
    }
    bannerStyle = style
  }

  let equippedTitle = String(current.equipped_title ?? '')
  if (patch.equippedTitle !== undefined) {
    // K10: Normalize against SEASON_TITLE_LABELS (handles 'Dawnkeeper', 'Title · Dawnkeeper', 'Title: Dawnkeeper', 'Chronicle Imperator')
    const rawTitle = cleanText(patch.equippedTitle, 48).replace(/^Title\s*[·:]\s*/i, '').trim()
    if (rawTitle) {
      const slug = rawTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      const allowedBySlug = new Map<string, string>()
      for (const [rewardId, canonicalLabel] of Object.entries(SEASON_TITLE_LABELS)) {
        if (unlocked.has(rewardId)) {
          const canonSlug = canonicalLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
          allowedBySlug.set(canonSlug, canonicalLabel)
        }
      }
      const matched = allowedBySlug.get(slug)
      if (!matched) {
        throw new RoomError('Unlock this commander title in the Royal Chronicle before equipping it.', 403)
      }
      equippedTitle = matched
    }
    else {
      equippedTitle = ''
    }
  }

  let equippedFrame = String(current.equipped_frame ?? '')
  if (patch.equippedFrame !== undefined) {
    const rawFrame = String(patch.equippedFrame).trim().toLowerCase().replace(/^frame:/, '')
    if (rawFrame && !unlocked.has(`frame:${rawFrame}`) && !unlocked.has(rawFrame)) {
      throw new RoomError('Unlock this Laurel Frame in the Royal Chronicle before equipping it.', 403)
    }
    equippedFrame = rawFrame
  }

  const motto = patch.motto !== undefined ? cleanText(patch.motto, 120) : current.motto
  const bio = patch.bio !== undefined ? cleanText(patch.bio, 400) : current.bio
  const statusMessage = patch.statusMessage !== undefined ? cleanText(patch.statusMessage, 80) : current.status_message
  const prevGuildTag = String(current.guild_tag ?? '').trim().toUpperCase()
  const guildTag = patch.guildTag !== undefined
    ? String(patch.guildTag).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5)
    : prevGuildTag
  let guildTagChangedAt = String(current.guild_tag_changed_at ?? '')
  // K13: Prevent guild-tag spoofing & clearing-to-bypass 24h cooldown (enforce whenever joining/switching within 24h of last change)
  if (guildTag !== prevGuildTag) {
    if (guildTag && guildTagChangedAt) {
      const lastChangedMs = Date.parse(guildTagChangedAt)
      if (Number.isFinite(lastChangedMs) && Date.now() - lastChangedMs < 24 * 3_600_000) {
        const hoursLeft = Math.ceil((24 * 3_600_000 - (Date.now() - lastChangedMs)) / 3_600_000)
        throw new RoomError(`Guild tag switches have a 24h cooldown (${hoursLeft}h remaining).`, 429)
      }
    }
    if (guildTag) {
      try {
        const incomingFromTag = db.unsafe(
          `SELECT m."id" FROM "world_marches" m
           JOIN "player_profiles" p ON p."user_id" = m."user_id"
           JOIN "kingdoms" k ON k."id" = m."target_kingdom_id"
           WHERE k."user_id" = ? AND UPPER(p."guild_tag") = ? AND m."status" IN ('marching', 'rallying')
             AND m."kind" IN ('raid', 'revenge_raid', 'rally_attack')
           LIMIT 1`,
          [player.id, guildTag],
        ).execute() as unknown as { id: number }[]
        if (incomingFromTag[0]) {
          throw new RoomError('Cannot adopt a guild tag while that alliance has an active raid or rally targeting you.', 409)
        }
      }
      catch (err) {
        if (err instanceof RoomError) throw err
      }
    }
    guildTagChangedAt = new Date().toISOString()
    // Sync guild_memberships role roster (O7/K13): first member of a tag becomes founder, others join as member
    syncGuildMembership(player.id, prevGuildTag, guildTag, guildTagChangedAt)
    if (guildTag) void recordRetentionMilestone(player.id, 'guild_join', { guildTag })
  }
  const isPublic = patch.isPublic !== undefined ? (patch.isPublic ? 1 : 0) : current.is_public
  const allowFriendRequests = patch.allowFriendRequests !== undefined ? (patch.allowFriendRequests ? 1 : 0) : current.allow_friend_requests
  const now = new Date().toISOString()

  db.unsafe(
    `UPDATE "player_profiles"
     SET "handle" = ?, "display_name" = ?, "favorite_civ" = ?, "motto" = ?, "bio" = ?, "banner_style" = ?, "equipped_title" = ?, "equipped_frame" = ?, "guild_tag" = ?, "guild_tag_changed_at" = ?, "is_public" = ?, "allow_friend_requests" = ?, "status_message" = ?, "last_seen_at" = ?, "updated_at" = ?
     WHERE "user_id" = ?`,
    [handle, displayName, favoriteCiv, motto, bio, bannerStyle, equippedTitle, equippedFrame, guildTag, guildTagChangedAt, isPublic, allowFriendRequests, statusMessage, now, now, player.id],
  ).execute()

  return getPublicProfile(handle, player.id)
}

export function listPublicPlayers(options: {
  q?: string
  civ?: string
  guild?: string
  sort?: string
  limit?: number
  viewerId?: number | null
} = {}): { players: PlayerProfileSummary[], total: number } {
  ensureSocialTables()
  backfillProfilesFromUsersAndScores()
  const limit = Math.max(1, Math.min(80, Math.round(Number(options.limit) || 36)))
  const viewerId = options.viewerId ?? null
  const q = String(options.q ?? '').trim().toLowerCase()
  const civ = options.civ && VALID_RACES.has(options.civ as Race) ? options.civ : null
  const guild = String(options.guild ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5)

  const clauses: string[] = ['"is_public" = 1']
  const params: unknown[] = []
  if (civ) {
    clauses.push('"favorite_civ" = ?')
    params.push(civ)
  }
  if (guild) {
    clauses.push('UPPER(TRIM("guild_tag")) = ?')
    params.push(guild)
  }
  if (q) {
    clauses.push('(LOWER("display_name") LIKE ? ESCAPE \'\\\' OR LOWER("handle") LIKE ? ESCAPE \'\\\' OR LOWER("motto") LIKE ? ESCAPE \'\\\' OR UPPER("guild_tag") LIKE ? ESCAPE \'\\\')')
    const like = `%${escapeSqlLike(q)}%`
    params.push(like, like, like, `%${escapeSqlLike(q.toUpperCase())}%`)
  }

  const rows = db.unsafe(
    `SELECT * FROM "player_profiles" WHERE ${clauses.join(' AND ')} ORDER BY "last_seen_at" DESC LIMIT 200`,
    params,
  ).execute() as unknown as RawProfile[]

  const userIds = rows.map(r => Number(r.user_id))
  const batchExtras = readProfileEngagementExtrasBatch(userIds)
  const batchStats = readUserStatsBatch(userIds)
  const batchFriends = friendCountsBatch(userIds)
  const batchRelations = relationsForViewerBatch(viewerId, userIds)
  const summaries = rows
    .map((row) => {
      const uid = Number(row.user_id)
      return buildSummary(row, viewerId, {
        stats: batchStats.get(uid),
        extras: batchExtras.get(uid),
        friendCount: batchFriends.get(uid) ?? 0,
        rel: batchRelations.get(uid),
      })
    })
    .filter(p => p.friendshipStatus !== 'blocked' && p.friendshipStatus !== 'blocked_by')

  const sort = options.sort ?? 'score'
  if (sort === 'recent') {
    summaries.sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeenAt.localeCompare(a.lastSeenAt))
  }
  else if (sort === 'victories') {
    summaries.sort((a, b) => b.victories - a.victories || b.bestScore - a.bestScore)
  }
  else if (sort === 'elo') {
    summaries.sort((a, b) => b.eloRating - a.eloRating || b.rankedWins - a.rankedWins || b.bestScore - a.bestScore)
  }
  else if (sort === 'empire') {
    summaries.sort((a, b) => (b.empirePower ?? 0) - (a.empirePower ?? 0) || (b.empireHonor ?? 0) - (a.empireHonor ?? 0) || b.bestScore - a.bestScore)
  }
  else {
    summaries.sort((a, b) => b.bestScore - a.bestScore || b.victories - a.victories || Number(b.online) - Number(a.online))
  }

  return { players: summaries.slice(0, limit), total: summaries.length }
}

export function sendFriendRequestFor(
  player: { id: number, name: string },
  target: { userId?: unknown, handle?: unknown },
): { status: FriendshipStatus, friendshipId: number, autoAccepted: boolean } {
  ensurePlayerProfile(player, true)
  let targetProfile: RawProfile | null = null
  if (typeof target.handle === 'string' && target.handle.trim()) {
    targetProfile = resolveProfileRow(target.handle)
  }
  else if (target.userId !== undefined && Number.isInteger(Number(target.userId))) {
    targetProfile = resolveProfileRow(String(target.userId), true)
  }
  if (!targetProfile) throw new RoomError('Commander not found.', 404)
  const targetId = Number(targetProfile.user_id)
  if (targetId === player.id) throw new RoomError('You cannot add yourself as a friend.', 422)

  const existing = findRelation(player.id, targetId)
  const now = new Date().toISOString()
  if (existing) {
    if (existing.status === 'blocked') throw new RoomError('Unable to send a friend request to this commander.', 403)
    if (existing.status === 'accepted') return { status: 'friend', friendshipId: Number(existing.id), autoAccepted: false }
    if (Number(existing.requester_id) === player.id) {
      return { status: 'outgoing', friendshipId: Number(existing.id), autoAccepted: false }
    }
    // Mutual request: auto-accept!
    db.unsafe('UPDATE "friendships" SET "status" = \'accepted\', "updated_at" = ? WHERE "id" = ?', [now, existing.id]).execute()
    return { status: 'friend', friendshipId: Number(existing.id), autoAccepted: true }
  }

  if (!targetProfile.allow_friend_requests) {
    throw new RoomError('This commander is not accepting friend requests right now.', 403)
  }

  db.unsafe(
    'INSERT OR IGNORE INTO "friendships" ("requester_id", "addressee_id", "status", "created_at", "updated_at") VALUES (?, ?, \'pending\', ?, ?)',
    [player.id, targetId, now, now],
  ).execute()
  const inserted = findRelation(player.id, targetId)
  if (!inserted) throw new Error('Could not save friend request.')
  // O1: Real-time Herald inbox + push notification for incoming friend request
  try {
    dispatch('social:friend-request', {
      recipientUserId: targetId,
      senderUserId: player.id,
      senderName: player.name,
      senderHandle: handleForUser(player.id, player.name),
      friendshipId: Number(inserted.id),
    })
  }
  catch { /* non-blocking */ }
  return { status: 'outgoing', friendshipId: Number(inserted.id), autoAccepted: false }
}

export function acceptFriendRequestFor(player: { id: number, name: string }, friendshipId: number): void {
  ensurePlayerProfile(player, true)
  const rows = db.unsafe('SELECT * FROM "friendships" WHERE "id" = ? LIMIT 1', [friendshipId]).execute() as unknown as RawFriendship[]
  const row = rows[0]
  if (!row) throw new RoomError('Friend request not found.', 404)
  if (Number(row.addressee_id) !== player.id) throw new RoomError('Only the recipient can accept this request.', 403)
  if (row.status !== 'pending') throw new RoomError('This request is no longer pending.', 409)
  db.unsafe('UPDATE "friendships" SET "status" = \'accepted\', "updated_at" = ? WHERE "id" = ?', [new Date().toISOString(), friendshipId]).execute()
}

export function declineOrRemoveFriendship(player: { id: number, name: string }, friendshipId: number): void {
  ensurePlayerProfile(player, true)
  const rows = db.unsafe('SELECT * FROM "friendships" WHERE "id" = ? LIMIT 1', [friendshipId]).execute() as unknown as RawFriendship[]
  const row = rows[0]
  if (!row) throw new RoomError('Friendship not found.', 404)
  if (Number(row.requester_id) !== player.id && Number(row.addressee_id) !== player.id) {
    throw new RoomError('You do not have permission to change this friendship.', 403)
  }
  if (row.status === 'blocked' && Number(row.requester_id) !== player.id) {
    throw new RoomError('You do not have permission to change this entry.', 403)
  }
  db.unsafe('DELETE FROM "friendships" WHERE "id" = ?', [friendshipId]).execute()
}

export function blockUserFor(player: { id: number, name: string }, targetUserId: number): void {
  ensurePlayerProfile(player, true)
  if (!Number.isInteger(targetUserId) || targetUserId < 1) throw new RoomError('Invalid player.', 422)
  if (targetUserId === player.id) throw new RoomError('You cannot block yourself.', 422)
  const now = new Date().toISOString()
  // L2: Directional block — never delete the other user's own 'blocked' row against us!
  db.unsafe(
    'DELETE FROM "friendships" WHERE ("requester_id" = ? AND "addressee_id" = ?) OR ("requester_id" = ? AND "addressee_id" = ? AND "status" != \'blocked\')',
    [player.id, targetUserId, targetUserId, player.id],
  ).execute()
  db.unsafe(
    'INSERT OR REPLACE INTO "friendships" ("requester_id", "addressee_id", "status", "created_at", "updated_at") VALUES (?, ?, \'blocked\', ?, ?)',
    [player.id, targetUserId, now, now],
  ).execute()
  db.unsafe('UPDATE "room_invites" SET "dismissed" = 1 WHERE "sender_id" = ? AND "recipient_id" = ?', [targetUserId, player.id]).execute()
}

export function unblockUserFor(player: { id: number, name: string }, targetUserId: number): void {
  ensurePlayerProfile(player, true)
  db.unsafe(
    'DELETE FROM "friendships" WHERE "requester_id" = ? AND "addressee_id" = ? AND "status" = \'blocked\'',
    [player.id, targetUserId],
  ).execute()
}

export function getFriendsOverview(player: { id: number, name: string }): FriendsOverview {
  ensurePlayerProfile(player, true)
  const rows = db.unsafe(
    'SELECT * FROM "friendships" WHERE "requester_id" = ? OR "addressee_id" = ? ORDER BY "updated_at" DESC',
    [player.id, player.id],
  ).execute() as unknown as RawFriendship[]

  const friends: FriendItem[] = []
  const incoming: FriendRequestItem[] = []
  const outgoing: FriendRequestItem[] = []
  const blocked: BlockedPlayerItem[] = []

  // L14: Batch profile, engagement, stats, friend-count, and unread DM lookups instead of N+1 per-friend queries
  const otherIds = [...new Set(rows.map(rel => (Number(rel.requester_id) === player.id ? Number(rel.addressee_id) : Number(rel.requester_id))))].filter(n => n > 0)
  const profileByUserId = new Map<number, RawProfile>()
  const unreadBySender = new Map<number, number>()
  if (otherIds.length) {
    const ph = otherIds.map(() => '?').join(',')
    const pRows = db.unsafe(`SELECT * FROM "player_profiles" WHERE "user_id" IN (${ph})`, otherIds).execute() as unknown as RawProfile[]
    for (const p of pRows) profileByUserId.set(Number(p.user_id), p)
    const uRows = db.unsafe(
      `SELECT "sender_id", COUNT(*) AS cnt FROM "direct_messages" WHERE "recipient_id" = ? AND "read_at" IS NULL AND "sender_id" IN (${ph}) GROUP BY "sender_id"`,
      [player.id, ...otherIds],
    ).execute() as unknown as { sender_id: number, cnt: number }[]
    for (const u of uRows) unreadBySender.set(Number(u.sender_id), Number(u.cnt ?? 0))
  }
  const batchExtras = readProfileEngagementExtrasBatch(otherIds)
  const batchStats = readUserStatsBatch(otherIds)
  const batchFriends = friendCountsBatch(otherIds)
  const batchRelations = relationsForViewerBatch(player.id, otherIds)

  for (const rel of rows) {
    const otherId = Number(rel.requester_id) === player.id ? Number(rel.addressee_id) : Number(rel.requester_id)
    const profileRow = profileByUserId.get(otherId) ?? resolveProfileRow(String(otherId), true)
    if (!profileRow) continue

    if (rel.status === 'blocked') {
      if (Number(rel.requester_id) === player.id) {
        blocked.push({
          friendshipId: Number(rel.id),
          userId: otherId,
          handle: String(profileRow.handle),
          displayName: String(profileRow.display_name),
          createdAt: String(rel.created_at),
        })
      }
      continue
    }

    const summary = buildSummary(profileRow, player.id, {
      stats: batchStats.get(otherId),
      extras: batchExtras.get(otherId),
      friendCount: batchFriends.get(otherId) ?? 0,
      rel: batchRelations.get(otherId),
    })
    if (rel.status === 'accepted') {
      friends.push({
        friendshipId: Number(rel.id),
        userId: otherId,
        handle: summary.handle,
        displayName: summary.displayName,
        favoriteCiv: summary.favoriteCiv,
        title: summary.title,
        bannerStyle: summary.bannerStyle,
        statusMessage: summary.statusMessage,
        bestScore: summary.bestScore,
        victories: summary.victories,
        online: summary.online,
        activeRoomCode: summary.activeRoomCode,
        unreadMessages: unreadBySender.get(otherId) ?? 0,
        since: String(rel.updated_at || rel.created_at),
      })
    }
    else if (rel.status === 'pending') {
      const item: FriendRequestItem = {
        friendshipId: Number(rel.id),
        direction: Number(rel.addressee_id) === player.id ? 'incoming' : 'outgoing',
        userId: otherId,
        handle: summary.handle,
        displayName: summary.displayName,
        favoriteCiv: summary.favoriteCiv,
        title: summary.title,
        createdAt: String(rel.created_at),
      }
      if (item.direction === 'incoming') incoming.push(item)
      else outgoing.push(item)
    }
  }

  friends.sort((a, b) => Number(Boolean(b.activeRoomCode)) - Number(Boolean(a.activeRoomCode)) || Number(b.online) - Number(a.online) || b.unreadMessages - a.unreadMessages || a.displayName.localeCompare(b.displayName))

  const inviteRows = db.unsafe(
    'SELECT * FROM "room_invites" WHERE "recipient_id" = ? AND "dismissed" = 0 ORDER BY "id" DESC LIMIT 12',
    [player.id],
  ).execute() as unknown as { id: number, room_code: string, sender_id: number, note: string, created_at: string }[]

  const invites: RoomInviteItem[] = []
  for (const inv of inviteRows) {
    const senderProfile = resolveProfileRow(String(inv.sender_id), true)
    if (!senderProfile) continue
    const code = String(inv.room_code)
    const active = activeRoomExistsLookup ? activeRoomExistsLookup(code) : true
    invites.push({
      id: Number(inv.id),
      roomCode: code,
      fromUserId: Number(inv.sender_id),
      fromHandle: String(senderProfile.handle),
      fromName: String(senderProfile.display_name),
      note: String(inv.note || ''),
      createdAt: String(inv.created_at),
      active,
    })
  }

  return { friends, incoming, outgoing, blocked, invites }
}

function assertFriends(userA: number, userB: number): void {
  const rel = findRelation(userA, userB)
  if (!rel || rel.status !== 'accepted') {
    throw new RoomError('You can only message or invite accepted friends.', 403)
  }
}

export async function createRoomInviteFor(
  player: { id: number, name: string },
  recipientId: number,
  roomCodeRaw: unknown,
  noteRaw: unknown,
): Promise<RoomInviteItem> {
  const sender = ensurePlayerProfile(player, true)
  const code = String(roomCodeRaw ?? '').trim().toUpperCase()
  if (!/^[A-Z0-9]{5}$/.test(code)) throw new RoomError('Provide a valid five-character match code.', 422)
  assertFriends(player.id, recipientId)
  const note = cleanText(noteRaw, 100)
  const now = new Date().toISOString()

  // Dismiss older duplicate invites to the same friend for the same room.
  await db.unsafe(
    'UPDATE "room_invites" SET "dismissed" = 1 WHERE "sender_id" = ? AND "recipient_id" = ? AND "room_code" = ? AND "dismissed" = 0',
    [player.id, recipientId, code],
  ).execute()

  const inserted = await db.unsafe(
    'INSERT INTO "room_invites" ("room_code", "sender_id", "recipient_id", "note", "dismissed", "created_at") VALUES (?, ?, ?, ?, 0, ?) RETURNING "id", "room_code", "note", "created_at"',
    [code, player.id, recipientId, note, now],
  ).execute() as unknown as { id: number, room_code: string, note: string, created_at: string }[]

  // O1: Real-time Herald inbox + push alert for Multiplayer Lobby Invite
  try {
    dispatch('social:room-invite', {
      recipientUserId: recipientId,
      senderUserId: player.id,
      senderName: sender.display_name,
      senderHandle: sender.handle,
      roomCode: code,
      note,
    })
  }
  catch { /* non-blocking */ }

  return {
    id: Number(inserted[0]?.id ?? 0),
    roomCode: code,
    fromUserId: player.id,
    fromHandle: sender.handle,
    fromName: sender.display_name,
    note,
    createdAt: String(inserted[0]?.created_at ?? now),
    active: activeRoomExistsLookup ? activeRoomExistsLookup(code) : true,
  }
}

export function dismissRoomInviteFor(player: { id: number, name: string }, inviteId: number): void {
  ensurePlayerProfile(player, true)
  db.unsafe('UPDATE "room_invites" SET "dismissed" = 1 WHERE "id" = ? AND "recipient_id" = ?', [inviteId, player.id]).execute()
}

function hydrateMessages(rows: RawDirectMessage[]): DirectMessage[] {
  const names = new Map<number, { name: string, handle: string }>()
  const lookup = (uid: number) => {
    const cached = names.get(uid)
    if (cached) return cached
    const p = resolveProfileRow(String(uid), true)
    const val = { name: String(p?.display_name ?? 'Commander'), handle: String(p?.handle ?? String(uid)) }
    names.set(uid, val)
    return val
  }
  return rows.map(r => {
    const sender = lookup(Number(r.sender_id))
    return {
      id: Number(r.id),
      senderId: Number(r.sender_id),
      recipientId: Number(r.recipient_id),
      senderName: sender.name,
      senderHandle: sender.handle,
      body: String(r.body),
      roomCode: r.room_code ? String(r.room_code) : null,
      createdAt: String(r.created_at),
      readAt: r.read_at ? String(r.read_at) : null,
    }
  })
}

export function readDirectMessagesFor(
  player: { id: number, name: string },
  friendUserId: number,
): { messages: DirectMessage[], friend: PlayerProfileSummary } {
  ensurePlayerProfile(player, true)
  assertFriends(player.id, friendUserId)
  const friendRow = resolveProfileRow(String(friendUserId), true)
  if (!friendRow) throw new RoomError('Commander not found.', 404)

  const now = new Date().toISOString()
  db.unsafe(
    'UPDATE "direct_messages" SET "read_at" = ? WHERE "sender_id" = ? AND "recipient_id" = ? AND "read_at" IS NULL',
    [now, friendUserId, player.id],
  ).execute()

  const rows = db.unsafe(
    `SELECT * FROM "direct_messages"
     WHERE ("sender_id" = ? AND "recipient_id" = ?) OR ("sender_id" = ? AND "recipient_id" = ?)
     ORDER BY "id" DESC LIMIT 60`,
    [player.id, friendUserId, friendUserId, player.id],
  ).execute() as unknown as RawDirectMessage[]

  return {
    messages: hydrateMessages(rows.reverse()),
    friend: buildSummary(friendRow, player.id),
  }
}

export async function sendDirectMessageFor(
  player: { id: number, name: string },
  friendUserId: number,
  bodyRaw: unknown,
  roomCodeRaw?: unknown,
): Promise<{ message: DirectMessage, messages: DirectMessage[] }> {
  ensurePlayerProfile(player, true)
  assertUserNotMuted(player.id)
  assertFriends(player.id, friendUserId)

  if (typeof bodyRaw !== 'string' || bodyRaw.length > DM_MAX_LENGTH) {
    throw new RoomError(`Enter up to ${DM_MAX_LENGTH} characters.`, 422)
  }
  const body = assertCleanUgcText(chatText(bodyRaw), 'Message')
  if (!/[^\p{Cf}\s]/u.test(body)) throw new RoomError('Enter a message.', 422)

  const nowMs = Date.now()
  pruneDmRateWindow(nowMs)
  const recent = (dmSentWindow.get(player.id) ?? []).filter(at => nowMs - at < DM_RATE_WINDOW_MS)
  if (recent.length >= DM_RATE_LIMIT) throw new RoomError('Please wait before sending more messages.', 429)
  dmSentWindow.set(player.id, [...recent, nowMs])

  const roomCode = typeof roomCodeRaw === 'string' && /^[A-Z0-9]{5}$/i.test(roomCodeRaw.trim())
    ? roomCodeRaw.trim().toUpperCase()
    : ''

  const now = new Date().toISOString()
  const ins = await db.unsafe(
    'INSERT INTO "direct_messages" ("sender_id", "recipient_id", "body", "room_code", "created_at") VALUES (?, ?, ?, ?, ?) RETURNING "id"',
    [player.id, friendUserId, body, roomCode, now],
  ).execute() as unknown as { id: number }[]

  // O1: Rate-limited real-time Herald alert for Direct Whispers
  try {
    dispatch('social:direct-message', {
      recipientUserId: friendUserId,
      senderUserId: player.id,
      senderName: player.name,
      senderHandle: handleForUser(player.id, player.name),
      messageId: Number(ins[0]?.id ?? 0),
      preview: body.slice(0, 90),
      roomCode: roomCode || undefined,
    })
  }
  catch { /* non-blocking */ }

  const { messages } = readDirectMessagesFor(player, friendUserId)
  const latest = messages.at(-1)
  if (!latest) throw new Error('Could not read saved direct message.')
  return { message: latest, messages }
}

export function getUnreadSocialCounts(player: { id: number, name: string }): {
  unreadMessages: number
  pendingRequests: number
  activeInvites: number
  total: number
} {
  ensurePlayerProfile(player, true)
  const dmRow = db.unsafe(
    'SELECT COUNT(*) as cnt FROM "direct_messages" WHERE "recipient_id" = ? AND "read_at" IS NULL',
    [player.id],
  ).execute() as unknown as { cnt: number }[]
  const reqRow = db.unsafe(
    'SELECT COUNT(*) as cnt FROM "friendships" WHERE "addressee_id" = ? AND "status" = \'pending\'',
    [player.id],
  ).execute() as unknown as { cnt: number }[]
  const invRows = db.unsafe(
    'SELECT "room_code" FROM "room_invites" WHERE "recipient_id" = ? AND "dismissed" = 0',
    [player.id],
  ).execute() as unknown as { room_code: string }[]

  const unreadMessages = Number(dmRow[0]?.cnt ?? 0)
  const pendingRequests = Number(reqRow[0]?.cnt ?? 0)
  const activeInvites = invRows.filter(r => !activeRoomExistsLookup || activeRoomExistsLookup(String(r.room_code))).length
  return {
    unreadMessages,
    pendingRequests,
    activeInvites,
    total: unreadMessages + pendingRequests + activeInvites,
  }
}

/** Updates authoritative PvP ELO ratings (K = 32) after a completed human multiplayer match. */
export function readEloHistory(userId: number, limit = 20): RankedMatchEntry[] {
  ensureSocialTables()
  const cap = Math.max(1, Math.min(50, Math.round(limit)))
  const rows = db.unsafe(
    'SELECT "id", "opponent_name", "result", "elo_before", "elo_after", "delta", "map_name", "created_at" FROM "ranked_match_history" WHERE "user_id" = ? ORDER BY "id" DESC LIMIT ?',
    [userId, cap],
  ).execute() as unknown as {
    id: number
    opponent_name: string
    result: string
    elo_before: number
    elo_after: number
    delta: number
    map_name: string
    created_at: string
  }[]
  return rows.map(r => ({
    id: Number(r.id),
    opponentName: String(r.opponent_name || 'Rival'),
    result: r.result === 'win' ? 'win' : 'loss',
    eloBefore: Number(r.elo_before) || 1200,
    eloAfter: Number(r.elo_after) || 1200,
    delta: Number(r.delta) || 0,
    mapName: String(r.map_name || 'Ranked Match'),
    createdAt: String(r.created_at || ''),
  }))
}

export function recordRankedMatchResult(
  winners: { id: number, name: string }[],
  losers: { id: number, name: string }[],
  mapName = 'Ranked Match',
): { delta: number } {
  if (!winners.length || !losers.length) return { delta: 0 }
  ensureSocialTables()
  const readElo = (u: { id: number, name: string }): number => {
    const profile = ensurePlayerProfile(u, false)
    return Number(profile.elo_rating ?? 1200) || 1200
  }
  const winAvg = winners.reduce((s, u) => s + readElo(u), 0) / winners.length
  const loseAvg = losers.reduce((s, u) => s + readElo(u), 0) / losers.length
  const expectedWin = 1 / (1 + 10 ** ((loseAvg - winAvg) / 400))
  const delta = Math.max(4, Math.round(32 * (1 - expectedWin)))
  const now = new Date().toISOString()
  const winOpp = losers.map(l => l.name).join(', ').slice(0, 64) || 'Rival'
  const loseOpp = winners.map(w => w.name).join(', ').slice(0, 64) || 'Rival'
  const cleanMap = mapName.trim().slice(0, 80) || 'Ranked Match'

  const primaryLoserId = losers.length === 1 ? losers[0]!.id : 0
  const primaryWinnerId = winners.length === 1 ? winners[0]!.id : 0

  for (const w of winners) {
    const before = readElo(w)
    const next = Math.min(3000, before + delta)
    db.unsafe(
      'UPDATE "player_profiles" SET "elo_rating" = ?, "ranked_wins" = "ranked_wins" + 1, "updated_at" = ? WHERE "user_id" = ?',
      [next, now, w.id],
    ).execute()
    db.unsafe(
      'INSERT INTO "ranked_match_history" ("user_id", "opponent_user_id", "opponent_name", "result", "elo_before", "elo_after", "delta", "map_name", "created_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [w.id, primaryLoserId, winOpp, 'win', before, next, next - before, cleanMap, now],
    ).execute()
    if (next >= 1500) {
      void syncPlayerDeeds(w, { 'prestige-praetor-1500': now }, 'ranked', { trustedServer: true }).catch(() => {})
    }
  }
  for (const l of losers) {
    const before = readElo(l)
    const next = Math.max(600, before - delta)
    db.unsafe(
      'UPDATE "player_profiles" SET "elo_rating" = ?, "ranked_losses" = "ranked_losses" + 1, "updated_at" = ? WHERE "user_id" = ?',
      [next, now, l.id],
    ).execute()
    db.unsafe(
      'INSERT INTO "ranked_match_history" ("user_id", "opponent_user_id", "opponent_name", "result", "elo_before", "elo_after", "delta", "map_name", "created_at") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [l.id, primaryWinnerId, loseOpp, 'loss', before, next, next - before, cleanMap, now],
    ).execute()
  }
  return { delta }
}

export interface GuildStanding {
  tag: string
  members: number
  averageElo: number
  rankedWins: number
  weeklyRenown: number
  citadelWonderStage: number
}

export type GuildRole = 'founder' | 'officer' | 'member'

function ensureGuildGovernanceTables(): void {
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "guild_memberships" (
      "guild_tag" TEXT NOT NULL,
      "user_id" INTEGER NOT NULL,
      "role" TEXT NOT NULL DEFAULT 'member',
      "joined_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY ("guild_tag", "user_id")
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_guild_memberships_user" ON "guild_memberships" ("user_id")').execute()
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "guild_messages" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "guild_tag" TEXT NOT NULL,
      "user_id" INTEGER NOT NULL DEFAULT 0,
      "author_name" TEXT NOT NULL,
      "kind" TEXT NOT NULL DEFAULT 'chat',
      "body" TEXT NOT NULL,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_guild_messages_tag" ON "guild_messages" ("guild_tag", "id" DESC)').execute()
}

export function syncGuildMembership(userId: number, prevTag: string, nextTag: string, nowIso = new Date().toISOString()): void {
  ensureGuildGovernanceTables()
  if (prevTag && prevTag !== nextTag) {
    db.unsafe('DELETE FROM "guild_memberships" WHERE "guild_tag" = ? AND "user_id" = ?', [prevTag, userId]).execute()
    // Promote longest-standing officer/member to founder if the founder left
    const founders = db.unsafe(
      'SELECT "user_id" FROM "guild_memberships" WHERE "guild_tag" = ? AND "role" = \'founder\' LIMIT 1',
      [prevTag],
    ).execute() as unknown as { user_id: number }[]
    if (!founders[0]) {
      const heir = db.unsafe(
        'SELECT "user_id" FROM "guild_memberships" WHERE "guild_tag" = ? ORDER BY CASE WHEN "role" = \'officer\' THEN 0 ELSE 1 END, "joined_at" ASC LIMIT 1',
        [prevTag],
      ).execute() as unknown as { user_id: number }[]
      if (heir[0]) {
        db.unsafe('UPDATE "guild_memberships" SET "role" = \'founder\' WHERE "guild_tag" = ? AND "user_id" = ?', [prevTag, heir[0].user_id]).execute()
      }
    }
  }
  if (nextTag) {
    const existing = db.unsafe(
      'SELECT COUNT(*) AS cnt FROM "guild_memberships" WHERE "guild_tag" = ?',
      [nextTag],
    ).execute() as unknown as { cnt: number }[]
    const role: GuildRole = Number(existing[0]?.cnt ?? 0) === 0 ? 'founder' : 'member'
    db.unsafe(
      'INSERT OR IGNORE INTO "guild_memberships" ("guild_tag", "user_id", "role", "joined_at") VALUES (?, ?, ?, ?)',
      [nextTag, userId, role, nowIso],
    ).execute()
  }
}

/** Returns the commander's authoritative role in `guildTag` (auto-backfilling legacy members cleanly). */
export function getGuildMemberRole(guildTag: string, userId: number): GuildRole | null {
  ensureSocialTables()
  ensureGuildGovernanceTables()
  const clean = guildTag.trim().toUpperCase()
  if (!clean) return null
  const rows = db.unsafe(
    'SELECT "role" FROM "guild_memberships" WHERE "guild_tag" = ? AND "user_id" = ? LIMIT 1',
    [clean, userId],
  ).execute() as unknown as { role: string }[]
  if (rows[0]?.role) {
    return rows[0].role === 'founder' ? 'founder' : rows[0].role === 'officer' ? 'officer' : 'member'
  }
  // Backfill from player_profiles if the member predates guild_memberships
  const prof = db.unsafe(
    'SELECT "user_id" FROM "player_profiles" WHERE "user_id" = ? AND UPPER(TRIM("guild_tag")) = ? LIMIT 1',
    [userId, clean],
  ).execute() as unknown as { user_id: number }[]
  if (!prof[0]) return null
  const anyFounder = db.unsafe(
    'SELECT "user_id" FROM "guild_memberships" WHERE "guild_tag" = ? AND "role" = \'founder\' LIMIT 1',
    [clean],
  ).execute() as unknown as { user_id: number }[]
  // Resolve canonical legacy founder deterministically by earliest player_profiles.id so latecomers cannot hijack founder role
  let role: GuildRole = 'member'
  if (!anyFounder[0]) {
    const earliest = db.unsafe(
      'SELECT "user_id" FROM "player_profiles" WHERE UPPER(TRIM("guild_tag")) = ? ORDER BY "id" ASC LIMIT 1',
      [clean],
    ).execute() as unknown as { user_id: number }[]
    if (earliest[0] && Number(earliest[0].user_id) === userId) {
      role = 'founder'
    }
    else if (earliest[0]) {
      db.unsafe(
        'INSERT OR IGNORE INTO "guild_memberships" ("guild_tag", "user_id", "role", "joined_at") VALUES (?, ?, \'founder\', ?)',
        [clean, Number(earliest[0].user_id), new Date().toISOString()],
      ).execute()
    }
  }
  db.unsafe(
    'INSERT OR IGNORE INTO "guild_memberships" ("guild_tag", "user_id", "role", "joined_at") VALUES (?, ?, ?, ?)',
    [clean, userId, role, new Date().toISOString()],
  ).execute()
  return role
}

export function listGuildRoster(guildTag: string): Array<{ userId: number, handle: string, displayName: string, role: GuildRole, joinedAt: string }> {
  ensureSocialTables()
  ensureGuildGovernanceTables()
  const clean = guildTag.trim().toUpperCase()
  if (!clean) return []
  const profiles = db.unsafe(
    'SELECT "user_id", "handle", "display_name", "created_at" FROM "player_profiles" WHERE UPPER(TRIM("guild_tag")) = ? ORDER BY "id" ASC LIMIT 100',
    [clean],
  ).execute() as unknown as { user_id: number, handle: string, display_name: string, created_at: string }[]
  const roleRows = db.unsafe(
    'SELECT "user_id", "role", "joined_at" FROM "guild_memberships" WHERE "guild_tag" = ?',
    [clean],
  ).execute() as unknown as { user_id: number, role: string, joined_at: string }[]
  const roleMap = new Map(roleRows.map(r => [Number(r.user_id), { role: r.role as GuildRole, joinedAt: r.joined_at }]))
  return profiles.map((p, idx) => {
    const uid = Number(p.user_id)
    const entry = roleMap.get(uid)
    const role: GuildRole = entry?.role ?? (idx === 0 && roleMap.size === 0 ? 'founder' : 'member')
    return {
      userId: uid,
      handle: String(p.handle),
      displayName: String(p.display_name),
      role,
      joinedAt: entry?.joinedAt || String(p.created_at || ''),
    }
  })
}

export function setGuildMemberRole(actor: { id: number, name: string }, targetUserId: number, nextRole: 'officer' | 'member'): { ok: true, guildTag: string, role: GuildRole } {
  ensureSocialTables()
  ensureGuildGovernanceTables()
  const prof = db.unsafe('SELECT "guild_tag" FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [actor.id]).execute() as unknown as { guild_tag: string }[]
  const tag = String(prof[0]?.guild_tag ?? '').trim().toUpperCase()
  if (!tag) throw new RoomError('Join a guild first.', 422)
  const actorRole = getGuildMemberRole(tag, actor.id)
  if (actorRole !== 'founder') throw new RoomError('Only the Guild Founder can promote or demote officers.', 403)
  if (targetUserId === actor.id) throw new RoomError('Cannot change your own founder role here.', 422)
  const targetRole = getGuildMemberRole(tag, targetUserId)
  if (!targetRole) throw new RoomError('Target commander is not in your guild.', 404)
  db.unsafe(
    'UPDATE "guild_memberships" SET "role" = ? WHERE "guild_tag" = ? AND "user_id" = ?',
    [nextRole, tag, targetUserId],
  ).execute()
  return { ok: true, guildTag: tag, role: nextRole }
}

/** V9: Allows a Guild Founder or Officer to remove a lower-ranked member from the guild. */
export function kickGuildMember(actor: { id: number, name: string }, targetUserId: number): { ok: true, guildTag: string, kickedUserId: number } {
  ensureSocialTables()
  ensureGuildGovernanceTables()
  const prof = db.unsafe('SELECT "guild_tag" FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [actor.id]).execute() as unknown as { guild_tag: string }[]
  const tag = String(prof[0]?.guild_tag ?? '').trim().toUpperCase()
  if (!tag) throw new RoomError('Join a guild first.', 422)
  const actorRole = getGuildMemberRole(tag, actor.id)
  if (actorRole !== 'founder' && actorRole !== 'officer') {
    throw new RoomError('Only Guild Founders and Officers can remove members.', 403)
  }
  if (!Number.isInteger(targetUserId) || targetUserId <= 0 || targetUserId === actor.id) {
    throw new RoomError('Choose a valid guild member to remove.', 422)
  }
  const targetRole = getGuildMemberRole(tag, targetUserId)
  if (!targetRole) throw new RoomError('Target commander is not in your guild.', 404)
  if (targetRole === 'founder' || (actorRole === 'officer' && targetRole === 'officer')) {
    throw new RoomError('Insufficient guild rank to remove that commander.', 403)
  }
  const now = new Date().toISOString()
  db.unsafe('DELETE FROM "guild_memberships" WHERE "guild_tag" = ? AND "user_id" = ?', [tag, targetUserId]).execute()
  db.unsafe('UPDATE "player_profiles" SET "guild_tag" = \'\', "guild_tag_changed_at" = ?, "updated_at" = ? WHERE "user_id" = ?', [now, now, targetUserId]).execute()
  return { ok: true, guildTag: tag, kickedUserId: targetUserId }
}

export interface GuildChatMessage {
  id: number
  guildTag: string
  userId: number
  authorName: string
  kind: 'chat' | 'banner'
  body: string
  createdAt: string
}

export function postGuildSystemBanner(guildTag: string, body: string): void {
  const clean = guildTag.trim().toUpperCase()
  if (!clean) return
  ensureGuildGovernanceTables()
  const now = new Date().toISOString()
  db.unsafe(
    'INSERT INTO "guild_messages" ("guild_tag", "user_id", "author_name", "kind", "body", "created_at") VALUES (?, 0, \'Royal Herald\', \'banner\', ?, ?)',
    [clean, body.slice(0, 320), now],
  ).execute()
}

export function listGuildMessages(player: { id: number, name: string }, limit = 50): { guildTag: string, role: GuildRole, messages: GuildChatMessage[], roster: ReturnType<typeof listGuildRoster> } {
  ensureSocialTables()
  ensureGuildGovernanceTables()
  const prof = db.unsafe('SELECT "guild_tag" FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [player.id]).execute() as unknown as { guild_tag: string }[]
  const tag = String(prof[0]?.guild_tag ?? '').trim().toUpperCase()
  if (!tag) throw new RoomError('Set a Guild [TAG] on your profile to enter Guild Chat.', 422)
  const role = getGuildMemberRole(tag, player.id) ?? 'member'
  const blocked = getBlockedUserIdsFor(player.id)
  const rows = (db.unsafe(
    'SELECT "id", "guild_tag", "user_id", "author_name", "kind", "body", "created_at" FROM "guild_messages" WHERE "guild_tag" = ? ORDER BY "id" DESC LIMIT ?',
    [tag, Math.max(1, Math.min(100, limit))],
  ).execute() as unknown as Array<{ id: number, guild_tag: string, user_id: number, author_name: string, kind: string, body: string, created_at: string }>)
    .filter(r => r.user_id === 0 || !blocked.has(Number(r.user_id)))
  return {
    guildTag: tag,
    role,
    roster: listGuildRoster(tag),
    messages: rows.reverse().map(r => ({
      id: Number(r.id),
      guildTag: String(r.guild_tag),
      userId: Number(r.user_id),
      authorName: String(r.author_name),
      kind: r.kind === 'banner' ? 'banner' : 'chat',
      body: String(r.body),
      createdAt: String(r.created_at),
    })),
  }
}

export async function sendGuildChatMessage(player: { id: number, name: string }, bodyRaw: unknown): Promise<GuildChatMessage> {
  ensureSocialTables()
  ensureGuildGovernanceTables()
  assertUserNotMuted(player.id)
  const prof = await db.unsafe('SELECT "guild_tag", "display_name" FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [player.id]).execute() as unknown as { guild_tag: string, display_name: string }[]
  const tag = String(prof[0]?.guild_tag ?? '').trim().toUpperCase()
  if (!tag) throw new RoomError('Set a Guild [TAG] on your profile before posting to Guild Chat.', 422)
  if (typeof bodyRaw !== 'string' || bodyRaw.length > DM_MAX_LENGTH) {
    throw new RoomError(`Enter up to ${DM_MAX_LENGTH} characters.`, 422)
  }
  const body = assertCleanUgcText(chatText(bodyRaw), 'Guild message')
  if (!/[^\p{Cf}\s]/u.test(body)) throw new RoomError('Enter a message.', 422)
  const nowMs = Date.now()
  pruneDmRateWindow(nowMs)
  const recent = (dmSentWindow.get(player.id) ?? []).filter(at => nowMs - at < DM_RATE_WINDOW_MS)
  if (recent.length >= DM_RATE_LIMIT) throw new RoomError('Please wait before sending more messages.', 429)
  dmSentWindow.set(player.id, [...recent, nowMs])
  const authorName = String(prof[0]?.display_name || player.name || 'Commander').slice(0, 64)
  const now = new Date().toISOString()
  const inserted = await db.unsafe(
    'INSERT INTO "guild_messages" ("guild_tag", "user_id", "author_name", "kind", "body", "created_at") VALUES (?, ?, ?, \'chat\', ?, ?) RETURNING "id"',
    [tag, player.id, authorName, body, now],
  ).execute() as unknown as { id: number }[]
  return {
    id: Number(inserted[0]?.id ?? 0),
    guildTag: tag,
    userId: player.id,
    authorName,
    kind: 'chat',
    body,
    createdAt: now,
  }
}

let guildStandingsCache: { at: number, limit: number, rows: GuildStanding[] } | null = null

/** Aggregates competitive Guild / Clan leaderboard standings by normalized `[TAG]` (cached 60s for W3). */
export function listGuildStandings(limit = 20): GuildStanding[] {
  ensureSocialTables()
  const cap = Math.max(1, Math.min(50, limit))
  const now = Date.now()
  if (guildStandingsCache && guildStandingsCache.limit >= cap && now - guildStandingsCache.at < 60_000) {
    return guildStandingsCache.rows.slice(0, cap)
  }
  const rows = db.unsafe(
    `SELECT UPPER(TRIM("guild_tag")) AS tag, COUNT(*) AS members, ROUND(AVG("elo_rating")) AS avg_elo, SUM("ranked_wins") AS wins
     FROM "player_profiles"
     WHERE TRIM("guild_tag") != '' AND "is_public" = 1
     GROUP BY UPPER(TRIM("guild_tag"))
     ORDER BY avg_elo DESC, wins DESC, members DESC
     LIMIT ?`,
    [cap],
  ).execute() as unknown as { tag: string, members: number, avg_elo: number, wins: number }[]
  const result = rows.map(r => {
    const tag = String(r.tag)
    const extra = readGuildWeeklyRenown(tag)
    return {
      tag,
      members: Number(r.members ?? 0),
      averageElo: Number(r.avg_elo ?? 1200),
      rankedWins: Number(r.wins ?? 0),
      weeklyRenown: extra.weeklyRenown,
      citadelWonderStage: extra.citadelWonderStage,
    }
  })
  guildStandingsCache = { at: now, limit: cap, rows: result }
  return result
}
