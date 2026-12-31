import type {} from '../Events'
import { createHash } from 'node:crypto'
import { cache } from '@stacksjs/cache'
import { cacheKey } from '@stacksjs/cache/key'
import { db, mutationCount } from '@stacksjs/database'
import { dispatch } from '@stacksjs/events'
import { ensureLocalesLoaded, getAvailableLocales, matchLocale } from '@stacksjs/i18n'
import { bulkSetPreferences, getNotificationPreferences, useDatabase, type PreferenceChannel } from '@stacksjs/notifications'
import { transaction } from '@stacksjs/orm'
import { ensureHighscoreTable } from '../Highscores/Store'
import { ensureSocialTables } from '../Social/Store'
import { deedProgressSummary, mergeUnlockedDeeds, ROYAL_DEEDS, SERVER_ONLY_DEED_IDS } from '../../resources/game/achievements'
import {
  computeDailyStreak,
  dailyChallengeFor,
  dailyTrialMedalFor,
  mergeDailyStreakStates,
  msUntilUtcMidnight,
  previousUtcDateKey,
  recentArchiveDates,
  streakFlameTier,
  utcDateKey,
  type DailyStreakState,
} from '../../resources/game/daily-challenge'
import {
  communityGoalFor,
  dailyContractsFor,
  evaluateContractProgress,
  utcIsoWeekKey,
  weeklyDecreeFor,
  type ContractTelemetryInput,
} from '../../resources/game/daily-contracts'
import { composeHeraldDispatch, eraChapterForProgress } from '../../resources/game/empire-story'
import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import { OUTBOUND_NOTIFICATION_CATEGORIES, type OutboundNotificationCategory } from '../../resources/game/notification-categories'
import {
  claimableTiersFor,
  currentSeasonFor,
  SEASON_TIERS,
  seasonCrateContentsFor,
  seasonTierForRenown,
} from '../../resources/game/seasons'
import { RoomError } from '../Multiplayer/Room'
import { ensureSqliteTunedSync } from '../Database/SqliteTuning'
import { ensureEngagementBroadcastHub } from './BroadcastHub'
import { getAllEngagementFlags, isEngagementFeatureActive, isLiveOpsFlagActiveSync } from './Flags'
import { encryptPushField, isAllowedWebPushEndpoint } from './PushDispatcher'
import { recordRetentionMilestone } from './Telemetry'

export { OUTBOUND_NOTIFICATION_CATEGORIES }
export type EngagementNotificationCategory = OutboundNotificationCategory

export interface EmpireCratePayload {
  source: string
  label: string
  planks: number
  stone: number
  iron?: number
  coal?: number
  gold: number
  manna?: number
  relicShards?: number
  hasteMinutes: number
}

/** Optional callback wired by Kingdom/Store to receive Supply Crates & Haste without circular imports. */
let empireCrateGrantHook: ((userId: number, crate: EmpireCratePayload) => boolean | void) | null = null
let empireProfileStatsHook: ((userId: number) => { empirePower: number, empireAge: number, empireHonor: number, incomingRaid: { attackerName: string, minutesLeft: number } | null }) | null = null

export function registerEmpireEngagementHooks(hooks: {
  grantCrate: (userId: number, crate: EmpireCratePayload) => boolean | void
  profileStats: (userId: number) => { empirePower: number, empireAge: number, empireHonor: number, incomingRaid: { attackerName: string, minutesLeft: number } | null }
}): void {
  empireCrateGrantHook = hooks.grantCrate
  empireProfileStatsHook = hooks.profileStats
}

/** Delivers an Empire Supply Crate immediately if founded, or banks it in `player_engagements` until Empire founding. */
export function grantOrBankEmpireCrate(userId: number, crate: EmpireCratePayload): void {
  ensureEngagementTables()
  try {
    const delivered = empireCrateGrantHook?.(userId, crate)
    if (delivered === true) return
    const kRows = db.unsafe('SELECT "id", "pending_crates_json" FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1', [userId]).execute() as unknown as { id: number, pending_crates_json: string }[]
    if (kRows[0]) {
      let existing: Array<Record<string, unknown>> = []
      try { existing = JSON.parse(kRows[0].pending_crates_json || '[]') } catch { existing = [] }
      if (!existing.some(c => c.source === crate.source)) {
        const next = [
          ...existing.slice(-19),
          {
            id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
            ...crate,
            createdAt: new Date().toISOString(),
          },
        ]
        db.unsafe('UPDATE "kingdoms" SET "pending_crates_json" = ?, "updated_at" = ? WHERE "id" = ?', [
          JSON.stringify(next),
          new Date().toISOString(),
          kRows[0].id,
        ]).execute()
      }
      return
    }
    const now = new Date().toISOString()
    db.unsafe(
      'INSERT OR IGNORE INTO "player_engagements" ("user_id", "streak_shields", "last_active_at", "created_at", "updated_at") VALUES (?, 1, ?, ?, ?)',
      [userId, now, now, now],
    ).execute()
    const eRows = db.unsafe('SELECT "pending_crates_json" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as { pending_crates_json?: string }[]
    let banked: Array<Record<string, unknown>> = []
    try { banked = JSON.parse(eRows[0]?.pending_crates_json || '[]') } catch { banked = [] }
    if (!banked.some(c => c.source === crate.source)) {
      const next = [
        ...banked.slice(-19),
        {
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          ...crate,
          createdAt: now,
        },
      ]
      db.unsafe('UPDATE "player_engagements" SET "pending_crates_json" = ?, "updated_at" = ? WHERE "user_id" = ?', [
        JSON.stringify(next),
        now,
        userId,
      ]).execute()
    }
  }
  catch { /* non-fatal crate bridge */ }
}

/** Drains pre-founding banked Supply Crates when a commander founds their Eternal Capital. */
export function drainBankedEmpireCrates(userId: number): Array<Record<string, unknown>> {
  ensureEngagementTables()
  try {
    const rows = db.unsafe('SELECT "pending_crates_json" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as { pending_crates_json?: string }[]
    let banked: Array<Record<string, unknown>> = []
    try { banked = JSON.parse(rows[0]?.pending_crates_json || '[]') } catch { banked = [] }
    if (banked.length > 0) {
      db.unsafe('UPDATE "player_engagements" SET "pending_crates_json" = \'[]\', "updated_at" = ? WHERE "user_id" = ?', [
        new Date().toISOString(),
        userId,
      ]).execute()
    }
    return banked
  }
  catch {
    return []
  }
}

/** Boot-independent fallback reader for Empire stats so module load order never drops stats. */
function readEmpireStatsSafe(userId: number): { empirePower: number, empireAge: number, empireHonor: number, incomingRaid: { attackerName: string, minutesLeft: number } | null } {
  if (empireProfileStatsHook) return empireProfileStatsHook(userId)
  try {
    const kRows = db.unsafe('SELECT "id", "age", "power_score", "honor_points" FROM "kingdoms" WHERE "user_id" = ?', [userId]).execute() as unknown as { id: number, age: number, power_score: number, honor_points: number }[]
    if (!kRows.length) return { empirePower: 0, empireAge: 0, empireHonor: 0, incomingRaid: null }
    let empirePower = 0
    let empireAge = 1
    let empireHonor = 0
    const ids: number[] = []
    for (const k of kRows) {
      ids.push(Number(k.id))
      empirePower += Number(k.power_score ?? 0)
      empireAge = Math.max(empireAge, Number(k.age ?? 1))
      empireHonor = Math.max(empireHonor, Number(k.honor_points ?? 0))
    }
    let incomingRaid: { attackerName: string, minutesLeft: number } | null = null
    const nowIso = new Date().toISOString()
    const raids = db.unsafe(
      `SELECT m."arrives_at", COALESCE(p."display_name", u."name", 'Raider') AS attacker_name
       FROM "world_marches" m
       LEFT JOIN "player_profiles" p ON p."user_id" = m."user_id"
       LEFT JOIN "users" u ON u."id" = m."user_id"
       WHERE m."target_kingdom_id" IN (${ids.map(() => '?').join(',')})
         AND m."kind" IN ('raid', 'revenge_raid', 'rally_attack')
         AND m."status" = 'marching' AND m."arrives_at" > ?
       ORDER BY m."arrives_at" ASC LIMIT 1`,
      [...ids, nowIso],
    ).execute() as unknown as { arrives_at: string, attacker_name: string }[]
    if (raids[0]) {
      const mins = Math.max(1, Math.ceil((Date.parse(raids[0].arrives_at) - Date.now()) / 60_000))
      incomingRaid = { attackerName: String(raids[0].attacker_name || 'Raider'), minutesLeft: mins }
    }
    return { empirePower, empireAge, empireHonor, incomingRaid }
  }
  catch {
    return { empirePower: 0, empireAge: 0, empireHonor: 0, incomingRaid: null }
  }
}

let schemaReady = false

export function resetEngagementSchemaCache(): void {
  schemaReady = false
}

export function ensureEngagementTables(): void {
  if (schemaReady) return
  ensureSqliteTunedSync()
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "notification_preferences" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "channel" TEXT NOT NULL,
      "enabled" INTEGER NOT NULL DEFAULT 1,
      "category" TEXT,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_notification_preferences_unique" ON "notification_preferences" ("user_id", "channel", "category")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_notification_preferences_user" ON "notification_preferences" ("user_id")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "notifications" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "uuid" TEXT,
      "user_id" INTEGER NOT NULL,
      "type" TEXT NOT NULL,
      "data" TEXT NOT NULL DEFAULT '{}',
      "read_at" TEXT,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_notifications_user_read" ON "notifications" ("user_id", "read_at")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_notifications_user_uuid" ON "notifications" ("user_id", "uuid")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "daily_podium_settlements" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "date_key" TEXT NOT NULL,
      "user_id" INTEGER NOT NULL,
      "rank" INTEGER NOT NULL,
      "renown_awarded" INTEGER NOT NULL,
      "settled_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_daily_podium_settlements_unique" ON "daily_podium_settlements" ("date_key", "user_id")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "season_era_archives" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "season_key" TEXT NOT NULL,
      "era_name" TEXT NOT NULL,
      "final_tier" INTEGER NOT NULL DEFAULT 0,
      "final_renown" INTEGER NOT NULL DEFAULT 0,
      "peak_streak" INTEGER NOT NULL DEFAULT 0,
      "trophy_label" TEXT NOT NULL DEFAULT '',
      "archived_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  const seaCols = db.unsafe('PRAGMA table_info("season_era_archives")').execute() as unknown as { name: string }[]
  const seaNames = new Set(seaCols.map(c => c.name))
  if (!seaNames.has('peak_streak')) db.unsafe('ALTER TABLE "season_era_archives" ADD COLUMN "peak_streak" INTEGER NOT NULL DEFAULT 0').execute()
  if (!seaNames.has('trophy_label')) db.unsafe('ALTER TABLE "season_era_archives" ADD COLUMN "trophy_label" TEXT NOT NULL DEFAULT \'\'').execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_season_era_archives_user_season" ON "season_era_archives" ("user_id", "season_key")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "player_engagements" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL UNIQUE,
      "current_streak" INTEGER NOT NULL DEFAULT 0,
      "best_streak" INTEGER NOT NULL DEFAULT 0,
      "activity_streak" INTEGER NOT NULL DEFAULT 0,
      "best_activity_streak" INTEGER NOT NULL DEFAULT 0,
      "streak_shields" INTEGER NOT NULL DEFAULT 1,
      "completed_dates_json" TEXT NOT NULL DEFAULT '[]',
      "shielded_dates_json" TEXT NOT NULL DEFAULT '[]',
      "last_completed_date" TEXT NOT NULL DEFAULT '',
      "last_check_in_date" TEXT NOT NULL DEFAULT '',
      "total_daily_wins" INTEGER NOT NULL DEFAULT 0,
      "total_contracts_claimed" INTEGER NOT NULL DEFAULT 0,
      "daily_reroll_date" TEXT NOT NULL DEFAULT '',
      "daily_reroll_count" INTEGER NOT NULL DEFAULT 0,
      "timezone" TEXT NOT NULL DEFAULT 'UTC',
      "locale" TEXT NOT NULL DEFAULT 'en',
      "quiet_hours_start" TEXT NOT NULL DEFAULT '22:00',
      "quiet_hours_end" TEXT NOT NULL DEFAULT '08:00',
      "urgent_raid_bypass_quiet" INTEGER NOT NULL DEFAULT 0,
      "win_back_stage" INTEGER NOT NULL DEFAULT 0,
      "win_back_next_at" TEXT NOT NULL DEFAULT '',
      "last_active_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_player_engagements_user" ON "player_engagements" ("user_id")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "daily_trial_runs" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "date_key" TEXT NOT NULL,
      "player_name" TEXT NOT NULL,
      "seed" INTEGER NOT NULL,
      "civilization" TEXT NOT NULL,
      "edict" TEXT NOT NULL DEFAULT 'standard',
      "format" TEXT NOT NULL DEFAULT 'blitz',
      "outcome" TEXT NOT NULL DEFAULT 'won',
      "score" INTEGER NOT NULL,
      "duration_seconds" INTEGER NOT NULL DEFAULT 0,
      "medal" TEXT NOT NULL DEFAULT 'bronze',
      "settlers" INTEGER NOT NULL DEFAULT 0,
      "buildings" INTEGER NOT NULL DEFAULT 0,
      "gold_bars" INTEGER NOT NULL DEFAULT 0,
      "splits_json" TEXT NOT NULL DEFAULT '[]',
      "checksum" TEXT NOT NULL DEFAULT '',
      "highscore_id" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_daily_trial_user_date" ON "daily_trial_runs" ("user_id", "date_key")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_daily_trial_date_score" ON "daily_trial_runs" ("date_key", "score" DESC, "duration_seconds" ASC)').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "daily_contract_progresses" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "period_type" TEXT NOT NULL DEFAULT 'daily',
      "period_key" TEXT NOT NULL,
      "slot_key" TEXT NOT NULL,
      "contract_id" TEXT NOT NULL,
      "reroll_version" INTEGER NOT NULL DEFAULT 0,
      "progress" INTEGER NOT NULL DEFAULT 0,
      "target" INTEGER NOT NULL DEFAULT 1,
      "completed_at" TEXT NOT NULL DEFAULT '',
      "claimed_at" TEXT NOT NULL DEFAULT '',
      "reward_renown" INTEGER NOT NULL DEFAULT 60,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_contract_user_period_slot" ON "daily_contract_progresses" ("user_id", "period_key", "slot_key")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "season_progresses" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "season_key" TEXT NOT NULL,
      "renown" INTEGER NOT NULL DEFAULT 0,
      "tier" INTEGER NOT NULL DEFAULT 0,
      "claimed_tiers_json" TEXT NOT NULL DEFAULT '[]',
      "unlocked_cosmetics_json" TEXT NOT NULL DEFAULT '[]',
      "guild_tag_snapshot" TEXT NOT NULL DEFAULT '',
      "weekly_guild_renown" INTEGER NOT NULL DEFAULT 0,
      "weekly_guild_week_key" TEXT NOT NULL DEFAULT '',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_season_user_key" ON "season_progresses" ("user_id", "season_key")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "player_deeds" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "deed_id" TEXT NOT NULL,
      "unlocked_at" TEXT NOT NULL,
      "points" INTEGER NOT NULL DEFAULT 10,
      "source_mode" TEXT NOT NULL DEFAULT 'skirmish',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_player_deeds_user_deed" ON "player_deeds" ("user_id", "deed_id")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "daily_spotlights" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "date_key" TEXT NOT NULL UNIQUE,
      "workshop_map_id" INTEGER NOT NULL,
      "map_title" TEXT NOT NULL,
      "author_user_id" INTEGER NOT NULL,
      "author_name" TEXT NOT NULL,
      "plays_during_spotlight" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "community_goals" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "week_key" TEXT NOT NULL UNIQUE,
      "goal_id" TEXT NOT NULL,
      "title" TEXT NOT NULL,
      "metric" TEXT NOT NULL,
      "current_value" INTEGER NOT NULL DEFAULT 0,
      "target_value" INTEGER NOT NULL DEFAULT 250,
      "completed_at" TEXT NOT NULL DEFAULT '',
      "participants_count" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "push_devices" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "platform" TEXT NOT NULL,
      "driver" TEXT NOT NULL,
      "token_hash" TEXT NOT NULL,
      "endpoint_or_token" TEXT NOT NULL,
      "p256dh" TEXT NOT NULL DEFAULT '',
      "auth_secret" TEXT NOT NULL DEFAULT '',
      "user_agent" TEXT NOT NULL DEFAULT '',
      "last_delivered_at" TEXT NOT NULL DEFAULT '',
      "failed_count" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_push_devices_user_hash" ON "push_devices" ("user_id", "token_hash")').execute()
  // Safe additive columns on existing SQLite installations
  for (const alter of [
    'ALTER TABLE "player_engagements" ADD COLUMN "last_streak_rescue_date" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "player_engagements" ADD COLUMN "pending_crates_json" TEXT NOT NULL DEFAULT \'[]\'',
    'ALTER TABLE "player_engagements" ADD COLUMN "classic_crates_date" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "player_engagements" ADD COLUMN "classic_crates_count" INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE "player_engagements" ADD COLUMN "last_weekly_digest_week" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "player_engagements" ADD COLUMN "last_comeback_at" TEXT NOT NULL DEFAULT \'\'',
  ]) {
    try { db.unsafe(alter).execute() } catch { /* column already exists */ }
  }

  // Hot query indexes for win-back sweeps, streak rescue scans, and notification inbox reads
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_player_engagements_winback" ON "player_engagements" ("win_back_stage", "last_active_at")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_player_engagements_streak" ON "player_engagements" ("current_streak", "last_completed_date")').execute()
  try {
    db.unsafe('CREATE INDEX IF NOT EXISTS "idx_notifications_user_id_desc" ON "notifications" ("user_id", "id" DESC)').execute()
  }
  catch { /* notifications table is created by framework notifications migration/driver */ }

  schemaReady = true
}

interface RawEngagementRow {
  id: number
  user_id: number
  current_streak: number
  best_streak: number
  activity_streak: number
  best_activity_streak: number
  streak_shields: number
  completed_dates_json: string
  shielded_dates_json: string
  last_completed_date: string
  last_check_in_date: string
  total_daily_wins: number
  total_contracts_claimed: number
  daily_reroll_date: string
  daily_reroll_count: number
  timezone: string
  locale: string
  quiet_hours_start: string
  quiet_hours_end: string
  urgent_raid_bypass_quiet: number
  win_back_stage: number
  win_back_next_at: string
  last_active_at: string
}

interface RawSeasonRow {
  id: number
  user_id: number
  season_key: string
  renown: number
  tier: number
  claimed_tiers_json: string
  unlocked_cosmetics_json: string
  guild_tag_snapshot: string
  weekly_guild_renown: number
  weekly_guild_week_key: string
}

interface RawTrialRunRow {
  id: number
  user_id: number
  date_key: string
  player_name: string
  seed: number
  civilization: string
  edict: string
  format: string
  outcome: string
  score: number
  duration_seconds: number
  medal: string
  settlers: number
  buildings: number
  gold_bars: number
  splits_json?: string
  highscore_id: number
  created_at: string
}

export interface DailyTrialBoardEntry {
  id: number
  rank: number
  userId: number
  playerName: string
  playerHandle?: string
  civilization: Race
  score: number
  durationSeconds: number
  medal: string
  settlers: number
  goldBars: number
  highscoreId: number
  hasReplay?: boolean
  createdAt: string
}

function parseJsonArray<T>(raw: string | null | undefined, fallback: T[] = []): T[] {
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : fallback
  }
  catch {
    return fallback
  }
}

function safeHandleFor(userId: number): string | undefined {
  try {
    const rows = db.unsafe('SELECT "handle" FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as { handle?: string }[]
    return rows[0]?.handle || undefined
  }
  catch {
    return undefined
  }
}

function safeFavoriteCivFor(userId: number): Race {
  try {
    const rows = db.unsafe('SELECT "favorite_civ" FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as { favorite_civ?: string }[]
    const c = rows[0]?.favorite_civ
    if (c === 'roman' || c === 'egyptian' || c === 'asian' || c === 'amazon') return c
  }
  catch { /* ignore */ }
  return 'roman'
}

function safeGuildTagFor(userId: number): string {
  try {
    const rows = db.unsafe('SELECT "guild_tag" FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as { guild_tag?: string }[]
    return String(rows[0]?.guild_tag || '').trim().toUpperCase().slice(0, 5)
  }
  catch {
    return ''
  }
}

/** Idempotently seeds strict opt-in defaults (`email` and `push` disabled; `database` enabled) for any missing category rows. */
export async function seedOptInNotificationPreferences(userId: number): Promise<void> {
  ensureEngagementTables()
  const now = new Date().toISOString()
  for (const category of OUTBOUND_NOTIFICATION_CATEGORIES) {
    for (const [channel, enabled] of [['database', 1], ['email', 0], ['push', 0]] as const) {
      await db.unsafe(
        `INSERT OR IGNORE INTO "notification_preferences" ("user_id", "channel", "enabled", "category", "created_at", "updated_at")
         VALUES (?, ?, ?, ?, ?, ?)`,
        [userId, channel, enabled, category, now, now],
      ).execute()
    }
  }
}

/** Ensures a player has a `player_engagements` row and applies automatic Streak Shield rescue if yesterday was missed. */
export async function ensurePlayerEngagement(userId: number, todayKey: string = utcDateKey(), touchActive = false): Promise<RawEngagementRow> {
  ensureEngagementTables()
  const nowIso = new Date().toISOString()
  let rows = db.unsafe('SELECT * FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as RawEngagementRow[]
  if (!rows[0]) {
    await db.unsafe(
      `INSERT OR IGNORE INTO "player_engagements" ("user_id", "streak_shields", "last_active_at", "created_at", "updated_at")
       VALUES (?, 1, ?, ?, ?)`,
      [userId, nowIso, nowIso, nowIso],
    ).execute()
    await seedOptInNotificationPreferences(userId)
    rows = await db.unsafe('SELECT * FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as RawEngagementRow[]
  }
  const row = rows[0]!
  const completed = parseJsonArray<string>(row.completed_dates_json)
  const shielded = parseJsonArray<string>(row.shielded_dates_json)

  // Automatic Streak Shield check: missed strictly yesterday while holding a streak from 2 days ago
  const yesterday = previousUtcDateKey(todayKey)
  const twoDaysAgo = previousUtcDateKey(yesterday)
  const shieldsEnabled = await isEngagementFeatureActive('engagement.streak_shields', userId)
  let shieldFired = false
  if (
    shieldsEnabled
    && row.streak_shields > 0
    && !completed.includes(todayKey)
    && !completed.includes(yesterday)
    && !shielded.includes(yesterday)
    && completed.includes(twoDaysAgo)
  ) {
    const nextShielded = [...new Set([...shielded, yesterday])].sort()
    const recomputed = computeDailyStreak(completed, todayKey, nextShielded)
    const nextShields = Math.max(0, row.streak_shields - 1)
    const claim = await db.unsafe(
      `UPDATE "player_engagements"
       SET "streak_shields" = ?, "shielded_dates_json" = ?, "current_streak" = ?, "best_streak" = ?, "updated_at" = ?
       WHERE "user_id" = ? AND "streak_shields" = ? AND "shielded_dates_json" = ?`,
      [nextShields, JSON.stringify(nextShielded), recomputed.currentStreak, Math.max(row.best_streak, recomputed.bestStreak), nowIso, userId, row.streak_shields, row.shielded_dates_json],
    ).execute()
    if (mutationCount(claim) > 0) {
      shieldFired = true
      row.streak_shields = nextShields
      row.shielded_dates_json = JSON.stringify(nextShielded)
      row.current_streak = recomputed.currentStreak
      row.best_streak = Math.max(row.best_streak, recomputed.bestStreak)

      try {
        ensureEngagementBroadcastHub()
        await useDatabase().send({
          userId,
          type: 'streak.shield_used',
          data: {
            title: `Streak Shield saved your ${recomputed.currentStreak}-day flame!`,
            body: `One Streak Shield bridged ${yesterday} automatically. Win today's trial to keep climbing.`,
            url: '/daily',
            shieldedDate: yesterday,
            streak: recomputed.currentStreak,
          },
          idempotencyKey: `streak-shield:${userId}:${yesterday}`,
        })
      }
      catch { /* non-fatal inbox write */ }
    }
  }

  // Always reconcile touchActive, win_back_stage reset, and Return Chest — even when a Streak Shield just fired!
  const latestShielded = parseJsonArray<string>(row.shielded_dates_json)
  const recomputed = computeDailyStreak(completed, todayKey, latestShielded)
  const wasDormant = touchActive && Number(row.win_back_stage ?? 0) >= 1
  if ((!shieldFired && recomputed.currentStreak !== row.current_streak) || touchActive) {
    await db.unsafe(
      `UPDATE "player_engagements"
       SET "current_streak" = ?, "best_streak" = ?, "last_active_at" = ?, "win_back_stage" = ?, "win_back_next_at" = ?, "updated_at" = ?
       WHERE "user_id" = ?`,
      [
        recomputed.currentStreak,
        Math.max(row.best_streak, recomputed.bestStreak),
        touchActive ? nowIso : row.last_active_at,
        touchActive ? 0 : row.win_back_stage,
        touchActive ? '' : row.win_back_next_at,
        nowIso,
        userId,
      ],
    ).execute()
    row.current_streak = recomputed.currentStreak
    row.best_streak = Math.max(row.best_streak, recomputed.bestStreak)
    if (touchActive) {
      row.last_active_at = nowIso
      row.win_back_stage = 0
      row.win_back_next_at = ''
    }
    // Governor's Return Chest: reward lapsed players returning after >= 72h (capped once per 14 days)
    if (wasDormant) {
      try {
        const cbRows = await db.unsafe('SELECT "last_comeback_at" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as { last_comeback_at?: string }[]
        const lastCb = cbRows[0]?.last_comeback_at ? Date.parse(cbRows[0].last_comeback_at) : 0
        if (!lastCb || Date.now() - lastCb > 14 * 86_400_000) {
          const cbClaim = await db.unsafe(
            'UPDATE "player_engagements" SET "last_comeback_at" = ? WHERE "user_id" = ? AND COALESCE("last_comeback_at", \'\') = ?',
            [nowIso, userId, cbRows[0]?.last_comeback_at || ''],
          ).execute()
          if (mutationCount(cbClaim) > 0) {
            grantOrBankEmpireCrate(userId, {
              source: `comeback:${todayKey}`,
              label: 'Governor\'s Return Chest',
              planks: 180,
              stone: 140,
              gold: 18,
              hasteMinutes: 45,
            })
            ensureEngagementBroadcastHub()
            await useDatabase().send({
              userId,
              type: 'engagement.comeback',
              data: {
                title: 'Welcome Back, Governor! Return Chest Delivered',
                body: 'Your settlers prepared a Governor\'s Return Chest (+180 planks, +140 stone, +18 gold, +45m Haste) in your Eternal Capital.',
                url: '/kingdom',
              },
              idempotencyKey: `comeback:${userId}:${todayKey}`,
            })
          }
        }
      }
      catch { /* non-fatal comeback chest */ }
    }
  }
  return row
}

function toStreakState(row: RawEngagementRow, todayKey: string): DailyStreakState {
  const completedDates = parseJsonArray<string>(row.completed_dates_json)
  const shieldedDates = parseJsonArray<string>(row.shielded_dates_json)
  const { currentStreak, bestStreak } = computeDailyStreak(completedDates, todayKey, shieldedDates)
  return {
    completedDates,
    shieldedDates,
    currentStreak,
    bestStreak: Math.max(bestStreak, row.best_streak),
    activityStreak: Math.max(currentStreak, row.activity_streak),
    bestActivityStreak: Math.max(bestStreak, row.best_activity_streak),
    streakShields: Math.max(0, Math.min(2, row.streak_shields)),
    bestScore: 0,
    totalDailyWins: Math.max(completedDates.length, row.total_daily_wins),
  }
}

export async function ensureSeasonRowAsync(userId: number, seasonKey = currentSeasonFor().seasonKey): Promise<RawSeasonRow> {
  ensureEngagementTables()
  const now = new Date().toISOString()
  const guildTag = safeGuildTagFor(userId)
  const weekKey = utcIsoWeekKey()
  let rows = await db.unsafe(
    'SELECT * FROM "season_progresses" WHERE "user_id" = ? AND "season_key" = ? LIMIT 1',
    [userId, seasonKey],
  ).execute() as unknown as RawSeasonRow[]
  if (!rows[0]) {
    await db.unsafe(
      `INSERT OR IGNORE INTO "season_progresses" ("user_id", "season_key", "renown", "tier", "claimed_tiers_json", "unlocked_cosmetics_json", "guild_tag_snapshot", "weekly_guild_renown", "weekly_guild_week_key", "created_at", "updated_at")
       VALUES (?, ?, 0, 0, '[]', '[]', ?, 0, ?, ?, ?)`,
      [userId, seasonKey, guildTag, weekKey, now, now],
    ).execute()
    rows = await db.unsafe(
      'SELECT * FROM "season_progresses" WHERE "user_id" = ? AND "season_key" = ? LIMIT 1',
      [userId, seasonKey],
    ).execute() as unknown as RawSeasonRow[]
  }
  return rows[0]!
}

export function ensureSeasonRow(userId: number, seasonKey = currentSeasonFor().seasonKey): RawSeasonRow {
  ensureEngagementTables()
  const now = new Date().toISOString()
  const guildTag = safeGuildTagFor(userId)
  const weekKey = utcIsoWeekKey()
  let rows = db.unsafe(
    'SELECT * FROM "season_progresses" WHERE "user_id" = ? AND "season_key" = ? LIMIT 1',
    [userId, seasonKey],
  ).execute() as unknown as RawSeasonRow[]
  if (!rows[0]) {
    db.unsafe(
      `INSERT OR IGNORE INTO "season_progresses" ("user_id", "season_key", "renown", "tier", "claimed_tiers_json", "unlocked_cosmetics_json", "guild_tag_snapshot", "weekly_guild_renown", "weekly_guild_week_key", "created_at", "updated_at")
       VALUES (?, ?, 0, 0, '[]', '[]', ?, 0, ?, ?, ?)`,
      [userId, seasonKey, guildTag, weekKey, now, now],
    ).execute()
    rows = db.unsafe(
      'SELECT * FROM "season_progresses" WHERE "user_id" = ? AND "season_key" = ? LIMIT 1',
      [userId, seasonKey],
    ).execute() as unknown as RawSeasonRow[]
  }
  return rows[0]!
}

/** Async version of `awardSeasonRenown` that awaits SQLite write-queue serialization safely under concurrent transactions. */
export async function awardSeasonRenownAsync(userId: number, amount: number, reason: string): Promise<{ renown: number, tier: number, tieredUp: boolean, newTiers: number[] }> {
  const rawDelta = Math.max(0, Math.round(amount))
  const season = currentSeasonFor()
  const row = await ensureSeasonRowAsync(userId, season.seasonKey)
  if (!row || rawDelta <= 0) return { renown: row?.renown ?? 0, tier: row?.tier ?? 0, tieredUp: false, newTiers: [] }

  let mult = 1
  try {
    if (getCommunityGoalState().festivalActive) mult *= 1.25
  }
  catch { /* ignore */ }
  if (isLiveOpsFlagActiveSync('liveops.double_renown_weekend')) {
    mult *= 2
  }
  if (season.daysRemaining <= 14 && Number(row.tier ?? 0) < 20) {
    mult *= 1.5
  }
  const delta = Math.max(1, Math.round(rawDelta * Math.min(2.5, mult)))

  const weekKey = utcIsoWeekKey()
  const guildTag = safeGuildTagFor(userId)
  const now = new Date().toISOString()

  await db.unsafe(
    `UPDATE "season_progresses"
     SET "renown" = "renown" + ?,
         "guild_tag_snapshot" = ?,
         "weekly_guild_renown" = CASE WHEN "weekly_guild_week_key" = ? THEN "weekly_guild_renown" + ? ELSE ? END,
         "weekly_guild_week_key" = ?,
         "updated_at" = ?
     WHERE "id" = ?`,
    [delta, guildTag, weekKey, delta, delta, weekKey, now, row.id],
  ).execute()

  const refreshed = await db.unsafe('SELECT "renown", "tier", "weekly_guild_renown" FROM "season_progresses" WHERE "id" = ? LIMIT 1', [row.id]).execute() as unknown as { renown: number, tier: number, weekly_guild_renown?: number }[]
  const nextRenown = Number(refreshed[0]?.renown ?? (row.renown + delta))
  const prevTier = Number(refreshed[0]?.tier ?? row.tier)
  const weeklyGuildRenown = Number(refreshed[0]?.weekly_guild_renown ?? 0)
  const { tier: nextTier } = seasonTierForRenown(nextRenown)
  let tierClaimed = false
  if (nextTier > prevTier) {
    const tierRes = await db.unsafe(
      'UPDATE "season_progresses" SET "tier" = ?, "updated_at" = ? WHERE "id" = ? AND "tier" = ?',
      [nextTier, now, row.id, prevTier],
    ).execute()
    tierClaimed = mutationCount(tierRes as never) > 0
  }

  if (guildTag && weeklyGuildRenown >= 500) {
    void syncPlayerDeeds({ id: userId, name: 'Commander' }, { 'guild-champion': now }, 'guild', { trustedServer: true }).catch(() => {})
  }

  const newTiers: number[] = []
  if (tierClaimed) {
    for (let t = prevTier + 1; t <= nextTier; t++) newTiers.push(t)
  }
  if (newTiers.length) {
    const topNew = newTiers[newTiers.length - 1]!
    const spec = SEASON_TIERS.find(s => s.tier === topNew)
    dispatch('season:tier-up', {
      userId,
      seasonKey: season.seasonKey,
      seasonName: season.name,
      tier: topNew,
      rewardLabel: spec?.label ?? `Paragon Supply Crate (Tier ${topNew})`,
      reason,
    })
  }
  return { renown: nextRenown, tier: nextTier, tieredUp: newTiers.length > 0, newTiers }
}

/** Awards Season Renown (applying the +25% Community Festival bonus when active) and dispatches `season:tier-up`. */
export function awardSeasonRenown(userId: number, amount: number, reason: string): { renown: number, tier: number, tieredUp: boolean, newTiers: number[] } {
  const rawDelta = Math.max(0, Math.round(amount))
  const season = currentSeasonFor()
  const row = ensureSeasonRow(userId, season.seasonKey)
  if (!row) {
    if (rawDelta > 0) void awardSeasonRenownAsync(userId, rawDelta, reason).catch(() => {})
    return { renown: rawDelta, tier: seasonTierForRenown(rawDelta).tier, tieredUp: false, newTiers: [] }
  }
  if (rawDelta <= 0) return { renown: row.renown, tier: row.tier, tieredUp: false, newTiers: [] }

  let mult = 1
  try {
    if (getCommunityGoalState().festivalActive) mult *= 1.25
  }
  catch { /* ignore */ }
  // Q1: Live-Ops Double Renown Weekend (Fri–Sun UTC or CLI/DB override) + late-season catch-up (<=14d remaining & tier < 20)
  if (isLiveOpsFlagActiveSync('liveops.double_renown_weekend')) {
    mult *= 2
  }
  if (season.daysRemaining <= 14 && Number(row.tier ?? 0) < 20) {
    mult *= 1.5
  }
  const delta = Math.max(1, Math.round(rawDelta * Math.min(2.5, mult)))

  const weekKey = utcIsoWeekKey()
  const guildTag = safeGuildTagFor(userId)
  const now = new Date().toISOString()

  // Atomic relative increment so concurrent grants never lose Renown
  db.unsafe(
    `UPDATE "season_progresses"
     SET "renown" = "renown" + ?,
         "guild_tag_snapshot" = ?,
         "weekly_guild_renown" = CASE WHEN "weekly_guild_week_key" = ? THEN "weekly_guild_renown" + ? ELSE ? END,
         "weekly_guild_week_key" = ?,
         "updated_at" = ?
     WHERE "id" = ?`,
    [delta, guildTag, weekKey, delta, delta, weekKey, now, row.id],
  ).execute()

  const refreshed = db.unsafe('SELECT "renown", "tier", "weekly_guild_renown" FROM "season_progresses" WHERE "id" = ? LIMIT 1', [row.id]).execute() as unknown as { renown: number, tier: number, weekly_guild_renown?: number }[]
  const nextRenown = Number(refreshed[0]?.renown ?? (row.renown + delta))
  const prevTier = Number(refreshed[0]?.tier ?? row.tier)
  const weeklyGuildRenown = Number(refreshed[0]?.weekly_guild_renown ?? 0)
  const { tier: nextTier } = seasonTierForRenown(nextRenown)
  let tierClaimed = false
  if (nextTier > prevTier) {
    const tierRes = db.unsafe(
      'UPDATE "season_progresses" SET "tier" = ?, "updated_at" = ? WHERE "id" = ? AND "tier" = ?',
      [nextTier, now, row.id, prevTier],
    ).execute()
    tierClaimed = mutationCount(tierRes as never) > 0
  }

  // K11: Award server-only 'guild-champion' Royal Deed once commander contributes >= 500 weekly guild renown
  if (guildTag && weeklyGuildRenown >= 500) {
    void syncPlayerDeeds({ id: userId, name: 'Commander' }, { 'guild-champion': now }, 'guild', { trustedServer: true }).catch(() => {})
  }

  const newTiers: number[] = []
  if (tierClaimed) {
    for (let t = prevTier + 1; t <= nextTier; t++) newTiers.push(t)
  }
  if (newTiers.length) {
    const topNew = newTiers[newTiers.length - 1]!
    const spec = SEASON_TIERS.find(s => s.tier === topNew)
    dispatch('season:tier-up', {
      userId,
      seasonKey: season.seasonKey,
      seasonName: season.name,
      tier: topNew,
      rewardLabel: spec?.label ?? `Paragon Supply Crate (Tier ${topNew})`,
      reason,
    })
  }
  return { renown: nextRenown, tier: nextTier, tieredUp: newTiers.length > 0, newTiers }
}

/** Increments the shared global weekly Community Goal counter (strictly matching this week's active metric). */
export function incrementCommunityGoal(metric: 'daily_wins' | 'gold_bars' | 'raids_won' | 'contracts_claimed', amount = 1): void {
  ensureEngagementTables()
  const weekKey = utcIsoWeekKey()
  const spec = communityGoalFor(weekKey)
  const now = new Date().toISOString()
  db.unsafe(
    `INSERT OR IGNORE INTO "community_goals" ("week_key", "goal_id", "title", "metric", "current_value", "target_value", "participants_count", "created_at", "updated_at")
     VALUES (?, ?, ?, ?, 0, ?, 0, ?, ?)`,
    [weekKey, spec.id, spec.title, spec.metric, spec.targetValue, now, now],
  ).execute()
  if (spec.metric !== metric) return
  const inc = Math.max(1, Math.min(500, Math.round(amount)))
  db.unsafe(
    `UPDATE "community_goals"
     SET "current_value" = "current_value" + ?,
         "participants_count" = "participants_count" + 1,
         "completed_at" = CASE WHEN "completed_at" = '' AND ("current_value" + ?) >= "target_value" THEN ? ELSE "completed_at" END,
         "updated_at" = ?
     WHERE "week_key" = ?`,
    [inc, inc, now, now, weekKey],
  ).execute()
}

export function getCommunityGoalState(weekKey: string = utcIsoWeekKey()) {
  ensureEngagementTables()
  const spec = communityGoalFor(weekKey)
  const now = new Date().toISOString()
  db.unsafe(
    `INSERT OR IGNORE INTO "community_goals" ("week_key", "goal_id", "title", "metric", "current_value", "target_value", "participants_count", "created_at", "updated_at")
     VALUES (?, ?, ?, ?, 0, ?, 0, ?, ?)`,
    [weekKey, spec.id, spec.title, spec.metric, spec.targetValue, now, now],
  ).execute()
  const rows = db.unsafe('SELECT * FROM "community_goals" WHERE "week_key" = ? LIMIT 1', [weekKey]).execute() as unknown as {
    current_value: number
    target_value: number
    participants_count: number
    completed_at: string
  }[]
  const row = rows[0]
  const currentValue = Number(row?.current_value ?? 0)
  const targetValue = Number(row?.target_value ?? spec.targetValue)
  const season = currentSeasonFor()
  const chapter = eraChapterForProgress(season.eraId, currentValue, targetValue)
  return {
    weekKey,
    eraId: season.eraId,
    chapterIndex: chapter.chapter,
    chapterTitle: chapter.title,
    loreSnippet: chapter.chronicleText,
    title: spec.title,
    metricLabel: spec.metricLabel,
    currentValue,
    targetValue,
    participants: Number(row?.participants_count ?? 0),
    festivalActive: Boolean(row?.completed_at) || currentValue >= targetValue,
  }
}

export function getDailySpotlight(dateKeyInput: string = utcDateKey()) {
  ensureEngagementTables()
  const today = utcDateKey()
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(dateKeyInput) ? dateKeyInput : today
  let rows = db.unsafe(
    `SELECT s.*, p."handle" AS author_handle
     FROM "daily_spotlights" s
     LEFT JOIN "player_profiles" p ON p."user_id" = s."author_user_id"
     WHERE s."date_key" = ? LIMIT 1`,
    [dateKey],
  ).execute() as unknown as {
    date_key: string
    workshop_map_id: number
    map_title: string
    author_user_id: number
    author_name: string
    author_handle?: string
    plays_during_spotlight: number
  }[]
  // Only roll a new spotlight row for TODAY'S UTC date — prevents unauthenticated `?date=spam` DB pollution & push bombing!
  if (!rows[0] && dateKey === today) {
    rollDailySpotlight(dateKey)
    rows = db.unsafe(
      `SELECT s.*, p."handle" AS author_handle
       FROM "daily_spotlights" s
       LEFT JOIN "player_profiles" p ON p."user_id" = s."author_user_id"
       WHERE s."date_key" = ? LIMIT 1`,
      [dateKey],
    ).execute() as unknown as typeof rows
  }
  const r = rows[0]
  if (!r) return null
  return {
    dateKey: r.date_key,
    workshopMapId: Number(r.workshop_map_id),
    title: String(r.map_title),
    authorUserId: Number(r.author_user_id),
    authorName: String(r.author_name),
    authorHandle: r.author_handle ? String(r.author_handle) : undefined,
    plays: Number(r.plays_during_spotlight ?? 0),
  }
}

/** Rotates today's Featured Workshop Map with a 30-day non-repeat cooldown and notifies the author. */
export function rollDailySpotlight(dateKey: string = utcDateKey()): boolean {
  ensureEngagementTables()
  const existing = db.unsafe('SELECT "id" FROM "daily_spotlights" WHERE "date_key" = ? LIMIT 1', [dateKey]).execute() as unknown as { id: number }[]
  if (existing[0]) return false

  try {
    const recentIds = db.unsafe(
      'SELECT "workshop_map_id" FROM "daily_spotlights" ORDER BY "date_key" DESC LIMIT 30',
    ).execute() as unknown as { workshop_map_id: number }[]
    const exclude = recentIds.map(r => Number(r.workshop_map_id)).filter(Boolean)
    const whereNot = exclude.length ? `WHERE "id" NOT IN (${exclude.map(() => '?').join(',')})` : ''
    let candidates = db.unsafe(
      `SELECT "id", "user_id", "author_name", "title" FROM "workshop_maps" ${whereNot} ORDER BY "upvotes" DESC, "plays" DESC, "id" DESC LIMIT 1`,
      exclude,
    ).execute() as unknown as { id: number, user_id: number, author_name: string, title: string }[]
    if (!candidates[0]) {
      candidates = db.unsafe(
        'SELECT "id", "user_id", "author_name", "title" FROM "workshop_maps" ORDER BY "upvotes" DESC, "id" DESC LIMIT 1',
      ).execute() as unknown as typeof candidates
    }
    const chosen = candidates[0]
    if (!chosen) return false
    const now = new Date().toISOString()
    const ins = db.unsafe(
      `INSERT OR IGNORE INTO "daily_spotlights" ("date_key", "workshop_map_id", "map_title", "author_user_id", "author_name", "plays_during_spotlight", "created_at", "updated_at")
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      [dateKey, chosen.id, chosen.title, chosen.user_id, chosen.author_name || 'Cartographer', now, now],
    ).execute()
    if (mutationCount(ins) === 0) return false
    dispatch('spotlight:featured', {
      dateKey,
      workshopMapId: Number(chosen.id),
      mapTitle: String(chosen.title),
      authorUserId: Number(chosen.user_id),
    })
    return true
  }
  catch {
    return false
  }
}

export function recordSpotlightPlay(workshopMapId: number, dateKey: string = utcDateKey(), userId?: number): boolean {
  ensureEngagementTables()
  try {
    const res = db.unsafe(
      'UPDATE "daily_spotlights" SET "plays_during_spotlight" = "plays_during_spotlight" + 1 WHERE "date_key" = ? AND "workshop_map_id" = ?',
      [dateKey, workshopMapId],
    ).execute()
    const credited = mutationCount(res) > 0
    // K11: Track distinct Spotlight map plays per player & award 'workshop-explorer' Royal Deed at 3 distinct maps
    if (credited && userId && userId > 0) {
      db.unsafe(`
        CREATE TABLE IF NOT EXISTS "spotlight_user_plays" (
          "user_id" INTEGER NOT NULL,
          "workshop_map_id" INTEGER NOT NULL,
          "played_at" TEXT NOT NULL,
          PRIMARY KEY ("user_id", "workshop_map_id")
        )
      `).execute()
      const now = new Date().toISOString()
      db.unsafe(
        'INSERT OR IGNORE INTO "spotlight_user_plays" ("user_id", "workshop_map_id", "played_at") VALUES (?, ?, ?)',
        [userId, workshopMapId, now],
      ).execute()
      const cntRows = db.unsafe(
        'SELECT COUNT(*) AS cnt FROM "spotlight_user_plays" WHERE "user_id" = ?',
        [userId],
      ).execute() as unknown as { cnt: number }[]
      if (Number(cntRows[0]?.cnt ?? 0) >= 3) {
        void syncPlayerDeeds({ id: userId, name: 'Commander' }, { 'workshop-explorer': now }, 'workshop', { trustedServer: true }).catch(() => {})
      }
    }
    return credited
  }
  catch {
    return false
  }
}

function queryDailyBoardRaw(dateKey: string, limit: number): DailyTrialBoardEntry[] {
  ensureEngagementTables()
  ensureHighscoreTable()
  ensureSocialTables()
  const rows = db.unsafe(
    `SELECT r.*, p."handle" AS player_handle,
            CASE WHEN h."replay_json" IS NOT NULL AND LENGTH(h."replay_json") > 10 THEN 1 ELSE 0 END AS has_replay
     FROM "daily_trial_runs" r
     LEFT JOIN "player_profiles" p ON p."user_id" = r."user_id"
     LEFT JOIN "highscores" h ON h."id" = r."highscore_id"
     WHERE r."date_key" = ? AND r."outcome" = 'won'
     ORDER BY r."score" DESC, r."duration_seconds" ASC, r."id" ASC
     LIMIT ?`,
    [dateKey, limit],
  ).execute() as unknown as Array<RawTrialRunRow & { player_handle?: string, has_replay?: number }>
  return rows.map((r, i) => ({
    id: Number(r.id),
    rank: i + 1,
    userId: Number(r.user_id),
    playerName: String(r.player_name || 'Commander'),
    playerHandle: r.player_handle ? String(r.player_handle) : undefined,
    civilization: (r.civilization as Race) || 'roman',
    score: Number(r.score) || 0,
    durationSeconds: Number(r.duration_seconds) || 0,
    medal: String(r.medal || 'bronze'),
    settlers: Number(r.settlers) || 0,
    goldBars: Number(r.gold_bars) || 0,
    highscoreId: Number(r.highscore_id) || 0,
    hasReplay: Boolean(r.has_replay),
    createdAt: String(r.created_at || ''),
  }))
}

/** Public run lookup powering the `?challenge=<id>` Rival Pace HUD in `/play`. */
export function getDailyTrialRunById(id: number) {
  ensureEngagementTables()
  const cleanId = Math.floor(Number(id))
  if (!Number.isFinite(cleanId) || cleanId < 1) throw new RoomError('Invalid Daily Trial run id.', 404)
  const rows = db.unsafe(
    `SELECT r.*, p."handle" AS player_handle
     FROM "daily_trial_runs" r
     LEFT JOIN "player_profiles" p ON p."user_id" = r."user_id"
     WHERE r."id" = ? OR r."highscore_id" = ?
     LIMIT 1`,
    [cleanId, cleanId],
  ).execute() as unknown as Array<RawTrialRunRow & { player_handle?: string }>
  const r = rows[0]
  if (!r) throw new RoomError('Daily Trial run not found.', 404)
  let splits: Array<{ seconds: number, score: number, settlers: number, goldBars: number }> = []
  try { splits = JSON.parse(String(r.splits_json || '[]')) } catch { splits = [] }
  return {
    id: Number(r.id),
    highscoreId: Number(r.highscore_id || 0),
    dateKey: r.date_key,
    seed: Number(r.seed),
    playerName: String(r.player_name || 'Commander'),
    playerHandle: r.player_handle ? String(r.player_handle) : undefined,
    civilization: (r.civilization as Race) || 'roman',
    score: Number(r.score || 0),
    durationSeconds: Number(r.duration_seconds || 0),
    medal: String(r.medal || 'bronze'),
    splits,
  }
}

export async function listDailyTrialLeaderboard(options: {
  dateKey?: string
  scope?: 'global' | 'friends'
  viewerId?: number | null
  limit?: number
} = {}): Promise<{ dateKey: string, entries: DailyTrialBoardEntry[], participantCount: number }> {
  ensureEngagementTables()
  const dateKey = options.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(options.dateKey) ? options.dateKey : utcDateKey()
  const limit = Math.max(1, Math.min(100, Math.round(Number(options.limit) || 50)))
  const scope = options.scope === 'friends' ? 'friends' : 'global'

  const cntRows = db.unsafe(
    'SELECT COUNT(*) as cnt FROM "daily_trial_runs" WHERE "date_key" = ? AND "outcome" = \'won\'',
    [dateKey],
  ).execute() as unknown as { cnt: number }[]
  const participantCount = Number(cntRows[0]?.cnt ?? 0)

  if (scope === 'friends' && options.viewerId) {
    const friendIds = getAcceptedFriendIds(options.viewerId)
    const ids = [...new Set([options.viewerId, ...friendIds])]
    const rows = db.unsafe(
      `SELECT r.*, p."handle" AS player_handle,
              CASE WHEN h."replay_json" IS NOT NULL AND LENGTH(h."replay_json") > 10 THEN 1 ELSE 0 END AS has_replay
       FROM "daily_trial_runs" r
       LEFT JOIN "player_profiles" p ON p."user_id" = r."user_id"
       LEFT JOIN "highscores" h ON h."id" = r."highscore_id"
       WHERE r."date_key" = ? AND r."outcome" = 'won' AND r."user_id" IN (${ids.map(() => '?').join(',')})
       ORDER BY r."score" DESC, r."duration_seconds" ASC, r."id" ASC
       LIMIT ?`,
      [dateKey, ...ids, limit],
    ).execute() as unknown as Array<RawTrialRunRow & { player_handle?: string, has_replay?: number }>
    return {
      dateKey,
      entries: rows.map((r, i) => ({
        id: Number(r.id),
        rank: i + 1,
        userId: Number(r.user_id),
        playerName: String(r.player_name || 'Commander'),
        playerHandle: r.player_handle ? String(r.player_handle) : undefined,
        civilization: (r.civilization as Race) || 'roman',
        score: Number(r.score) || 0,
        durationSeconds: Number(r.duration_seconds) || 0,
        medal: String(r.medal || 'bronze'),
        settlers: Number(r.settlers) || 0,
        goldBars: Number(r.gold_bars) || 0,
        highscoreId: Number(r.highscore_id) || 0,
        hasReplay: Boolean(r.has_replay),
        createdAt: String(r.created_at || ''),
      })),
      participantCount,
    }
  }

  const key = cacheKey('engagement:daily-board', { dateKey, limit })
  try {
    const entries = await cache
      .tags(['engagement:daily', `engagement:day:${dateKey}`])
      .remember(key, 60, () => queryDailyBoardRaw(dateKey, limit))
    return { dateKey, entries, participantCount }
  }
  catch {
    return { dateKey, entries: queryDailyBoardRaw(dateKey, limit), participantCount }
  }
}

export async function invalidateDailyBoardCache(dateKey: string): Promise<void> {
  try {
    await cache.tags([`engagement:day:${dateKey}`]).flush()
  }
  catch { /* ignore cache driver misses */ }
}

function getAcceptedFriendIds(userId: number): number[] {
  try {
    const rows = db.unsafe(
      'SELECT "requester_id", "addressee_id" FROM "friendships" WHERE "status" = \'accepted\' AND ("requester_id" = ? OR "addressee_id" = ?)',
      [userId, userId],
    ).execute() as unknown as { requester_id: number, addressee_id: number }[]
    return rows.map(r => (Number(r.requester_id) === userId ? Number(r.addressee_id) : Number(r.requester_id)))
  }
  catch {
    return []
  }
}

function getUserContractsState(userId: number, dateKey: string) {
  ensureEngagementTables()
  const rows = db.unsafe(
    'SELECT * FROM "daily_contract_progresses" WHERE "user_id" = ? AND "period_type" = \'daily\' AND "period_key" = ?',
    [userId, dateKey],
  ).execute() as unknown as {
    slot_key: string
    contract_id: string
    reroll_version: number
    progress: number
    target: number
    completed_at: string
    claimed_at: string
    reward_renown: number
  }[]
  const bySlot = new Map(rows.map(r => [r.slot_key, r]))
  const rerolls: Record<number, number> = {}
  for (const s of [0, 1, 2]) {
    rerolls[s] = Number(bySlot.get(`daily:${s}`)?.reroll_version ?? 0)
  }
  const specs = dailyContractsFor(dateKey, rerolls)
  return specs.map(spec => {
    const slotKey = `daily:${spec.slot}`
    const row = bySlot.get(slotKey)
    const progress = Math.min(spec.target, Number(row?.progress ?? 0))
    const completed = Boolean(row?.completed_at) || progress >= spec.target
    const claimed = Boolean(row?.claimed_at)
    return {
      slotKey,
      contract: spec,
      progress,
      target: spec.target,
      completed,
      claimed,
      rewardRenown: spec.rewardRenown,
    }
  })
}

function getWeeklyDecreeState(userId: number, weekKey: string) {
  ensureEngagementTables()
  const decree = weeklyDecreeFor(weekKey)
  const rows = db.unsafe(
    'SELECT "slot_key", "progress", "claimed_at" FROM "daily_contract_progresses" WHERE "user_id" = ? AND "period_type" = \'weekly\' AND "period_key" = ?',
    [userId, weekKey],
  ).execute() as unknown as { slot_key: string, progress: number, claimed_at: string }[]
  const bySlot = new Map(rows.map(r => [r.slot_key, r]))
  const steps = decree.steps.map(step => {
    const row = bySlot.get(`weekly:${step.id}`)
    const progress = Math.min(step.target, Number(row?.progress ?? 0))
    return {
      ...step,
      progress,
      completed: progress >= step.target,
    }
  })
  const claimed = Boolean(bySlot.get('weekly:claim')?.claimed_at)
  return {
    weekKey,
    id: decree.id,
    title: decree.title,
    tagline: decree.tagline,
    steps,
    allCompleted: steps.every(s => s.completed),
    claimed,
    rewardRenown: decree.rewardRenown,
  }
}

export function incrementWeeklyDecreeStep(userId: number, stepId: 'daily_wins' | 'contracts' | 'raids_or_expeditions' | 'guild_donations', amount = 1): void {
  ensureEngagementTables()
  const weekKey = utcIsoWeekKey()
  const decree = weeklyDecreeFor(weekKey)
  const step = decree.steps.find(s => s.id === stepId)
  if (!step) return
  const slotKey = `weekly:${step.id}`
  const now = new Date().toISOString()
  db.unsafe(
    `INSERT INTO "daily_contract_progresses" ("user_id", "period_type", "period_key", "slot_key", "contract_id", "reroll_version", "progress", "target", "completed_at", "claimed_at", "reward_renown", "created_at", "updated_at")
     VALUES (?, 'weekly', ?, ?, ?, 0, ?, ?, CASE WHEN ? >= ? THEN ? ELSE '' END, '', 0, ?, ?)
     ON CONFLICT("user_id", "period_key", "slot_key") DO UPDATE SET
       "progress" = MIN("target", "progress" + excluded."progress"),
       "completed_at" = CASE WHEN "completed_at" = '' AND MIN("target", "progress" + excluded."progress") >= "target" THEN excluded."updated_at" ELSE "completed_at" END,
       "updated_at" = excluded."updated_at"`,
    [userId, weekKey, slotKey, decree.id, amount, step.target, amount, step.target, now, now, now],
  ).execute()
}

export async function getDailyHubFor(viewer: { id: number, name: string } | null, dateKey: string = utcDateKey()) {
  ensureEngagementTables()
  const today = dailyChallengeFor(dateKey)
  const yesterdayKey = previousUtcDateKey(dateKey)
  const weekKey = utcIsoWeekKey()
  const seasonSpec = currentSeasonFor()
  const flags = await getAllEngagementFlags(viewer?.id ?? null)
  const [globalBoard, yesterdayBoard] = await Promise.all([
    listDailyTrialLeaderboard({ dateKey, scope: 'global', limit: 25 }),
    listDailyTrialLeaderboard({ dateKey: yesterdayKey, scope: 'global', limit: 3 }),
  ])

  let friendsBoard: DailyTrialBoardEntry[] = []
  let streak: DailyStreakState | null = null
  let checkedInToday = false
  let contracts = dailyContractsFor(dateKey).map(c => ({
    slotKey: `daily:${c.slot}`,
    contract: c,
    progress: 0,
    target: c.target,
    completed: false,
    claimed: false,
    rewardRenown: c.rewardRenown,
  }))
  let rerollsRemaining = 1
  let weeklyDecree = {
    weekKey,
    id: weeklyDecreeFor(weekKey).id,
    title: weeklyDecreeFor(weekKey).title,
    tagline: weeklyDecreeFor(weekKey).tagline,
    steps: weeklyDecreeFor(weekKey).steps.map(s => ({ ...s, progress: 0, completed: false })),
    allCompleted: false,
    claimed: false,
    rewardRenown: weeklyDecreeFor(weekKey).rewardRenown,
  }
  let seasonState = {
    ...seasonSpec,
    renown: 0,
    tier: 0,
    nextTierRenown: SEASON_TIERS[0]!.renownRequired,
    claimableTiers: [] as number[],
    claimedTiers: [] as number[],
    unlockedCosmetics: [] as string[],
  }
  let favoriteCiv: Race = 'roman'
  let incomingRaid: { attackerName: string, minutesLeft: number } | null = null
  let overtakenBy: { name: string, delta: number, scoreId?: number } | null = null
  let lastRaidDefense: { attackerName: string, won: boolean, wounded: number } | null = null
  let overnightPlanks = 0
  let shieldUsedRecently = false
  let contractsReadyToClaim = 0

  if (viewer) {
    // Always evaluate streaks & shields against authoritative server UTC today (never client-supplied ?date=!)
    const serverTodayKey = utcDateKey()
    const eng = await ensurePlayerEngagement(viewer.id, serverTodayKey, true)
    streak = toStreakState(eng, serverTodayKey)
    checkedInToday = eng.last_check_in_date === serverTodayKey
    rerollsRemaining = eng.daily_reroll_date === serverTodayKey ? Math.max(0, 1 - eng.daily_reroll_count) : 1
    shieldUsedRecently = streak.shieldedDates.includes(previousUtcDateKey(serverTodayKey))
    contracts = getUserContractsState(viewer.id, serverTodayKey)
    contractsReadyToClaim = contracts.filter(c => c.completed && !c.claimed).length
    weeklyDecree = getWeeklyDecreeState(viewer.id, weekKey)
    friendsBoard = (await listDailyTrialLeaderboard({ dateKey, scope: 'friends', viewerId: viewer.id, limit: 25 })).entries
    favoriteCiv = safeFavoriteCivFor(viewer.id)
    incomingRaid = readEmpireStatsSafe(viewer.id).incomingRaid

    // Wire the 3 reactive Herald Dispatch branches: rival overtakes, unread raid defenses, and overnight planks
    try {
      const ovRows = db.unsafe(
        'SELECT "data" FROM "notifications" WHERE "user_id" = ? AND "type" = \'rival.overtaken\' AND "read_at" IS NULL ORDER BY "id" DESC LIMIT 1',
        [viewer.id],
      ).execute() as unknown as { data: string }[]
      if (ovRows[0]?.data) {
        const d = JSON.parse(ovRows[0].data) as { challengerName?: string, delta?: number, scoreId?: number }
        if (d.challengerName) overtakenBy = { name: d.challengerName, delta: Number(d.delta ?? 0), scoreId: d.scoreId }
      }
    }
    catch { /* ignore */ }
    try {
      const defRows = db.unsafe(
        `SELECT r."attacker_name", r."winner", r."defender_wounded_json"
         FROM "raid_reports" r
         WHERE r."defender_user_id" = ? AND r."read_by_defender" = 0 AND r."kind" IN ('raid', 'revenge_raid', 'rally_attack', 'live_siege')
         ORDER BY r."id" DESC LIMIT 1`,
        [viewer.id],
      ).execute() as unknown as { attacker_name: string, winner: string, defender_wounded_json: string }[]
      if (defRows[0]) {
        const w = JSON.parse(defRows[0].defender_wounded_json || '{}') as Record<string, number>
        const woundedCount = Object.values(w).reduce((sum, n) => sum + (Number(n) || 0), 0)
        lastRaidDefense = {
          attackerName: String(defRows[0].attacker_name || 'Raider'),
          won: defRows[0].winner === 'defender',
          wounded: woundedCount,
        }
      }
    }
    catch { /* ignore */ }
    try {
      const kRows = db.unsafe(
        'SELECT "id", "last_simulated_at" FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1',
        [viewer.id],
      ).execute() as unknown as { id?: number, last_simulated_at?: string }[]
      if (kRows[0]?.id && kRows[0]?.last_simulated_at) {
        const elapsedHours = Math.max(0, Math.min(24, (Date.now() - Date.parse(kRows[0].last_simulated_at)) / 3_600_000))
        if (elapsedHours >= 0.25) {
          const sawRows = db.unsafe(
            'SELECT COALESCE(SUM("level"), 0) AS lv FROM "kingdom_buildings" WHERE "kingdom_id" = ? AND "building_type" IN (\'sawmill\', \'woodcutter\') AND "status" = \'active\'',
            [kRows[0].id],
          ).execute() as unknown as { lv?: number }[]
          const sawLevels = Number(sawRows[0]?.lv ?? 0)
          overnightPlanks = Math.max(0, Math.floor(elapsedHours * Math.max(4, sawLevels * 7)))
        }
      }
    }
    catch { /* ignore */ }

    const sRow = ensureSeasonRow(viewer.id, seasonSpec.seasonKey)
    const claimedTiers = parseJsonArray<number>(sRow.claimed_tiers_json)
    const unlockedCosmetics = parseJsonArray<string>(sRow.unlocked_cosmetics_json)
    const tierMeta = seasonTierForRenown(sRow.renown)
    seasonState = {
      ...seasonSpec,
      renown: sRow.renown,
      tier: tierMeta.tier,
      nextTierRenown: tierMeta.nextTierRenown,
      claimableTiers: claimableTiersFor(sRow.renown, claimedTiers),
      claimedTiers,
      unlockedCosmetics,
    }
  }

  const heraldDispatch = composeHeraldDispatch({
    favoriteCiv,
    streak: streak?.currentStreak ?? 0,
    shieldUsedRecently,
    edictTitle: today.edictTitle,
    contractsReadyToClaim,
    incomingRaid,
    overtakenBy,
    lastRaidDefense,
    overnightPlanks,
  })

  return {
    today: {
      ...today,
      countdownMs: msUntilUtcMidnight(),
    },
    heraldDispatch,
    streak,
    checkedInToday,
    contracts,
    rerollsRemaining,
    weeklyDecree,
    communityGoal: getCommunityGoalState(weekKey),
    spotlight: getDailySpotlight(dateKey),
    season: seasonState,
    eraArchives: viewer ? listSeasonEraArchives(viewer.id) : [],
    dailyBoard: {
      entries: globalBoard.entries,
      friends: friendsBoard,
      yesterdayPodium: yesterdayBoard.entries,
      participantCount: globalBoard.participantCount,
    },
    archiveDates: recentArchiveDates(dateKey, 7),
    flags,
  }
}

/** The language in `locales/` closest to what a player asked for, or null when there is none. */
async function supportedLocale(asked: unknown): Promise<string | null> {
  if (typeof asked !== 'string') return null
  await ensureLocalesLoaded()
  return matchLocale(asked, getAvailableLocales())
}

export async function recordDailyCheckIn(player: { id: number, name: string }, options: { timezone?: string, locale?: string, localStreak?: Partial<DailyStreakState> } = {}) {
  const todayKey = utcDateKey()
  const eng = await ensurePlayerEngagement(player.id, todayKey, true)
  const now = new Date().toISOString()

  let completed = parseJsonArray<string>(eng.completed_dates_json)
  let shielded = parseJsonArray<string>(eng.shielded_dates_json)
  // L5: Bounded guest-to-account streak migration on first check-in: strictly <= 3 past days (never todayKey)
  if (completed.length === 0 && !eng.last_check_in_date && options.localStreak?.completedDates?.length) {
    const allowedWindow = new Set(recentArchiveDates(todayKey, 3))
    const safeLocal = {
      completedDates: options.localStreak.completedDates.filter(d => allowedWindow.has(d) && d !== todayKey).slice(0, 3),
      shieldedDates: [],
    }
    const merged = mergeDailyStreakStates(safeLocal, toStreakState(eng, todayKey), todayKey)
    completed = merged.completedDates
    shielded = merged.shieldedDates
  }

  const tzRaw = typeof options.timezone === 'string' ? options.timezone.trim() : ''
  let tz = eng.timezone
  if (tzRaw.length >= 2 && tzRaw.length <= 64) {
    try {
      Intl.DateTimeFormat('en-US', { timeZone: tzRaw })
      tz = tzRaw
    }
    catch { /* ignore invalid IANA timezone */ }
  }
  const loc = await supportedLocale(options.locale) ?? eng.locale
  const activityStreak = eng.last_check_in_date === todayKey
    ? eng.activity_streak
    : (eng.last_check_in_date === previousUtcDateKey(todayKey) ? eng.activity_streak + 1 : 1)
  const bestActivity = Math.max(eng.best_activity_streak, activityStreak)
  const recomputed = computeDailyStreak(completed, todayKey, shielded)

  let newlyCheckedIn = false
  await transaction(async () => {
    const claim = await db.unsafe(
      `UPDATE "player_engagements"
       SET "last_check_in_date" = ?, "activity_streak" = ?, "best_activity_streak" = ?,
           "completed_dates_json" = ?, "shielded_dates_json" = ?, "current_streak" = ?, "best_streak" = ?,
           "timezone" = ?, "locale" = ?, "last_active_at" = ?, "win_back_stage" = 0, "win_back_next_at" = '', "updated_at" = ?
       WHERE "user_id" = ? AND COALESCE("last_check_in_date", '') != ?`,
      [
        todayKey,
        activityStreak,
        bestActivity,
        JSON.stringify(completed),
        JSON.stringify(shielded),
        recomputed.currentStreak,
        Math.max(eng.best_streak, recomputed.bestStreak),
        tz,
        loc,
        now,
        now,
        player.id,
        todayKey,
      ],
    ).execute()
    newlyCheckedIn = mutationCount(claim) > 0
    if (!newlyCheckedIn) {
      await db.unsafe(
        'UPDATE "player_engagements" SET "timezone" = ?, "locale" = ?, "last_active_at" = ?, "updated_at" = ? WHERE "user_id" = ?',
        [tz, loc, now, now, player.id],
      ).execute()
    }
  })

  const alreadyCheckedIn = !newlyCheckedIn
  const renownAwarded = alreadyCheckedIn ? 0 : 25
  const seasonResult = renownAwarded ? awardSeasonRenown(player.id, renownAwarded, 'daily-check-in') : null

  return {
    checkedIn: true,
    alreadyCheckedIn,
    renownAwarded,
    activityStreak,
    streak: {
      ...toStreakState({ ...eng, completed_dates_json: JSON.stringify(completed), shielded_dates_json: JSON.stringify(shielded), activity_streak: activityStreak, best_activity_streak: bestActivity }, todayKey),
    },
    season: seasonResult,
  }
}

export async function submitDailyTrialRun(player: { id: number, name: string }, fields: Record<string, unknown>) {
  ensureEngagementTables()
  const todayUtc = utcDateKey()
  const dateKey = typeof fields.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fields.dateKey)
    ? fields.dateKey
    : todayUtc
  if (dateKey > todayUtc) {
    throw new RoomError('Future Daily Trial dates cannot be submitted.', 422)
  }
  const challenge = dailyChallengeFor(dateKey)
  const seed = Number(fields.seed ?? challenge.seed)
  if (seed !== challenge.seed) {
    throw new RoomError(`Daily Trial seed mismatch for ${dateKey}. Expected #${challenge.seed}.`, 422)
  }

  const outcome = fields.outcome === 'attempted' ? 'attempted' : 'won'
  const score = Math.max(0, Math.min(250_000, Math.round(Number(fields.score ?? 0))))
  const durationSeconds = Math.max(0, Math.min(864_000, Math.round(Number(fields.durationSeconds ?? 0))))
  if (outcome === 'won' && durationSeconds < 30) {
    throw new RoomError('Daily Trial win duration is below minimum plausible settlement time.', 422)
  }
  const settlers = Math.max(0, Math.min(50_000, Math.round(Number(fields.settlers ?? 0))))
  const buildings = Math.max(0, Math.min(5_000, Math.round(Number(fields.buildings ?? 0))))
  const goldBars = Math.max(0, Math.min(5_000, Math.round(Number(fields.goldBars ?? 0))))
  const checksum = String(fields.checksum ?? '').replace(/[^a-f0-9]/gi, '').slice(0, 64)
  let highscoreId = Math.max(0, Math.round(Number(fields.highscoreId ?? 0)))
  if (highscoreId > 0) {
    // K16: Verify highscore ownership before linking to prevent cross-account replay hijacking
    try {
      const hRows = db.unsafe(
        'SELECT "id" FROM "highscores" WHERE "id" = ? AND "user_id" = ? LIMIT 1',
        [highscoreId, player.id],
      ).execute() as unknown as { id: number }[]
      if (!hRows[0]) highscoreId = 0
    }
    catch { highscoreId = 0 }
  }
  const imperatorMode = Boolean(fields.imperatorMode)
  const medal = dailyTrialMedalFor(challenge, outcome, durationSeconds)
  const cleanSplits = Array.isArray(fields.splits)
    ? fields.splits.slice(0, 12).map((s: unknown) => {
        const obj = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>
        return {
          seconds: Math.max(0, Math.min(864_000, Math.floor(Number(obj.seconds ?? 0)))),
          score: Math.max(0, Math.min(250_000, Math.floor(Number(obj.score ?? 0)))),
          settlers: Math.max(0, Math.min(50_000, Math.floor(Number(obj.settlers ?? 0)))),
          goldBars: Math.max(0, Math.min(5_000, Math.floor(Number(obj.goldBars ?? 0)))),
        }
      })
    : []
  const splitsJson = JSON.stringify(cleanSplits).slice(0, 2048)

  // Archive runs (dateKey < todayUtc) are practice-only: never award Renown, Streaks, Crates, or Community Goal!
  const isToday = dateKey === todayUtc
  const eng = await ensurePlayerEngagement(player.id, todayUtc, true)
  const now = new Date().toISOString()

  if (!isToday) {
    return {
      runId: 0,
      dateKey,
      medal,
      score,
      practiceOnly: true,
      firstWinToday: false,
      renownAwarded: 0,
      earnedShield: false,
      streak: toStreakState(eng, todayUtc),
    }
  }

  let previousUserScore = 0
  let firstWinToday = false
  let nextStreak = eng.current_streak
  let earnedShield = false
  let runId = 0

  await transaction(async () => {
    const existingRuns = await db.unsafe(
      'SELECT "id", "score", "outcome", "duration_seconds" FROM "daily_trial_runs" WHERE "user_id" = ? AND "date_key" = ? LIMIT 1',
      [player.id, dateKey],
    ).execute() as unknown as { id: number, score: number, outcome: string, duration_seconds: number }[]
    const prev = existingRuns[0]
    previousUserScore = prev ? Number(prev.score) : 0
    firstWinToday = outcome === 'won' && (!prev || prev.outcome !== 'won')

    if (!prev) {
      await db.unsafe(
        `INSERT INTO "daily_trial_runs" ("user_id", "date_key", "player_name", "seed", "civilization", "edict", "format", "outcome", "score", "duration_seconds", "medal", "settlers", "buildings", "gold_bars", "splits_json", "checksum", "highscore_id", "created_at", "updated_at")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [player.id, dateKey, player.name.slice(0, 64), seed, challenge.civilization, challenge.edict, challenge.format, outcome, score, durationSeconds, medal, settlers, buildings, goldBars, splitsJson, checksum, highscoreId, now, now],
      ).execute()
      const created = await db.unsafe('SELECT "id" FROM "daily_trial_runs" WHERE "user_id" = ? AND "date_key" = ? LIMIT 1', [player.id, dateKey]).execute() as unknown as { id: number }[]
      runId = Number(created[0]?.id ?? 0)
    }
    else {
      runId = Number(prev.id)
      // Never downgrade 'won' to 'attempted', and on a score tie only update if strictly faster
      const upgradesOutcome = outcome === 'won' && prev.outcome !== 'won'
      const sameOutcomeBetter = outcome === prev.outcome && (
        score > prev.score || (score === prev.score && durationSeconds > 0 && (prev.duration_seconds === 0 || durationSeconds < prev.duration_seconds))
      )
      if (upgradesOutcome || sameOutcomeBetter) {
        await db.unsafe(
          `UPDATE "daily_trial_runs"
           SET "outcome" = ?, "score" = ?, "duration_seconds" = ?, "medal" = ?, "settlers" = ?, "buildings" = ?, "gold_bars" = ?, "splits_json" = ?, "checksum" = ?, "highscore_id" = CASE WHEN ? > 0 THEN ? ELSE "highscore_id" END, "updated_at" = ?
           WHERE "id" = ?`,
          [outcome, Math.max(score, prev.score), durationSeconds, medal, settlers, buildings, goldBars, splitsJson, checksum, highscoreId, highscoreId, now, runId],
        ).execute()
      }
    }

    if (firstWinToday) {
      const completed = [...new Set([...parseJsonArray<string>(eng.completed_dates_json), dateKey])].sort()
      const shielded = parseJsonArray<string>(eng.shielded_dates_json).filter(d => d !== dateKey)
      const recomputed = computeDailyStreak(completed, dateKey, shielded)
      nextStreak = recomputed.currentStreak
      earnedShield = nextStreak > 0 && nextStreak % 5 === 0
      const nextShields = Math.min(2, eng.streak_shields + (earnedShield ? 1 : 0))
      await db.unsafe(
        `UPDATE "player_engagements"
         SET "completed_dates_json" = ?, "shielded_dates_json" = ?, "last_completed_date" = ?,
             "current_streak" = ?, "best_streak" = ?, "streak_shields" = ?, "total_daily_wins" = ?, "last_active_at" = ?, "win_back_stage" = 0, "win_back_next_at" = '', "updated_at" = ?
         WHERE "user_id" = ?`,
        [
          JSON.stringify(completed),
          JSON.stringify(shielded),
          dateKey,
          nextStreak,
          Math.max(eng.best_streak, recomputed.bestStreak),
          nextShields,
          completed.length,
          now,
          now,
          player.id,
        ],
      ).execute()
    }
  })

  await invalidateDailyBoardCache(dateKey)

  let renownAwarded = 0
  if (firstWinToday) {
    const baseRenown = medal === 'gold' ? 180 : medal === 'silver' ? 165 : 150
    const imperatorMult = imperatorMode ? 1.25 : 1
    const flame = streakFlameTier(nextStreak)
    renownAwarded = Math.round(baseRenown * imperatorMult * (1 + flame.bonusPct / 100))
    awardSeasonRenown(player.id, renownAwarded, 'daily-trial-win')
    incrementWeeklyDecreeStep(player.id, 'daily_wins', 1)
    incrementCommunityGoal('daily_wins', 1)
    if (goldBars > 0) incrementCommunityGoal('gold_bars', Math.min(500, goldBars))
    await syncContractProgress(
      player,
      { isDailyTrial: true, outcome: 'won', goldBars, population: settlers, civilization: challenge.civilization },
      dateKey,
      { trustedServer: true },
    )
    grantOrBankEmpireCrate(player.id, {
      source: `daily:${dateKey}`,
      label: `Daily Trial ${medal.toUpperCase()} Crate`,
      planks: 120,
      stone: 90,
      gold: medal === 'gold' ? 15 : 8,
      relicShards: flame.milestoneHit && nextStreak >= 7 ? 2 : 0,
      hasteMinutes: flame.milestoneHit ? 30 : 15,
    })
    // Unlock valid Daily Frontier & Prestige Royal Deeds automatically on verified server wins
    const dailyDeeds: Record<string, string> = { 'first-victory': now }
    if (nextStreak >= 3) dailyDeeds['daily-streak-3'] = now
    if (nextStreak >= 7) dailyDeeds['daily-streak-7'] = now
    if (nextStreak >= 30) dailyDeeds['daily-streak-30'] = now
    if (nextStreak >= 100) dailyDeeds['prestige-centurion-100'] = now
    if (imperatorMode && medal === 'gold') dailyDeeds['prestige-imperator-gold'] = now
    await syncPlayerDeeds(player, dailyDeeds, 'daily', { trustedServer: true })
    dispatch('daily:completed', {
      userId: player.id,
      dateKey,
      score,
      streak: nextStreak,
      medal,
      earnedShield,
    })
    void recordRetentionMilestone(player.id, 'first_daily', { dateKey, medal, imperatorMode })
  }

  // Friend Rival Overtake detection on today's global seed
  if (outcome === 'won' && score > previousUserScore) {
    const friendIds = getAcceptedFriendIds(player.id)
    if (friendIds.length) {
      const overtaken = db.unsafe(
        `SELECT "user_id", "score", "player_name" FROM "daily_trial_runs"
         WHERE "date_key" = ? AND "outcome" = 'won' AND "user_id" IN (${friendIds.map(() => '?').join(',')})
           AND "score" < ? AND "score" >= ?`,
        [dateKey, ...friendIds, score, previousUserScore],
      ).execute() as unknown as { user_id: number, score: number, player_name: string }[]
      for (const rival of overtaken) {
        dispatch('highscore:overtaken', {
          overtakenUserId: Number(rival.user_id),
          challengerUserId: player.id,
          challengerName: player.name,
          dateKey,
          mapName: challenge.mapName,
          score,
          previousScore: Number(rival.score),
          delta: score - Number(rival.score),
          scoreId: highscoreId || runId,
        })
      }
    }
  }

  const updatedEng = await ensurePlayerEngagement(player.id, dateKey, false)
  return {
    runId,
    dateKey,
    medal,
    score,
    firstWinToday,
    renownAwarded,
    earnedShield,
    streak: toStreakState(updatedEng, dateKey),
  }
}

export async function syncContractProgress(
  player: { id: number, name: string },
  telemetry: ContractTelemetryInput,
  dateKey: string = utcDateKey(),
  opts: { trustedServer?: boolean } = {},
) {
  ensureEngagementTables()
  if (!(await isEngagementFeatureActive('engagement.daily_contracts', player.id))) {
    return { contracts: [], newlyCompleted: [] }
  }
  // Strip server-authoritative fields (including isMultiplayer!) when called from untrusted client HTTP payloads
  const safeTelemetry: ContractTelemetryInput = opts.trustedServer
    ? telemetry
    : {
        goldBars: telemetry.goldBars,
        population: telemetry.population,
        planksStock: telemetry.planksStock,
        stoneStock: telemetry.stoneStock,
        hasBreadChain: telemetry.hasBreadChain,
        soldiers: telemetry.soldiers,
        maxSoldierRank: telemetry.maxSoldierRank,
        manna: telemetry.manna,
        hasTemple: telemetry.hasTemple,
        outcome: telemetry.outcome,
        isCampaign: telemetry.isCampaign,
        civilization: telemetry.civilization,
      }
  const current = getUserContractsState(player.id, dateKey)
  const now = new Date().toISOString()
  const newlyCompleted: Array<{ slotKey: string, title: string, rewardRenown: number }> = []

  for (const item of current) {
    if (item.claimed) continue
    const evaluated = evaluateContractProgress(item.contract, safeTelemetry)
    const nextProgress = Math.max(item.progress, evaluated.progress)
    const completedNow = nextProgress >= item.target
    if (nextProgress > item.progress || (completedNow && !item.completed)) {
      db.unsafe(
        `INSERT INTO "daily_contract_progresses" ("user_id", "period_type", "period_key", "slot_key", "contract_id", "reroll_version", "progress", "target", "completed_at", "claimed_at", "reward_renown", "created_at", "updated_at")
         VALUES (?, 'daily', ?, ?, ?, 0, ?, ?, ?, '', ?, ?, ?)
         ON CONFLICT("user_id", "period_key", "slot_key") DO UPDATE SET
           "contract_id" = excluded."contract_id",
           "progress" = MAX("progress", excluded."progress"),
           "target" = excluded."target",
           "completed_at" = CASE WHEN "completed_at" = '' AND excluded."completed_at" != '' THEN excluded."completed_at" ELSE "completed_at" END,
           "updated_at" = excluded."updated_at"`,
        [
          player.id,
          dateKey,
          item.slotKey,
          item.contract.id,
          nextProgress,
          item.target,
          completedNow ? now : '',
          item.contract.rewardRenown,
          now,
          now,
        ],
      ).execute()
      if (completedNow && !item.completed) {
        newlyCompleted.push({ slotKey: item.slotKey, title: item.contract.title, rewardRenown: item.contract.rewardRenown })
      }
    }
  }

  return {
    contracts: getUserContractsState(player.id, dateKey),
    newlyCompleted,
  }
}

export async function claimContractReward(player: { id: number, name: string }, slotKey: string, periodKey?: string) {
  ensureEngagementTables()
  const now = new Date().toISOString()

  if (slotKey === 'weekly:claim') {
    const wk = periodKey || utcIsoWeekKey()
    const weekly = getWeeklyDecreeState(player.id, wk)
    if (!weekly.allCompleted) throw new RoomError('Complete all Weekly Grand Decree milestones first.', 422)
    if (weekly.claimed) throw new RoomError('Weekly Grand Decree already claimed.', 409)
    await transaction(async () => {
      const ins = await db.unsafe(
        `INSERT OR IGNORE INTO "daily_contract_progresses" ("user_id", "period_type", "period_key", "slot_key", "contract_id", "reroll_version", "progress", "target", "completed_at", "claimed_at", "reward_renown", "created_at", "updated_at")
         VALUES (?, 'weekly', ?, 'weekly:claim', ?, 0, 1, 1, ?, ?, ?, ?, ?)`,
        [player.id, wk, weekly.id, now, now, weekly.rewardRenown, now, now],
      ).execute()
      if (mutationCount(ins) === 0) throw new RoomError('Weekly Grand Decree already claimed.', 409)
    })
    const season = awardSeasonRenown(player.id, weekly.rewardRenown, 'weekly-decree')
    grantOrBankEmpireCrate(player.id, {
      source: `weekly:${wk}`,
      label: 'Weekly Grand Decree Chest',
      planks: 200,
      stone: 160,
      gold: 25,
      relicShards: 2,
      hasteMinutes: 30,
    })
    // K11: Grant server-only 'weekly-decree' Royal Deed
    await syncPlayerDeeds(player, { 'weekly-decree': now }, 'weekly', { trustedServer: true })
    return { claimed: true, renownAwarded: weekly.rewardRenown, hasteAwarded: 30, season }
  }

  const dk = periodKey && /^\d{4}-\d{2}-\d{2}$/.test(periodKey) ? periodKey : utcDateKey()
  const current = getUserContractsState(player.id, dk).find(c => c.slotKey === slotKey)
  if (!current) throw new RoomError('Contract slot not found.', 404)
  if (!current.completed) throw new RoomError('Contract objective is not yet complete.', 422)
  if (current.claimed) throw new RoomError('Contract reward already claimed.', 409)

  let totalContractsClaimed = 0
  await transaction(async () => {
    const res = await db.unsafe(
      'UPDATE "daily_contract_progresses" SET "claimed_at" = ?, "updated_at" = ? WHERE "user_id" = ? AND "period_key" = ? AND "slot_key" = ? AND "claimed_at" = \'\'',
      [now, now, player.id, dk, slotKey],
    ).execute()
    if (mutationCount(res) === 0) {
      throw new RoomError('Contract reward already claimed.', 409)
    }
    await db.unsafe(
      'UPDATE "player_engagements" SET "total_contracts_claimed" = "total_contracts_claimed" + 1, "updated_at" = ? WHERE "user_id" = ?',
      [now, player.id],
    ).execute()
    const rows = await db.unsafe('SELECT "total_contracts_claimed" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [player.id]).execute() as unknown as { total_contracts_claimed: number }[]
    totalContractsClaimed = Number(rows[0]?.total_contracts_claimed ?? 0)
  })

  const season = awardSeasonRenown(player.id, current.rewardRenown, `contract:${current.contract.id}`)
  incrementWeeklyDecreeStep(player.id, 'contracts', 1)
  incrementCommunityGoal('contracts_claimed', 1)
  grantOrBankEmpireCrate(player.id, {
    source: `contract:${dk}:${slotKey}`,
    label: `${current.contract.title} Crate`,
    planks: 60,
    stone: 45,
    gold: 4,
    hasteMinutes: current.contract.rewardHasteMinutes,
  })
  if (totalContractsClaimed >= 10) {
    await syncPlayerDeeds(player, { 'contract-master-10': now }, 'daily', { trustedServer: true })
  }

  return {
    claimed: true,
    slotKey,
    renownAwarded: current.rewardRenown,
    hasteAwarded: current.contract.rewardHasteMinutes,
    season,
  }
}

export async function rerollDailyContract(player: { id: number, name: string }, slotIndex: number, dateKey: string = utcDateKey()) {
  if (![0, 1, 2].includes(slotIndex)) throw new RoomError('Choose contract slot 0, 1, or 2.', 422)
  await ensurePlayerEngagement(player.id, dateKey, true)
  const slotKey = `daily:${slotIndex}`
  const existing = getUserContractsState(player.id, dateKey).find(c => c.slotKey === slotKey)
  if (existing?.claimed) throw new RoomError('Cannot reroll an already claimed contract.', 422)

  const row = db.unsafe(
    'SELECT "reroll_version" FROM "daily_contract_progresses" WHERE "user_id" = ? AND "period_key" = ? AND "slot_key" = ? LIMIT 1',
    [player.id, dateKey, slotKey],
  ).execute() as unknown as { reroll_version: number }[]
  const nextVersion = Number(row[0]?.reroll_version ?? 0) + 1
  const nextSpec = dailyContractsFor(dateKey, { [slotIndex]: nextVersion })[slotIndex]!
  const now = new Date().toISOString()

  await transaction(async () => {
    const consumeReroll = await db.unsafe(
      'UPDATE "player_engagements" SET "daily_reroll_date" = ?, "daily_reroll_count" = 1, "updated_at" = ? WHERE "user_id" = ? AND ("daily_reroll_date" != ? OR "daily_reroll_count" < 1)',
      [dateKey, now, player.id, dateKey],
    ).execute()
    if (mutationCount(consumeReroll) === 0) {
      throw new RoomError('Daily contract reroll already used today. A fresh reroll arrives at 00:00 UTC.', 429)
    }

    await db.unsafe(
      `INSERT INTO "daily_contract_progresses" ("user_id", "period_type", "period_key", "slot_key", "contract_id", "reroll_version", "progress", "target", "completed_at", "claimed_at", "reward_renown", "created_at", "updated_at")
       VALUES (?, 'daily', ?, ?, ?, ?, 0, ?, '', '', ?, ?, ?)
       ON CONFLICT("user_id", "period_key", "slot_key") DO UPDATE SET
         "contract_id" = excluded."contract_id",
         "reroll_version" = excluded."reroll_version",
         "progress" = 0,
         "target" = excluded."target",
         "completed_at" = '',
         "reward_renown" = excluded."reward_renown",
         "updated_at" = excluded."updated_at"`,
      [player.id, dateKey, slotKey, nextSpec.id, nextVersion, nextSpec.target, nextSpec.rewardRenown, now, now],
    ).execute()
  })

  return {
    contracts: getUserContractsState(player.id, dateKey),
    rerollsRemaining: 0,
  }
}

export function getSyncedDeedsMap(userId: number): Record<string, string> {
  ensureEngagementTables()
  const rows = db.unsafe(
    'SELECT "deed_id", "unlocked_at" FROM "player_deeds" WHERE "user_id" = ?',
    [userId],
  ).execute() as unknown as { deed_id: string, unlocked_at: string }[]
  const out: Record<string, string> = {}
  for (const r of rows) out[r.deed_id] = r.unlocked_at
  return out
}

export async function syncPlayerDeeds(
  player: { id: number, name: string },
  incoming: Record<string, string>,
  sourceMode = 'skirmish',
  opts: { trustedServer?: boolean } = {},
) {
  ensureEngagementTables()
  const filteredIncoming: Record<string, string> = {}
  for (const [deedId, unlockedAt] of Object.entries(incoming || {})) {
    if (!opts.trustedServer && SERVER_ONLY_DEED_IDS.has(deedId)) continue
    filteredIncoming[deedId] = unlockedAt
  }
  const existing = getSyncedDeedsMap(player.id)
  const merged = mergeUnlockedDeeds(filteredIncoming, existing)
  const now = new Date().toISOString()
  let newlySynced = 0

  await transaction(async () => {
    for (const [deedId, unlockedAt] of Object.entries(merged)) {
      if (existing[deedId]) continue
      const spec = ROYAL_DEEDS.find(d => d.id === deedId)
      if (!spec) continue
      const ins = await db.unsafe(
        `INSERT OR IGNORE INTO "player_deeds" ("user_id", "deed_id", "unlocked_at", "points", "source_mode", "created_at", "updated_at")
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [player.id, deedId, unlockedAt || now, spec.points, sourceMode.slice(0, 32), now, now],
      ).execute()
      if (mutationCount(ins) > 0) newlySynced++
    }
  })

  if (newlySynced > 0) {
    await awardSeasonRenownAsync(player.id, newlySynced * 20, 'deeds-unlocked')
  }
  const totalUnlocked = Object.keys(merged).length
  if (totalUnlocked >= 10) void recordRetentionMilestone(player.id, 'deed_10', { totalUnlocked })
  if (totalUnlocked >= 20) void recordRetentionMilestone(player.id, 'deed_20', { totalUnlocked })
  if (totalUnlocked >= 30) void recordRetentionMilestone(player.id, 'deed_30', { totalUnlocked })

  return {
    unlocked: merged,
    newlySynced,
    summary: deedProgressSummary(merged),
  }
}

export async function claimSeasonTierReward(player: { id: number, name: string }, tier: number) {
  ensureEngagementTables()
  const cleanTier = Math.floor(Number(tier))
  if (!Number.isFinite(cleanTier) || cleanTier < 1 || cleanTier > 200) {
    throw new RoomError('Invalid Royal Chronicle tier.', 422)
  }
  const baseSpec = SEASON_TIERS.find(s => s.tier === cleanTier)
  const season = currentSeasonFor()
  const maxBaseRenown = SEASON_TIERS[SEASON_TIERS.length - 1]!.renownRequired
  const spec = baseSpec ?? {
    tier: cleanTier,
    renownRequired: maxBaseRenown + (cleanTier - SEASON_TIERS.length) * 500,
    kind: 'crate' as const,
    rewardId: `paragon-crate:${cleanTier}`,
    label: `Paragon Supply Crate (Tier ${cleanTier})`,
    detail: 'Repeatable endgame Paragon Chest with timber, stone, iron, gold, manna, and Relic Shards.',
  }
  await ensureSeasonRowAsync(player.id, season.seasonKey)
  if (spec.kind === 'shield') await ensurePlayerEngagement(player.id)
  const now = new Date().toISOString()

  let nextClaimed: number[] = []
  let nextUnlocked: string[] = []

  await transaction(async () => {
    const rows = await db.unsafe(
      'SELECT * FROM "season_progresses" WHERE "user_id" = ? AND "season_key" = ? LIMIT 1',
      [player.id, season.seasonKey],
    ).execute() as unknown as RawSeasonRow[]
    const row = rows[0]
    if (!row) throw new RoomError('Season progress not initialized.', 404)
    if (row.renown < spec.renownRequired) {
      throw new RoomError(`Reach ${spec.renownRequired} Season Renown to unlock Tier ${cleanTier}.`, 422)
    }
    const claimed = parseJsonArray<number>(row.claimed_tiers_json)
    if (claimed.includes(cleanTier)) throw new RoomError(`Tier ${cleanTier} has already been claimed.`, 409)

    const unlocked = parseJsonArray<string>(row.unlocked_cosmetics_json)
    nextClaimed = [...claimed, cleanTier].sort((a, b) => a - b)
    nextUnlocked = (spec.kind === 'banner' || spec.kind === 'title' || spec.kind === 'frame')
      ? [...new Set([...unlocked, spec.rewardId])]
      : unlocked

    await db.unsafe(
      'UPDATE "season_progresses" SET "claimed_tiers_json" = ?, "unlocked_cosmetics_json" = ?, "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(nextClaimed), JSON.stringify(nextUnlocked), now, row.id],
    ).execute()

    if (spec.kind === 'shield') {
      await db.unsafe(
        'UPDATE "player_engagements" SET "streak_shields" = MIN(2, "streak_shields" + 1), "updated_at" = ? WHERE "user_id" = ?',
        [now, player.id],
      ).execute()
    }
  })

  if (cleanTier >= 20) {
    await syncPlayerDeeds(player, { 'season-apex': now }, 'season', { trustedServer: true })
  }

  if (spec.kind === 'crate') {
    const contents = seasonCrateContentsFor(cleanTier)
    grantOrBankEmpireCrate(player.id, {
      source: `season:${season.seasonKey}:tier:${cleanTier}`,
      label: spec.label,
      ...contents,
    })
  }

  return {
    claimed: true,
    tier: cleanTier,
    reward: spec,
    claimedTiers: nextClaimed,
    unlockedCosmetics: nextUnlocked,
  }
}

/** Settles yesterday's top-3 Daily Trial podium finishers with atomic dedupe so job retries never duplicate Renown. */
export async function settleYesterdayDailyTrial(yesterdayKey: string = previousUtcDateKey(utcDateKey())): Promise<number> {
  ensureEngagementTables()
  const podium = queryDailyBoardRaw(yesterdayKey, 3)
  if (!podium.length) return 0
  ensureEngagementBroadcastHub()
  const bonuses = [120, 80, 50]
  const now = new Date().toISOString()
  let settled = 0
  for (let i = 0; i < podium.length; i++) {
    const entry = podium[i]!
    const bonus = bonuses[i] ?? 50
    try {
      const claim = await db.unsafe(
        'INSERT OR IGNORE INTO "daily_podium_settlements" ("date_key", "user_id", "rank", "renown_awarded", "settled_at") VALUES (?, ?, ?, ?, ?)',
        [yesterdayKey, entry.userId, i + 1, bonus, now],
      ).execute()
      if (mutationCount(claim) === 0) continue

      await useDatabase().send({
        userId: entry.userId,
        type: 'daily.podium',
        data: {
          title: `Rank #${i + 1} on Daily Trial ${yesterdayKey}!`,
          body: `You placed #${i + 1} with ${entry.score.toLocaleString('en-US')} pts and earned +${bonus} bonus Season Renown.`,
          url: '/daily',
          dateKey: yesterdayKey,
          rank: i + 1,
          score: entry.score,
          renown: bonus,
        },
        idempotencyKey: `daily-podium:${yesterdayKey}:${entry.userId}`,
      })
      awardSeasonRenown(entry.userId, bonus, `daily-podium:${yesterdayKey}`)
      settled++
    }
    catch { /* skip duplicate or error */ }
  }
  return settled
}

export async function getUserNotificationPreferencesMatrix(userId: number) {
  const eng = await ensurePlayerEngagement(userId)
  const matrix: Record<string, { database: boolean, push: boolean, email: boolean }> = {}
  for (const cat of OUTBOUND_NOTIFICATION_CATEGORIES) {
    const map = await getNotificationPreferences(userId, cat)
    matrix[cat] = {
      database: map.get('database') ?? true,
      push: map.get('push') ?? false,
      email: map.get('email') ?? false,
    }
  }
  const devices = db.unsafe(
    'SELECT "id", "platform", "driver", "user_agent", "last_delivered_at", "created_at" FROM "push_devices" WHERE "user_id" = ? ORDER BY "id" DESC',
    [userId],
  ).execute() as unknown as Array<Record<string, unknown>>

  return {
    categories: matrix,
    timezone: eng.timezone,
    locale: eng.locale,
    quietHoursStart: eng.quiet_hours_start,
    quietHoursEnd: eng.quiet_hours_end,
    urgentRaidBypassQuiet: Boolean(eng.urgent_raid_bypass_quiet),
    pushDevices: devices,
  }
}

export async function updateUserNotificationPreferences(userId: number, fields: Record<string, unknown>) {
  await ensurePlayerEngagement(userId)
  const now = new Date().toISOString()

  if (fields.categories && typeof fields.categories === 'object') {
    const rows: Array<{ channel: PreferenceChannel, enabled: boolean, category: string }> = []
    for (const cat of OUTBOUND_NOTIFICATION_CATEGORIES) {
      const entry = (fields.categories as Record<string, Record<string, unknown>>)[cat]
      if (!entry || typeof entry !== 'object') continue
      for (const ch of ['database', 'push', 'email'] as const) {
        if (typeof entry[ch] === 'boolean') {
          rows.push({ channel: ch, enabled: entry[ch] as boolean, category: cat })
        }
      }
    }
    if (rows.length) {
      await bulkSetPreferences(userId, rows)
      if (rows.some(r => r.channel === 'push' && r.enabled)) {
        void recordRetentionMilestone(userId, 'push_opt_in', { source: 'preferences' })
      }
    }
  }

  const updates: string[] = []
  const params: unknown[] = []
  if (typeof fields.timezone === 'string' && fields.timezone.trim().length >= 2 && fields.timezone.trim().length <= 64) {
    try {
      Intl.DateTimeFormat('en-US', { timeZone: fields.timezone.trim() })
      updates.push('"timezone" = ?')
      params.push(fields.timezone.trim())
    }
    catch {
      throw new RoomError('Invalid IANA timezone identifier.', 422)
    }
  }
  const locale = await supportedLocale(fields.locale)
  if (locale) {
    updates.push('"locale" = ?')
    params.push(locale)
  }
  const hhmmRe = /^([01]\d|2[0-3]):[0-5]\d$/
  if (typeof fields.quietHoursStart === 'string' && hhmmRe.test(fields.quietHoursStart)) {
    updates.push('"quiet_hours_start" = ?')
    params.push(fields.quietHoursStart)
  }
  if (typeof fields.quietHoursEnd === 'string' && hhmmRe.test(fields.quietHoursEnd)) {
    updates.push('"quiet_hours_end" = ?')
    params.push(fields.quietHoursEnd)
  }
  if (typeof fields.urgentRaidBypassQuiet === 'boolean') {
    updates.push('"urgent_raid_bypass_quiet" = ?')
    params.push(fields.urgentRaidBypassQuiet ? 1 : 0)
  }
  if (updates.length) {
    updates.push('"updated_at" = ?')
    params.push(now, userId)
    db.unsafe(`UPDATE "player_engagements" SET ${updates.join(', ')} WHERE "user_id" = ?`, params).execute()
  }

  return getUserNotificationPreferencesMatrix(userId)
}

export async function registerPushDevice(userId: number, fields: Record<string, unknown>) {
  await ensurePlayerEngagement(userId)
  const platform = ['web', 'ios', 'android', 'macos'].includes(String(fields.platform))
    ? String(fields.platform)
    : 'web'
  const driver = ['web-push', 'apns', 'fcm', 'expo'].includes(String(fields.driver))
    ? String(fields.driver)
    : (platform === 'web' ? 'web-push' : platform === 'ios' ? 'apns' : 'fcm')

  const endpointOrToken = String(fields.endpoint ?? fields.token ?? '').trim()
  if (endpointOrToken.length < 16 || endpointOrToken.length > 2048) {
    throw new RoomError('Invalid push subscription endpoint or token.', 422)
  }
  const p256dh = String((fields.keys as { p256dh?: unknown } | undefined)?.p256dh ?? fields.p256dh ?? '').trim().slice(0, 512)
  const authSecret = String((fields.keys as { auth?: unknown } | undefined)?.auth ?? fields.authSecret ?? '').trim().slice(0, 256)
  if (driver === 'web-push') {
    if (!isAllowedWebPushEndpoint(endpointOrToken)) {
      throw new RoomError('Web Push subscription endpoint must be a verified HTTPS push service host.', 422)
    }
    if (p256dh.length < 40 || authSecret.length < 16) {
      throw new RoomError('Web Push subscription requires valid p256dh and auth keys.', 422)
    }
  }

  const tokenHash = createHash('sha256').update(endpointOrToken).digest('hex')
  const userAgent = String(fields.userAgent ?? '').slice(0, 250)
  const now = new Date().toISOString()

  const encEndpoint = encryptPushField(endpointOrToken)
  const encP256dh = encryptPushField(p256dh)
  const encAuth = encryptPushField(authSecret)

  await transaction(async () => {
    // Evict any prior user's row for the same browser/device token to prevent cross-account push leaks on shared devices
    await db.unsafe('DELETE FROM "push_devices" WHERE "token_hash" = ? AND "user_id" != ?', [tokenHash, userId]).execute()
    await db.unsafe(
      `INSERT INTO "push_devices" ("user_id", "platform", "driver", "token_hash", "endpoint_or_token", "p256dh", "auth_secret", "user_agent", "failed_count", "created_at", "updated_at")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT("user_id", "token_hash") DO UPDATE SET
         "endpoint_or_token" = excluded."endpoint_or_token",
         "p256dh" = excluded."p256dh",
         "auth_secret" = excluded."auth_secret",
         "failed_count" = 0,
         "updated_at" = excluded."updated_at"`,
      [userId, platform, driver, tokenHash, encEndpoint, encP256dh, encAuth, userAgent, now, now],
    ).execute()
    // Cap devices per user at 10 (prune oldest overflow)
    await db.unsafe(
      `DELETE FROM "push_devices" WHERE "user_id" = ? AND "id" NOT IN (
         SELECT "id" FROM "push_devices" WHERE "user_id" = ? ORDER BY "updated_at" DESC, "id" DESC LIMIT 10
       )`,
      [userId, userId],
    ).execute()
  })
  void recordRetentionMilestone(userId, 'push_opt_in', { platform, driver })

  // Opt-in helpful push categories immediately when user clicks "Enable Notifications"
  if (fields.enableRecommendedCategories !== false) {
    await bulkSetPreferences(userId, [
      { channel: 'push', enabled: true, category: 'rivals' },
      { channel: 'push', enabled: true, category: 'streak_rescue' },
      { channel: 'push', enabled: true, category: 'kingdom_timers' },
      { channel: 'push', enabled: true, category: 'kingdom_raids' },
      { channel: 'push', enabled: true, category: 'guild_rallies' },
    ])
  }

  return { ok: true, tokenHash, driver, platform }
}

export function removePushDevice(userId: number, endpointOrToken: string): { ok: boolean } {
  ensureEngagementTables()
  const clean = String(endpointOrToken || '').trim()
  if (!clean) {
    db.unsafe('DELETE FROM "push_devices" WHERE "user_id" = ?', [userId]).execute()
    return { ok: true }
  }
  const tokenHash = createHash('sha256').update(clean).digest('hex')
  db.unsafe('DELETE FROM "push_devices" WHERE "user_id" = ? AND ("token_hash" = ? OR "token_hash" = ?)', [userId, tokenHash, clean]).execute()
  return { ok: true }
}

/** Called from SubmitHighscoreAction to reward classic wins with daily-capped Empire Supply Crates & friend overtakes. */
export function onClassicHighscoreRecorded(player: { id: number, name: string }, entry: { id: number, mode: string, mapName: string, outcome: string, score: number, durationSeconds: number, campaignSlot?: string }): void {
  if (entry.outcome !== 'won' || entry.mode === 'sandbox') return
  try {
    ensureEngagementTables()
    const today = utcDateKey()
    const now = new Date().toISOString()
    db.unsafe(
      'INSERT OR IGNORE INTO "player_engagements" ("user_id", "streak_shields", "last_active_at", "created_at", "updated_at") VALUES (?, 1, ?, ?, ?)',
      [player.id, now, now, now],
    ).execute()
    // Atomic CAS daily classic crate cap (< 3/day) so concurrent submissions cannot exceed 3 crates
    const bump = db.unsafe(
      `UPDATE "player_engagements"
       SET "classic_crates_count" = CASE WHEN "classic_crates_date" = ? THEN "classic_crates_count" + 1 ELSE 1 END,
           "classic_crates_date" = ?,
           "updated_at" = ?
       WHERE "user_id" = ? AND (COALESCE("classic_crates_date", '') != ? OR COALESCE("classic_crates_count", 0) < 3)`,
      [today, today, now, player.id, today],
    ).execute()
    if (mutationCount(bump as never) > 0) {
      grantOrBankEmpireCrate(player.id, {
        source: `classic:${today}:${entry.id}`,
        label: `${entry.mode.toUpperCase()} Victory Supply Crate`,
        planks: 90,
        stone: 70,
        gold: 8,
        hasteMinutes: 15,
      })
    }
    if (entry.mode === 'campaign' && entry.campaignSlot && /heroic/i.test(entry.mapName)) {
      void syncPlayerDeeds(player, { 'prestige-heroic-campaign': now }, 'campaign', { trustedServer: true }).catch(() => {})
    }
    if (entry.campaignSlot && entry.score > 0) {
      const friendIds = getAcceptedFriendIds(player.id)
      if (friendIds.length) {
        const overtaken = db.unsafe(
          `SELECT "user_id", MAX("score") as best_score FROM "highscores"
           WHERE "campaign_slot" = ? AND "outcome" = 'won' AND "score" < ? AND "user_id" IN (${friendIds.map(() => '?').join(',')})
           GROUP BY "user_id"`,
          [entry.campaignSlot, entry.score, ...friendIds],
        ).execute() as unknown as { user_id: number, best_score: number }[]
        for (const rival of overtaken) {
          const prevScore = Number(rival.best_score || 0)
          dispatch('highscore:overtaken', {
            overtakenUserId: Number(rival.user_id),
            challengerUserId: player.id,
            challengerName: player.name,
            dateKey: today,
            mapName: entry.mapName,
            score: entry.score,
            previousScore: prevScore,
            delta: Math.max(1, entry.score - prevScore),
            scoreId: entry.id,
          })
        }
      }
    }
  }
  catch { /* never fail classic score submission */ }
}

export interface ProfileEngagementExtras {
  currentStreak: number
  bestStreak: number
  seasonTier: number
  unlockedCosmetics: string[]
  syncedDeeds: Record<string, string>
  empirePower: number
  empireAge: number
  empireHonor: number
}

/** Batched bulk loader for `Social/Store.ts` `listPublicPlayers()` — 4 SQL queries total instead of ~1,800 N+1 queries! */
export function readProfileEngagementExtrasBatch(userIds: readonly number[]): Map<number, ProfileEngagementExtras> {
  const out = new Map<number, ProfileEngagementExtras>()
  const ids = [...new Set(userIds.filter(n => Number.isInteger(n) && n > 0))]
  if (!ids.length) return out
  try {
    ensureEngagementTables()
    const today = utcDateKey()
    const ph = ids.map(() => '?').join(',')
    for (const id of ids) {
      out.set(id, { currentStreak: 0, bestStreak: 0, seasonTier: 0, unlockedCosmetics: [], syncedDeeds: {}, empirePower: 0, empireAge: 0, empireHonor: 0 })
    }
    const engRows = db.unsafe(
      `SELECT "user_id", "best_streak", "completed_dates_json", "shielded_dates_json" FROM "player_engagements" WHERE "user_id" IN (${ph})`,
      ids,
    ).execute() as unknown as { user_id: number, best_streak: number, completed_dates_json: string, shielded_dates_json: string }[]
    for (const e of engRows) {
      const target = out.get(Number(e.user_id))
      if (!target) continue
      const st = computeDailyStreak(parseJsonArray<string>(e.completed_dates_json), today, parseJsonArray<string>(e.shielded_dates_json))
      target.currentStreak = st.currentStreak
      target.bestStreak = Math.max(st.bestStreak, Number(e.best_streak ?? 0))
    }
    const seaRows = db.unsafe(
      `SELECT "user_id", "tier", "unlocked_cosmetics_json" FROM "season_progresses" WHERE "user_id" IN (${ph}) ORDER BY "id" ASC`,
      ids,
    ).execute() as unknown as { user_id: number, tier: number, unlocked_cosmetics_json: string }[]
    for (const s of seaRows) {
      const target = out.get(Number(s.user_id))
      if (!target) continue
      target.seasonTier = Number(s.tier ?? 0)
      target.unlockedCosmetics = [...new Set([...target.unlockedCosmetics, ...parseJsonArray<string>(s.unlocked_cosmetics_json)])]
    }
    try {
      const kRows = db.unsafe(
        `SELECT "user_id", SUM("power_score") AS power_sum, MAX("age") AS max_age, MAX("honor_points") AS max_honor
         FROM "kingdoms" WHERE "user_id" IN (${ph}) GROUP BY "user_id"`,
        ids,
      ).execute() as unknown as { user_id: number, power_sum: number, max_age: number, max_honor: number }[]
      for (const k of kRows) {
        const target = out.get(Number(k.user_id))
        if (!target) continue
        target.empirePower = Number(k.power_sum ?? 0)
        target.empireAge = Number(k.max_age ?? 0)
        target.empireHonor = Number(k.max_honor ?? 0)
      }
    }
    catch { /* kingdoms table may not exist yet */ }
  }
  catch { /* fallback to empty defaults */ }
  return out
}

export interface SeasonEraArchiveEntry {
  seasonId: string
  seasonName: string
  finalTier: number
  finalRenown: number
  peakStreak: number
  trophyLabel: string
  archivedAt: string
}

/** Lists a commander's permanently archived Hall of Eras season trophies. */
export function listSeasonEraArchives(userId: number): SeasonEraArchiveEntry[] {
  ensureEngagementTables()
  if (!userId || userId <= 0) return []
  const rows = db.unsafe(
    'SELECT "season_key", "era_name", "final_tier", "final_renown", COALESCE("peak_streak", 0) AS "peak_streak", COALESCE("trophy_label", \'\') AS "trophy_label", "archived_at" FROM "season_era_archives" WHERE "user_id" = ? ORDER BY "id" DESC LIMIT 20',
    [userId],
  ).execute() as unknown as Array<{
    season_key: string, era_name: string, final_tier: number, final_renown: number, peak_streak: number, trophy_label: string, archived_at: string
  }>
  return rows.map(r => ({
    seasonId: String(r.season_key),
    seasonName: String(r.era_name),
    finalTier: Number(r.final_tier ?? 0),
    finalRenown: Number(r.final_renown ?? 0),
    peakStreak: Number(r.peak_streak ?? 0),
    trophyLabel: String(r.trophy_label ?? '') || (Number(r.final_tier ?? 0) >= 20 ? 'Chronicle Imperator' : 'Era Veteran'),
    archivedAt: String(r.archived_at ?? ''),
  }))
}

/** Snapshots any ended 8-week Celestial Era season rows into permanent `season_era_archives` trophies (idempotent). */
export function archiveEndedSeasonEras(now: Date = new Date()): number {
  ensureEngagementTables()
  const activeSeason = currentSeasonFor(now)
  const endedRows = db.unsafe(
    `SELECT sp."user_id", sp."season_key", sp."tier", sp."renown", COALESCE(pe."best_streak", 0) AS peak_streak
     FROM "season_progresses" sp
     LEFT JOIN "player_engagements" pe ON pe."user_id" = sp."user_id"
     WHERE sp."season_key" != ? AND sp."renown" > 0`,
    [activeSeason.seasonKey],
  ).execute() as unknown as Array<{ user_id: number, season_key: string, tier: number, renown: number, peak_streak: number }>
  let archived = 0
  const nowIso = now.toISOString()
  for (const r of endedRows) {
    const tier = Number(r.tier ?? 0)
    const trophyLabel = tier >= 20
      ? 'Chronicle Imperator'
      : tier >= 12
        ? 'Era Laurel Commander'
        : tier >= 5
          ? 'Frontier Veteran'
          : 'Era Pioneer'
    const res = db.unsafe(
      `INSERT OR IGNORE INTO "season_era_archives"
       ("user_id", "season_key", "era_name", "final_tier", "final_renown", "peak_streak", "trophy_label", "archived_at")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [Number(r.user_id), String(r.season_key), `Era ${String(r.season_key)}`, tier, Number(r.renown ?? 0), Number(r.peak_streak ?? 0), trophyLabel, nowIso],
    ).execute()
    if (mutationCount(res) > 0) archived++
  }
  return archived
}

/** Lightweight read helper for enriching public commander profiles without circular imports. */
export function readProfileEngagementExtras(userId: number): ProfileEngagementExtras {
  try {
    ensureEngagementTables()
    const eRows = db.unsafe(
      'SELECT "current_streak", "best_streak", "completed_dates_json", "shielded_dates_json" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1',
      [userId],
    ).execute() as unknown as { current_streak: number, best_streak: number, completed_dates_json: string, shielded_dates_json: string }[]
    const e = eRows[0]
    const streak = e
      ? computeDailyStreak(parseJsonArray<string>(e.completed_dates_json), utcDateKey(), parseJsonArray<string>(e.shielded_dates_json))
      : { currentStreak: 0, bestStreak: 0 }

    const allSeasons = db.unsafe(
      'SELECT "tier", "unlocked_cosmetics_json" FROM "season_progresses" WHERE "user_id" = ? ORDER BY "id" ASC',
      [userId],
    ).execute() as unknown as { tier: number, unlocked_cosmetics_json: string }[]
    const latestSeason = allSeasons[allSeasons.length - 1]
    const cosmetics = [...new Set(allSeasons.flatMap(r => parseJsonArray<string>(r.unlocked_cosmetics_json)))]
    const emp = readEmpireStatsSafe(userId)

    return {
      currentStreak: streak.currentStreak,
      bestStreak: Math.max(streak.bestStreak, Number(e?.best_streak ?? 0)),
      seasonTier: Number(latestSeason?.tier ?? 0),
      unlockedCosmetics: cosmetics,
      syncedDeeds: getSyncedDeedsMap(userId),
      empirePower: emp.empirePower,
      empireAge: emp.empireAge,
      empireHonor: emp.empireHonor,
    }
  }
  catch {
    return { currentStreak: 0, bestStreak: 0, seasonTier: 0, unlockedCosmetics: [], syncedDeeds: {}, empirePower: 0, empireAge: 0, empireHonor: 0 }
  }
}

export function readGuildWeeklyRenown(guildTag: string): { weeklyRenown: number, citadelWonderStage: number } {
  try {
    ensureEngagementTables()
    const clean = guildTag.trim().toUpperCase()
    if (!clean) return { weeklyRenown: 0, citadelWonderStage: 0 }
    const weekKey = utcIsoWeekKey()
    const r = db.unsafe(
      'SELECT COALESCE(SUM("weekly_guild_renown"), 0) as total FROM "season_progresses" WHERE "guild_tag_snapshot" = ? AND "weekly_guild_week_key" = ?',
      [clean, weekKey],
    ).execute() as unknown as { total: number }[]
    let wonderStage = 0
    try {
      const c = db.unsafe('SELECT "wonder_stage" FROM "guild_citadels" WHERE "guild_tag" = ? LIMIT 1', [clean]).execute() as unknown as { wonder_stage: number }[]
      wonderStage = Number(c[0]?.wonder_stage ?? 0)
    }
    catch { /* guild_citadels may not exist yet */ }
    return { weeklyRenown: Number(r[0]?.total ?? 0), citadelWonderStage: wonderStage }
  }
  catch {
    return { weeklyRenown: 0, citadelWonderStage: 0 }
  }
}

/** Lists the signed-in commander's latest Royal Herald inbox rows with SQL-side LIMIT + unread count. */
export async function listUserInboxItems(userId: number, limit = 40): Promise<{
  items: Array<{ id: number, type: string, data: Record<string, unknown>, readAt: string | null, createdAt: string }>
  unread: number
}> {
  ensureEngagementTables()
  const cleanLimit = Math.max(1, Math.min(100, Math.floor(limit || 40)))
  const inbox = useDatabase()
  const [rows, unread] = await Promise.all([
    db.unsafe(
      'SELECT "id", "type", "data", "read_at", "created_at" FROM "notifications" WHERE "user_id" = ? ORDER BY "id" DESC LIMIT ?',
      [userId, cleanLimit],
    ).execute() as unknown as Promise<Array<{ id: number, type: string, data: string, read_at: string | null, created_at: string }>>,
    inbox.unreadCount(userId),
  ])
  const list = Array.isArray(rows) ? rows : []
  const items = list.map(r => {
    let parsed: Record<string, unknown> = {}
    try { parsed = JSON.parse(String(r.data || '{}')) } catch { /* ignore */ }
    return {
      id: Number(r.id),
      type: String(r.type || 'notice'),
      data: parsed,
      readAt: r.read_at || null,
      createdAt: String(r.created_at || ''),
    }
  })
  return { items, unread }
}
