import type {} from '../Events'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { cache } from '@stacksjs/cache'
import { cacheKey } from '@stacksjs/cache/key'
import { config } from '@stacksjs/config'
import { db, mutationCount } from '@stacksjs/database'
import { dispatch } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { transaction } from '@stacksjs/orm'
import { job } from '@stacksjs/queue'
import { FOUNDING_GOVERNOR_DEEDS, storyActForAge } from '../../resources/game/empire-story'
import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import {
  buildLiveSiegeConfig,
  evaluateScoutCounterplay,
  resolveSettlersRaid,
  TEMPLE_BLESSINGS,
  validateRaidEligibility,
  type RaidStance,
  type TempleBlessingId,
} from '@stacksjs/ts-game-engine/kingdom/kingdom-combat'
import {
  buildingAdjacencyMultiplier,
  buildingUpgradePlan,
  CIVILIZATION_TRAITS,
  computeGarrisonCap,
  computeKingdomPower,
  computeMarchSlotLimit,
  EMPTY_GARRISON,
  EMPTY_STOCK,
  EXPEDITION_ROUTES,
  GREAT_WONDERS,
  gridSizeForAge,
  IMPERIAL_TECH_TREE,
  KINGDOM_BUILDINGS,
  marchTravelSeconds,
  REGION_SIZE,
  requiredBuildingForUnit,
  researchUpgradePlan,
  simulateOfflineProduction,
  spiralRegionCoords,
  STARTER_GARRISON,
  STARTER_STOCK,
  storageCapForGood,
  veteranPromotionCost,
  worldDistance,
  type GarrisonComposition,
  type KingdomBuildingInstance,
  type KingdomBuildingType,
  type KingdomGood,
  type KingdomStock,
} from '@stacksjs/ts-game-engine/kingdom/kingdom-sim'
import { currentSeasonFor } from '../../resources/game/seasons'
import { utcIsoWeekKey } from '../../resources/game/daily-contracts'
import { utcDateKey } from '../../resources/game/daily-challenge'
import { ensureSqliteTunedSync } from '../Database/SqliteTuning'
import { ensureEngagementBroadcastHub } from '../Engagement/BroadcastHub'
import { isAllowedWebhookUrl } from '../Engagement/CommunityWebhooks'
import { isLiveOpsFlagActiveSync } from '../Engagement/Flags'
import { dispatchUserPush, encryptPushField, updateKingdomLiveActivity } from '../Engagement/PushDispatcher'
import { isInPlayerQuietHours } from '../Engagement/Sequences'
import { recordRetentionMilestone } from '../Engagement/Telemetry'
import {
  awardSeasonRenown,
  drainBankedEmpireCrates,
  ensurePlayerEngagement,
  incrementCommunityGoal,
  incrementWeeklyDecreeStep,
  registerEmpireEngagementHooks,
  syncContractProgress,
  syncPlayerDeeds,
  type EmpireCratePayload,
} from '../Engagement/Store'
import { engagementTemplates } from '../Engagement/Templates'
import { RoomError } from '../Multiplayer/Room'
import { assertCleanUgcText } from '../Security/Moderation'
import { verifySubmittedReplayJson } from '../Security/ReplayVerifier'
import { getGuildMemberRole, postGuildSystemBanner } from '../Social/Store'

const VALID_RACES = new Set<Race>(['roman', 'egyptian', 'asian', 'amazon'])
const REGION_BIOMES = ['heartland', 'riverlands', 'highlands', 'oasis', 'twin-fjords', 'volcanic-ring'] as const
const REGION_NAMES = [
  'The Imperial Sanctuary',
  'Latium Coast',
  'Sun-Delta Reaches',
  'Jade Mist Straits',
  'Emerald Highlands',
  'Ironridge Frontier',
  'Amber Archipelago',
  'Obsidian Sound',
  'Whispering Pines',
  'Golden Cataract',
  'Dragonspine Isles',
  'Valkyrie Basin',
]

let kingdomSchemaReady = false

export function resetKingdomSchemaCache(): void {
  kingdomSchemaReady = false
}

export function ensureKingdomTables(): void {
  if (kingdomSchemaReady) return
  ensureSqliteTunedSync()
  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "world_regions" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "spiral_index" INTEGER NOT NULL UNIQUE,
      "rx" INTEGER NOT NULL,
      "ry" INTEGER NOT NULL,
      "ring" INTEGER NOT NULL DEFAULT 0,
      "name" TEXT NOT NULL,
      "biome" TEXT NOT NULL DEFAULT 'heartland',
      "seed" INTEGER NOT NULL,
      "settlement_count" INTEGER NOT NULL DEFAULT 0,
      "max_settlements" INTEGER NOT NULL DEFAULT 24,
      "monument_owner_guild_tag" TEXT NOT NULL DEFAULT '',
      "monument_captured_at" TEXT NOT NULL DEFAULT '',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_world_regions_coords" ON "world_regions" ("rx", "ry")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "kingdoms" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "slot_index" INTEGER NOT NULL DEFAULT 0,
      "region_id" INTEGER NOT NULL DEFAULT 1,
      "world_x" INTEGER NOT NULL,
      "world_y" INTEGER NOT NULL,
      "name" TEXT NOT NULL,
      "civilization" TEXT NOT NULL DEFAULT 'roman',
      "age" INTEGER NOT NULL DEFAULT 1,
      "ascension_level" INTEGER NOT NULL DEFAULT 0,
      "grid_size" INTEGER NOT NULL DEFAULT 8,
      "builder_slots" INTEGER NOT NULL DEFAULT 2,
      "stock_json" TEXT NOT NULL DEFAULT '{}',
      "garrison_json" TEXT NOT NULL DEFAULT '{}',
      "wounded_json" TEXT NOT NULL DEFAULT '{}',
      "onboarding_json" TEXT NOT NULL DEFAULT '[]',
      "active_blessing" TEXT NOT NULL DEFAULT 'none',
      "blessing_expires_at" TEXT NOT NULL DEFAULT '',
      "peace_shield_until" TEXT NOT NULL DEFAULT '',
      "novice_shield_until" TEXT NOT NULL DEFAULT '',
      "peaceful_mode" INTEGER NOT NULL DEFAULT 0,
      "peaceful_toggle_at" TEXT NOT NULL DEFAULT '',
      "honor_points" INTEGER NOT NULL DEFAULT 100,
      "raids_won" INTEGER NOT NULL DEFAULT 0,
      "raids_defended" INTEGER NOT NULL DEFAULT 0,
      "power_score" INTEGER NOT NULL DEFAULT 120,
      "haste_minutes_bank" INTEGER NOT NULL DEFAULT 15,
      "pending_crates_json" TEXT NOT NULL DEFAULT '[]',
      "last_simulated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "last_storage_alert_at" TEXT NOT NULL DEFAULT '',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_kingdoms_user_slot" ON "kingdoms" ("user_id", "slot_index")').execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_kingdoms_world_xy" ON "kingdoms" ("world_x", "world_y")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "kingdom_buildings" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "kingdom_id" INTEGER NOT NULL,
      "building_type" TEXT NOT NULL,
      "level" INTEGER NOT NULL DEFAULT 1,
      "grid_x" INTEGER NOT NULL,
      "grid_y" INTEGER NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'active',
      "started_at" TEXT NOT NULL,
      "completes_at" TEXT NOT NULL,
      "damaged_until" TEXT NOT NULL DEFAULT '',
      "live_activity_token" TEXT NOT NULL DEFAULT '',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_kingdom_buildings_plot" ON "kingdom_buildings" ("kingdom_id", "grid_x", "grid_y")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "kingdom_researches" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "tech_id" TEXT NOT NULL,
      "level" INTEGER NOT NULL DEFAULT 0,
      "status" TEXT NOT NULL DEFAULT 'idle',
      "started_at" TEXT NOT NULL DEFAULT '',
      "completes_at" TEXT NOT NULL DEFAULT '',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_kingdom_researches_user_tech" ON "kingdom_researches" ("user_id", "tech_id")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "world_marches" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "source_kingdom_id" INTEGER NOT NULL,
      "target_kingdom_id" INTEGER NOT NULL DEFAULT 0,
      "target_landmark_id" INTEGER NOT NULL DEFAULT 0,
      "target_x" INTEGER NOT NULL,
      "target_y" INTEGER NOT NULL,
      "kind" TEXT NOT NULL,
      "route_id" TEXT NOT NULL DEFAULT '',
      "units_json" TEXT NOT NULL DEFAULT '{}',
      "cargo_json" TEXT NOT NULL DEFAULT '{}',
      "blessing_id" TEXT NOT NULL DEFAULT 'none',
      "rally_id" TEXT NOT NULL DEFAULT '',
      "departs_at" TEXT NOT NULL,
      "arrives_at" TEXT NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'marching',
      "revenge_for_report_id" INTEGER NOT NULL DEFAULT 0,
      "live_activity_token" TEXT NOT NULL DEFAULT '',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_world_marches_status_arrives" ON "world_marches" ("status", "arrives_at")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "raid_reports" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "march_id" INTEGER NOT NULL DEFAULT 0,
      "kind" TEXT NOT NULL,
      "attacker_user_id" INTEGER NOT NULL,
      "defender_user_id" INTEGER NOT NULL DEFAULT 0,
      "attacker_kingdom_id" INTEGER NOT NULL,
      "defender_kingdom_id" INTEGER NOT NULL DEFAULT 0,
      "target_landmark_id" INTEGER NOT NULL DEFAULT 0,
      "attacker_name" TEXT NOT NULL,
      "defender_name" TEXT NOT NULL,
      "winner" TEXT NOT NULL,
      "seed" INTEGER NOT NULL DEFAULT 1,
      "rounds_json" TEXT NOT NULL DEFAULT '[]',
      "loot_json" TEXT NOT NULL DEFAULT '{}',
      "attacker_losses_json" TEXT NOT NULL DEFAULT '{}',
      "defender_losses_json" TEXT NOT NULL DEFAULT '{}',
      "defender_wounded_json" TEXT NOT NULL DEFAULT '{}',
      "honor_delta" INTEGER NOT NULL DEFAULT 0,
      "shield_granted_until" TEXT NOT NULL DEFAULT '',
      "revenge_expires_at" TEXT NOT NULL DEFAULT '',
      "revenge_used" INTEGER NOT NULL DEFAULT 0,
      "read_by_attacker" INTEGER NOT NULL DEFAULT 0,
      "read_by_defender" INTEGER NOT NULL DEFAULT 0,
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "world_landmarks" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "region_id" INTEGER NOT NULL,
      "world_x" INTEGER NOT NULL,
      "world_y" INTEGER NOT NULL,
      "kind" TEXT NOT NULL,
      "tier" INTEGER NOT NULL DEFAULT 1,
      "name" TEXT NOT NULL,
      "seed" INTEGER NOT NULL,
      "owner_user_id" INTEGER NOT NULL DEFAULT 0,
      "owner_kingdom_id" INTEGER NOT NULL DEFAULT 0,
      "owner_guild_tag" TEXT NOT NULL DEFAULT '',
      "garrison_json" TEXT NOT NULL DEFAULT '{}',
      "yield_good" TEXT NOT NULL DEFAULT 'goldOre',
      "yield_per_hour" INTEGER NOT NULL DEFAULT 20,
      "shield_until" TEXT NOT NULL DEFAULT '',
      "respawns_at" TEXT NOT NULL DEFAULT '',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_world_landmarks_xy" ON "world_landmarks" ("world_x", "world_y")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "guild_citadels" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "guild_tag" TEXT NOT NULL UNIQUE,
      "region_id" INTEGER NOT NULL DEFAULT 1,
      "world_x" INTEGER NOT NULL DEFAULT 8,
      "world_y" INTEGER NOT NULL DEFAULT 8,
      "wonder_name" TEXT NOT NULL DEFAULT 'Colossus of the Alliance',
      "wonder_stage" INTEGER NOT NULL DEFAULT 1,
      "progress_json" TEXT NOT NULL DEFAULT '{}',
      "festival_ends_at" TEXT NOT NULL DEFAULT '',
      "weekly_campaign_points" INTEGER NOT NULL DEFAULT 0,
      "weekly_campaign_week_key" TEXT NOT NULL DEFAULT '',
      "contributors_json" TEXT NOT NULL DEFAULT '{}',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "guild_diplomacies" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "guild_a" TEXT NOT NULL,
      "guild_b" TEXT NOT NULL,
      "stance" TEXT NOT NULL DEFAULT 'neutral',
      "updated_by_user_id" INTEGER NOT NULL DEFAULT 0,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE UNIQUE INDEX IF NOT EXISTS "idx_guild_diplomacy_pair" ON "guild_diplomacies" ("guild_a", "guild_b")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_kingdoms_region" ON "kingdoms" ("region_id")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_kingdoms_power" ON "kingdoms" ("power_score" DESC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_kingdom_buildings_kingdom" ON "kingdom_buildings" ("kingdom_id")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_world_marches_target_status" ON "world_marches" ("target_kingdom_id", "status")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_world_marches_user_status" ON "world_marches" ("user_id", "status")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_raid_reports_attacker" ON "raid_reports" ("attacker_user_id", "id" DESC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_raid_reports_defender" ON "raid_reports" ("defender_user_id", "id" DESC)').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_world_landmarks_owner" ON "world_landmarks" ("owner_kingdom_id")').execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_world_landmarks_region_id" ON "world_landmarks" ("region_id")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "live_siege_sessions" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "token" TEXT NOT NULL UNIQUE,
      "user_id" INTEGER NOT NULL,
      "kingdom_id" INTEGER NOT NULL,
      "target_type" TEXT NOT NULL,
      "target_id" INTEGER NOT NULL,
      "seed" INTEGER NOT NULL,
      "started_at" TEXT NOT NULL,
      "expires_at" TEXT NOT NULL,
      "consumed_at" TEXT NOT NULL DEFAULT ''
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_live_siege_sessions_user" ON "live_siege_sessions" ("user_id", "consumed_at")').execute()

  for (const alter of [
    'ALTER TABLE "kingdoms" ADD COLUMN "veteran_rank" INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE "kingdoms" ADD COLUMN "last_storage_checked_at" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "kingdoms" ADD COLUMN "queued_action_json" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "kingdoms" ADD COLUMN "last_pve_siege_date" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "world_marches" ADD COLUMN "rally_contributions_json" TEXT NOT NULL DEFAULT \'[]\'',
    'ALTER TABLE "world_marches" ADD COLUMN "rally_closes_at" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "world_marches" ADD COLUMN "stance" TEXT NOT NULL DEFAULT \'balanced\'',
    'ALTER TABLE "guild_citadels" ADD COLUMN "motd" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "guild_citadels" ADD COLUMN "webhook_url" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "guild_citadels" ADD COLUMN "daily_donation_log_json" TEXT NOT NULL DEFAULT \'{}\'',
    'ALTER TABLE "guild_citadels" ADD COLUMN "last_monument_tick_at" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "guild_diplomacies" ADD COLUMN "pending_from_guild" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "guild_diplomacies" ADD COLUMN "accepted_at" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "raid_reports" ADD COLUMN "scout_intel_json" TEXT NOT NULL DEFAULT \'\'',
    'ALTER TABLE "raid_reports" ADD COLUMN "attacker_kampfkraft" INTEGER NOT NULL DEFAULT 100',
    'ALTER TABLE "raid_reports" ADD COLUMN "defender_kampfkraft" INTEGER NOT NULL DEFAULT 100',
  ]) {
    try { db.unsafe(alter).execute() } catch { /* column already exists */ }
  }

  kingdomSchemaReady = true
}

interface RawRegion {
  id: number
  spiral_index: number
  rx: number
  ry: number
  ring: number
  name: string
  biome: string
  seed: number
  settlement_count: number
  max_settlements: number
  monument_owner_guild_tag: string
}

interface RawKingdom {
  id: number
  user_id: number
  slot_index: number
  region_id: number
  world_x: number
  world_y: number
  name: string
  civilization: string
  age: number
  ascension_level: number
  grid_size: number
  builder_slots: number
  stock_json: string
  garrison_json: string
  wounded_json: string
  onboarding_json: string
  active_blessing: string
  blessing_expires_at: string
  peace_shield_until: string
  novice_shield_until: string
  peaceful_mode: number
  peaceful_toggle_at: string
  honor_points: number
  raids_won: number
  raids_defended: number
  power_score: number
  haste_minutes_bank: number
  pending_crates_json: string
  last_simulated_at: string
  last_storage_alert_at: string
  updated_at: string
}

interface RawBuilding {
  id: number
  user_id: number
  kingdom_id: number
  building_type: string
  level: number
  grid_x: number
  grid_y: number
  status: 'active' | 'constructing' | 'upgrading'
  started_at: string
  completes_at: string
  damaged_until: string
  live_activity_token: string
}

interface RawMarch {
  id: number
  user_id: number
  source_kingdom_id: number
  target_kingdom_id: number
  target_landmark_id: number
  target_x: number
  target_y: number
  kind: string
  route_id: string
  units_json: string
  cargo_json: string
  blessing_id: string
  rally_id: string
  departs_at: string
  arrives_at: string
  status: string
  revenge_for_report_id: number
  live_activity_token: string
}

interface RawLandmark {
  id: number
  region_id: number
  world_x: number
  world_y: number
  kind: string
  tier: number
  name: string
  seed: number
  owner_user_id: number
  owner_kingdom_id: number
  owner_guild_tag: string
  garrison_json: string
  yield_good: string
  yield_per_hour: number
  shield_until: string
  respawns_at: string
}

interface SupplyCrate {
  id: string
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
  createdAt: string
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try { return JSON.parse(raw) as T } catch { return fallback }
}

function parseStock(raw: string | null | undefined): KingdomStock {
  return { ...EMPTY_STOCK(), ...parseJson<Partial<KingdomStock>>(raw, {}) }
}

function parseGarrison(raw: string | null | undefined): GarrisonComposition {
  return { ...EMPTY_GARRISON(), ...parseJson<Partial<GarrisonComposition>>(raw, {}) }
}

function safeUserMeta(userId: number): { name: string, handle: string, guildTag: string } {
  try {
    const p = db.unsafe('SELECT "display_name", "handle", "guild_tag" FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [userId]).execute() as unknown as {
      display_name?: string
      handle?: string
      guild_tag?: string
    }[]
    if (p[0]) {
      return {
        name: String(p[0].display_name || `Commander ${userId}`),
        handle: String(p[0].handle || `commander-${userId}`),
        guildTag: String(p[0].guild_tag || '').trim().toUpperCase().slice(0, 5),
      }
    }
    const u = db.unsafe('SELECT "name" FROM "users" WHERE "id" = ? LIMIT 1', [userId]).execute() as unknown as { name?: string }[]
    return { name: String(u[0]?.name || `Commander ${userId}`), handle: `commander-${userId}`, guildTag: '' }
  }
  catch {
    return { name: `Commander ${userId}`, handle: `commander-${userId}`, guildTag: '' }
  }
}

/** W3: Single-query batch user metadata loader eliminating 60–110+ N+1 queries per World Atlas viewport load. */
function safeUserMetaBatch(userIds: readonly number[]): Map<number, { name: string, handle: string, guildTag: string }> {
  const out = new Map<number, { name: string, handle: string, guildTag: string }>()
  const unique = Array.from(new Set(userIds.filter(id => Number.isInteger(id) && id > 0)))
  if (!unique.length) return out
  try {
    const placeholders = unique.map(() => '?').join(',')
    const rows = db.unsafe(
      `SELECT "user_id", "display_name", "handle", "guild_tag" FROM "player_profiles" WHERE "user_id" IN (${placeholders})`,
      unique,
    ).execute() as unknown as Array<{ user_id: number, display_name?: string, handle?: string, guild_tag?: string }>
    for (const p of rows ?? []) {
      const uid = Number(p.user_id)
      out.set(uid, {
        name: String(p.display_name || `Commander ${uid}`),
        handle: String(p.handle || `commander-${uid}`),
        guildTag: String(p.guild_tag || '').trim().toUpperCase().slice(0, 5),
      })
    }
    const missing = unique.filter(id => !out.has(id))
    if (missing.length) {
      const uRows = db.unsafe(
        `SELECT "id", "name" FROM "users" WHERE "id" IN (${missing.map(() => '?').join(',')})`,
        missing,
      ).execute() as unknown as Array<{ id: number, name?: string }>
      for (const u of uRows ?? []) {
        const uid = Number(u.id)
        out.set(uid, { name: String(u.name || `Commander ${uid}`), handle: `commander-${uid}`, guildTag: '' })
      }
    }
  }
  catch { /* fallback below */ }
  for (const uid of unique) {
    if (!out.has(uid)) out.set(uid, { name: `Commander ${uid}`, handle: `commander-${uid}`, guildTag: '' })
  }
  return out
}

function createWorldRegion(spiralIndex: number): RawRegion {
  ensureKingdomTables()
  const existing = db.unsafe('SELECT * FROM "world_regions" WHERE "spiral_index" = ? LIMIT 1', [spiralIndex]).execute() as unknown as RawRegion[]
  if (existing[0]) return existing[0]

  const { rx, ry, ring } = spiralRegionCoords(spiralIndex)
  const biome = REGION_BIOMES[spiralIndex % REGION_BIOMES.length]!
  const baseName = REGION_NAMES[spiralIndex % REGION_NAMES.length]!
  const name = spiralIndex < REGION_NAMES.length ? baseName : `${baseName} · Ring ${ring}`
  const seed = 50_000 + spiralIndex * 997 + Math.abs(rx * 31 + ry * 17)
  const now = new Date().toISOString()

  db.unsafe(
    `INSERT OR IGNORE INTO "world_regions" ("spiral_index", "rx", "ry", "ring", "name", "biome", "seed", "settlement_count", "max_settlements", "created_at", "updated_at")
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, 24, ?, ?)`,
    [spiralIndex, rx, ry, ring, name, biome, seed, now, now],
  ).execute()
  const region = (db.unsafe('SELECT * FROM "world_regions" WHERE "spiral_index" = ? LIMIT 1', [spiralIndex]).execute() as unknown as RawRegion[])[0]!

  // Seed deterministic regional Landmarks (Oases, Ashen Camps, Watchtower, Regional Monument / Sanctuary)
  const baseX = rx * REGION_SIZE
  const baseY = ry * REGION_SIZE
  const tier = Math.min(12, 1 + ring)
  const landmarkTemplates: Array<{ ox: number, oy: number, kind: string, title: string, good: KingdomGood, yph: number, troops: number }> = [
    { ox: 3, oy: 3, kind: 'oasis', title: `Golden Oasis (${rx},${ry})`, good: 'goldOre', yph: 18 + ring * 6, troops: 8 + ring * 6 },
    { ox: 12, oy: 4, kind: 'oasis', title: `Obsidian Quarry (${rx},${ry})`, good: 'stone', yph: 32 + ring * 8, troops: 8 + ring * 5 },
    { ox: 4, oy: 12, kind: 'barbarian_camp', title: `Ashen Corsair Camp Lv.${tier}`, good: 'planks', yph: 0, troops: 6 + ring * 5 },
    { ox: 12, oy: 11, kind: 'barbarian_camp', title: `Ashen Ironclad Keep Lv.${tier + 1}`, good: 'iron', yph: 0, troops: 10 + ring * 7 },
    { ox: 8, oy: 2, kind: 'ancient_tower', title: `Ancient Watchtower (${rx},${ry})`, good: 'ironOre', yph: 22 + ring * 5, troops: 12 + ring * 6 },
    {
      ox: 8,
      oy: 8,
      kind: spiralIndex === 0 ? 'world_wonder' : 'regional_monument',
      title: spiralIndex === 0 ? 'The Sunken Sanctuary of the Crown' : `${name} Monument`,
      good: 'manna',
      yph: 30 + ring * 8,
      troops: spiralIndex === 0 ? 45 : 18 + ring * 8,
    },
  ]

  for (let i = 0; i < landmarkTemplates.length; i++) {
    const t = landmarkTemplates[i]!
    const garrison: GarrisonComposition = {
      swordsmen: Math.ceil(t.troops * 0.45),
      archers: Math.ceil(t.troops * 0.30),
      spearmen: Math.ceil(t.troops * 0.25),
      priests: ring >= 2 ? 1 : 0,
      siege: 0,
      donkeys: 0,
      ships: 0,
    }
    db.unsafe(
      `INSERT OR IGNORE INTO "world_landmarks" ("region_id", "world_x", "world_y", "kind", "tier", "name", "seed", "garrison_json", "yield_good", "yield_per_hour", "created_at", "updated_at")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [region.id, baseX + t.ox, baseY + t.oy, t.kind, tier, t.title, seed + i * 73, JSON.stringify(garrison), t.good, t.yph, now, now],
    ).execute()
  }

  return region
}

/** Allocates an open world coordinate `(wx, wy)` inside an infinite outward spiral of regions (supporting optional neighbor referral region). */
function allocateWorldCoordinates(preferredRegionId?: number): { region: RawRegion, worldX: number, worldY: number } {
  ensureKingdomTables()
  let regions = db.unsafe('SELECT * FROM "world_regions" ORDER BY "spiral_index" ASC').execute() as unknown as RawRegion[]
  if (!regions.length) {
    regions = [createWorldRegion(0)]
  }

  // O14: Honor preferredRegionId (neighbor referral) if it still has open slots
  let target = preferredRegionId
    ? regions.find(r => r.id === preferredRegionId && r.settlement_count < r.max_settlements)
    : undefined
  // Pick first region below 75% occupancy; if all active regions exceed 75%, spawn the next spiral region automatically!
  if (!target) target = regions.find(r => r.settlement_count < Math.floor(r.max_settlements * 0.75))
  if (!target) {
    const nextIdx = (regions[regions.length - 1]?.spiral_index ?? -1) + 1
    target = createWorldRegion(nextIdx)
  }

  const baseX = target.rx * REGION_SIZE
  const baseY = target.ry * REGION_SIZE
  const usedK = db.unsafe('SELECT "world_x", "world_y" FROM "kingdoms" WHERE "region_id" = ?', [target.id]).execute() as unknown as { world_x: number, world_y: number }[]
  const usedL = db.unsafe('SELECT "world_x", "world_y" FROM "world_landmarks" WHERE "region_id" = ?', [target.id]).execute() as unknown as { world_x: number, world_y: number }[]
  const taken = new Set<string>([
    ...usedK.map(p => `${p.world_x},${p.world_y}`),
    ...usedL.map(p => `${p.world_x},${p.world_y}`),
  ])

  for (let attempt = 0; attempt < REGION_SIZE * REGION_SIZE; attempt++) {
    const ox = 1 + ((attempt * 5 + target.settlement_count * 3) % (REGION_SIZE - 2))
    const oy = 1 + ((attempt * 7 + target.settlement_count * 5) % (REGION_SIZE - 2))
    const wx = baseX + ox
    const wy = baseY + oy
    if (!taken.has(`${wx},${wy}`)) {
      return { region: target, worldX: wx, worldY: wy }
    }
  }

  // Fallback: spawn fresh spiral region
  const fresh = createWorldRegion((regions[regions.length - 1]?.spiral_index ?? 0) + 1)
  return { region: fresh, worldX: fresh.rx * REGION_SIZE + 2, worldY: fresh.ry * REGION_SIZE + 2 }
}

async function flushRegionCache(regionId: number): Promise<void> {
  try {
    const r = db.unsafe('SELECT "rx", "ry" FROM "world_regions" WHERE "id" = ? LIMIT 1', [regionId]).execute() as unknown as { rx: number, ry: number }[]
    if (r[0]) await cache.tags([`world:region:${r[0].rx}:${r[0].ry}`]).flush()
  }
  catch { /* ignore */ }
}

async function getHomelandAscensionLevel(userId: number, fallback = 0): Promise<number> {
  try {
    const aRows = await db.unsafe(
      'SELECT MAX("ascension_level") AS asc_lv FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0',
      [userId],
    ).execute() as unknown as { asc_lv?: number }[]
    return Math.max(0, Number(aRows?.[0]?.asc_lv ?? fallback ?? 0))
  }
  catch {
    return Math.max(0, Number(fallback ?? 0))
  }
}

async function getTechLevels(userId: number, nowIso: string): Promise<Record<string, number>> {
  // Complete any overdue research first
  await db.unsafe(
    `UPDATE "kingdom_researches"
     SET "level" = "level" + 1, "status" = 'idle', "updated_at" = ?
     WHERE "user_id" = ? AND "status" = 'researching' AND "completes_at" != '' AND "completes_at" <= ?`,
    [nowIso, userId, nowIso],
  ).execute()
  const rows = await db.unsafe('SELECT "tech_id", "level" FROM "kingdom_researches" WHERE "user_id" = ?', [userId]).execute() as unknown as { tech_id: string, level: number }[]
  const map: Record<string, number> = {}
  for (const r of rows ?? []) map[r.tech_id] = Number(r.level) || 0
  return map
}

async function getKingdomBuildings(kingdomId: number): Promise<KingdomBuildingInstance[]> {
  const rows = await db.unsafe('SELECT * FROM "kingdom_buildings" WHERE "kingdom_id" = ? ORDER BY "id" ASC', [kingdomId]).execute() as unknown as RawBuilding[]
  return (rows ?? []).map(r => ({
    id: Number(r.id),
    buildingType: r.building_type as KingdomBuildingType,
    level: Number(r.level) || 1,
    gridX: Number(r.grid_x),
    gridY: Number(r.grid_y),
    status: r.status,
    startedAt: r.started_at,
    completesAt: r.completes_at,
    damagedUntil: r.damaged_until || null,
  }))
}

async function isGuildFestivalActive(guildTag: string, nowMs: number): Promise<boolean> {
  if (!guildTag) return false
  try {
    const rows = await db.unsafe('SELECT "festival_ends_at" FROM "guild_citadels" WHERE "guild_tag" = ? LIMIT 1', [guildTag]).execute() as unknown as { festival_ends_at: string }[]
    return Boolean(rows?.[0]?.festival_ends_at && Date.parse(rows[0].festival_ends_at) > nowMs)
  }
  catch {
    return false
  }
}

/** Reconciles completed builds, offline production chains, and Age progression for one kingdom. */
export async function reconcileKingdomNow(kingdomId: number, now: Date = new Date()) {
  ensureKingdomTables()
  const nowIso = now.toISOString()
  const rows = await db.unsafe('SELECT * FROM "kingdoms" WHERE "id" = ? LIMIT 1', [kingdomId]).execute() as unknown as RawKingdom[]
  const k = rows?.[0]
  if (!k) throw new RoomError('Kingdom not found.', 404)

  // 1. Promote finished buildings
  const finished = await db.unsafe(
    'SELECT * FROM "kingdom_buildings" WHERE "kingdom_id" = ? AND "status" != \'active\' AND "completes_at" <= ?',
    [kingdomId, nowIso],
  ).execute() as unknown as RawBuilding[]

  for (const b of finished ?? []) {
    const nextLevel = b.status === 'upgrading' ? Number(b.level) + 1 : Number(b.level)
    await db.unsafe(
      'UPDATE "kingdom_buildings" SET "status" = \'active\', "level" = ?, "updated_at" = ? WHERE "id" = ?',
      [nextLevel, nowIso, b.id],
    ).execute()
  }

  const buildings = await getKingdomBuildings(kingdomId)
  const techLevels = await getTechLevels(k.user_id, nowIso)
  const meta = safeUserMeta(k.user_id)
  const festivalActive = await isGuildFestivalActive(meta.guildTag, now.getTime())
  let monumentBonus = false
  let allianceMonumentsHeld = 0
  let regionBiome = ''
  let regionRing = 0
  const regRows = await db.unsafe(
    'SELECT "monument_owner_guild_tag", "biome", "ring" FROM "world_regions" WHERE "id" = ? LIMIT 1',
    [k.region_id],
  ).execute() as unknown as { monument_owner_guild_tag?: string, biome?: string, ring?: number }[]
  if (regRows?.[0]) {
    regionBiome = String(regRows[0].biome || '')
    regionRing = Number(regRows[0].ring || 0)
    if (meta.guildTag) {
      monumentBonus = String(regRows[0].monument_owner_guild_tag || '').toUpperCase() === meta.guildTag
      const monCnt = await db.unsafe(
        'SELECT COUNT(*) AS cnt FROM "world_regions" WHERE UPPER("monument_owner_guild_tag") = ?',
        [meta.guildTag],
      ).execute() as unknown as { cnt: number }[]
      allianceMonumentsHeld = Number(monCnt?.[0]?.cnt ?? 0)
    }
  }

  // Conquered oasis yields owned by this kingdom
  const oases = await db.unsafe(
    'SELECT "yield_good", "yield_per_hour" FROM "world_landmarks" WHERE "owner_kingdom_id" = ? AND "yield_per_hour" > 0',
    [kingdomId],
  ).execute() as unknown as { yield_good: KingdomGood, yield_per_hour: number }[]

  const lastMs = Date.parse(k.last_simulated_at)
  const elapsedSeconds = Number.isFinite(lastMs) ? Math.max(0, Math.floor((now.getTime() - lastMs) / 1000)) : 0
  let pantheonCharterCivs: Race[] = [k.civilization as Race]
  try {
    const civRows = await db.unsafe('SELECT DISTINCT "civilization" FROM "kingdoms" WHERE "user_id" = ?', [k.user_id]).execute() as unknown as { civilization?: string }[]
    const list = (civRows ?? []).map(r => r.civilization as Race).filter(c => VALID_RACES.has(c))
    if (list.length) pantheonCharterCivs = list
  }
  catch { /* ignore */ }
  const homeAscension = await getHomelandAscensionLevel(k.user_id, k.ascension_level)
  const sim = simulateOfflineProduction({
    stock: parseStock(k.stock_json),
    buildings,
    oasisYields: (oases ?? []).map(o => ({ good: o.yield_good, perHour: Number(o.yield_per_hour) })),
    techLevels,
    festivalActive,
    monumentBonus,
    allianceMonumentsHeld,
    regionBiome,
    regionRing,
    pantheonColonyFactions: pantheonCharterCivs.length,
    pantheonCharterCivs,
    ascensionLevel: homeAscension,
    civilization: k.civilization as Race,
    age: k.age,
    elapsedSeconds,
  })

  // Auto-advance Capital Age & Builder Slots based on real settlement milestones (Ascension II grants +1 Builder Slot!)
  const activeCount = buildings.filter(b => b.status === 'active').length
  const totalLevels = buildings.filter(b => b.status === 'active').reduce((sum, b) => sum + b.level, 0)
  const wonder = buildings.find(b => b.buildingType === 'great-wonder' && b.status === 'active')
  const residenceLv = buildings.filter(b => b.buildingType === 'residence' && b.status === 'active').reduce((s, b) => s + b.level, 0)
  let nextAge = k.age
  if (wonder && wonder.level >= 1) nextAge = Math.max(nextAge, 5 + Math.max(0, wonder.level - 1))
  else if (totalLevels >= 24) nextAge = Math.max(nextAge, 4)
  else if (totalLevels >= 14) nextAge = Math.max(nextAge, 3)
  else if (activeCount >= 5 || totalLevels >= 7) nextAge = Math.max(nextAge, 2)

  // Q6: Emit age_2..age_5 retention funnel milestones whenever Capital advances
  if (nextAge > k.age) {
    for (const ageStep of [2, 3, 4, 5] as const) {
      if (k.age < ageStep && nextAge >= ageStep) {
        void recordRetentionMilestone(k.user_id, `age_${ageStep}` as const, { kingdomId })
      }
    }
  }

  // K11 + T5: Award server-only 'wonder-architect' & 'prestige-masterwork-15' Royal Deeds
  if (wonder && wonder.level >= 1) {
    void syncPlayerDeeds({ id: k.user_id, name: meta.name }, { 'wonder-architect': nowIso }, 'empire', { trustedServer: true }).catch(() => {})
  }
  if (buildings.some(b => b.status === 'active' && b.level >= 15)) {
    void syncPlayerDeeds({ id: k.user_id, name: meta.name }, { 'prestige-masterwork-15': nowIso }, 'empire', { trustedServer: true }).catch(() => {})
  }

  const nextGrid = gridSizeForAge(nextAge)
  const baseSlots = residenceLv >= 5 ? 3 : 2
  const nextBuilderSlots = Math.max(k.builder_slots, baseSlots + (homeAscension >= 2 ? 1 : 0))
  const garrison = parseGarrison(k.garrison_json)
  const powerScore = computeKingdomPower(buildings, garrison, techLevels, nextAge)

  // Clear expired blessing
  const activeBlessing = (k.blessing_expires_at && Date.parse(k.blessing_expires_at) > now.getTime()) ? k.active_blessing : 'none'

  // Persist exact fractional stock with optimistic CAS (L17) so concurrent ticks never clobber stock mutations
  const exactStockJson = JSON.stringify(sim.exactStock)
  const casRes = await db.unsafe(
    `UPDATE "kingdoms"
     SET "stock_json" = ?, "age" = ?, "grid_size" = ?, "builder_slots" = ?, "power_score" = ?, "active_blessing" = ?, "last_simulated_at" = ?, "updated_at" = ?
     WHERE "id" = ? AND "last_simulated_at" = ? AND "updated_at" = ?`,
    [exactStockJson, nextAge, nextGrid, nextBuilderSlots, powerScore, activeBlessing, nowIso, nowIso, kingdomId, k.last_simulated_at, k.updated_at],
  ).execute()
  if (mutationCount(casRes) === 0) {
    // Re-read fresh row if another request updated it concurrently
    const freshRows = await db.unsafe('SELECT * FROM "kingdoms" WHERE "id" = ? LIMIT 1', [kingdomId]).execute() as unknown as RawKingdom[]
    const freshK = freshRows?.[0] ?? k
    return { kingdom: freshK, buildings, techLevels, sim }
  }

  // O5 + Q3: Auto-start free 1-slot Next Queue action when a Builder Slot or Academy opens up (and auto-clear invalid/maxed/demolished entries)
  let nextQueuedJson = String((k as unknown as { queued_action_json?: string }).queued_action_json || '')
  if (nextQueuedJson) {
    try {
      const q = JSON.parse(nextQueuedJson) as { kind?: string, buildingId?: number, techId?: string }
      const busyBuilds = buildings.filter(b => b.status !== 'active').length
      if (q.kind === 'upgrade' && q.buildingId) {
        const qbAny = buildings.find(b => b.id === q.buildingId)
        if (!qbAny) {
          // Demolished building: clear stale queue entry
          nextQueuedJson = ''
          await db.unsafe('UPDATE "kingdoms" SET "queued_action_json" = \'\', "updated_at" = ? WHERE "id" = ?', [nowIso, kingdomId]).execute()
        }
        else if (qbAny.status === 'active' && busyBuilds < nextBuilderSlots) {
          const plan = buildingUpgradePlan(qbAny.buildingType, qbAny.level + 1, k.civilization as Race)
          let canPay = true
          for (const [gk, gv] of Object.entries(plan.cost)) {
            if (Math.floor(sim.exactStock[gk as KingdomGood] ?? 0) < Math.round(Number(gv ?? 0))) { canPay = false; break }
          }
          if (canPay) {
            const nextSt = assertAndDeductCost(sim.exactStock, plan.cost)
            const compAt = new Date(now.getTime() + plan.durationSeconds * 1000).toISOString()
            nextQueuedJson = ''
            await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "queued_action_json" = \'\', "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextSt), nowIso, kingdomId]).execute()
            await db.unsafe('UPDATE "kingdom_buildings" SET "status" = \'upgrading\', "started_at" = ?, "completes_at" = ?, "updated_at" = ? WHERE "id" = ?', [nowIso, compAt, nowIso, qbAny.id]).execute()
            qbAny.status = 'upgrading'
            qbAny.startedAt = nowIso
            qbAny.completesAt = compAt
            Object.assign(sim.exactStock, nextSt)
            scheduleDelayedKingdomJob('KingdomTimerCompleteJob', { userId: k.user_id, kingdomId, kind: 'building', entityId: qbAny.id, expectedCompletesAt: compAt, expectedLevel: qbAny.level + 1 }, plan.durationSeconds)
          }
        }
      }
      else if (q.kind === 'research' && q.techId) {
        const spec = IMPERIAL_TECH_TREE.find(t => t.id === q.techId)
        const curLv = techLevels[q.techId] ?? 0
        if (!spec || (spec.maxLevel > 0 && curLv >= spec.maxLevel)) {
          // Unknown or already maxed tech: clear stale queue entry
          nextQueuedJson = ''
          await db.unsafe('UPDATE "kingdoms" SET "queued_action_json" = \'\', "updated_at" = ? WHERE "id" = ?', [nowIso, kingdomId]).execute()
        }
        else {
          const activeRes = await db.unsafe('SELECT "id" FROM "kingdom_researches" WHERE "user_id" = ? AND "status" = \'researching\' LIMIT 1', [k.user_id]).execute() as unknown as { id: number }[]
          if (!activeRes?.[0] && nextAge >= spec.minAge) {
            const plan = researchUpgradePlan(q.techId, curLv + 1, k.civilization as Race, wonder?.level ?? 0)
            let canPay = true
            for (const [gk, gv] of Object.entries(plan.cost)) {
              if (Math.floor(sim.exactStock[gk as KingdomGood] ?? 0) < Math.round(Number(gv ?? 0))) { canPay = false; break }
            }
            if (canPay) {
              const nextSt = assertAndDeductCost(sim.exactStock, plan.cost)
              const compAt = new Date(now.getTime() + plan.durationSeconds * 1000).toISOString()
              nextQueuedJson = ''
              await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "queued_action_json" = \'\', "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextSt), nowIso, kingdomId]).execute()
              await db.unsafe(
                `INSERT INTO "kingdom_researches" ("user_id", "tech_id", "level", "status", "started_at", "completes_at", "created_at", "updated_at")
                 VALUES (?, ?, ?, 'researching', ?, ?, ?, ?)
                 ON CONFLICT("user_id", "tech_id") DO UPDATE SET
                   "status" = 'researching', "started_at" = excluded."started_at", "completes_at" = excluded."completes_at", "updated_at" = excluded."updated_at"`,
                [k.user_id, q.techId, curLv, nowIso, compAt, nowIso, nowIso],
              ).execute()
              const rRows = await db.unsafe('SELECT "id" FROM "kingdom_researches" WHERE "user_id" = ? AND "tech_id" = ? LIMIT 1', [k.user_id, q.techId]).execute() as unknown as { id: number }[]
              if (rRows?.[0]?.id) {
                scheduleDelayedKingdomJob('KingdomTimerCompleteJob', { userId: k.user_id, kingdomId, kind: 'research', entityId: Number(rRows[0].id), expectedCompletesAt: compAt, expectedLevel: curLv + 1 }, plan.durationSeconds)
              }
              Object.assign(sim.exactStock, nextSt)
            }
          }
        }
      }
      else {
        nextQueuedJson = ''
        await db.unsafe('UPDATE "kingdoms" SET "queued_action_json" = \'\', "updated_at" = ? WHERE "id" = ?', [nowIso, kingdomId]).execute()
      }
    }
    catch {
      nextQueuedJson = ''
      try { await db.unsafe('UPDATE "kingdoms" SET "queued_action_json" = \'\', "updated_at" = ? WHERE "id" = ?', [nowIso, kingdomId]).execute() } catch { /* ignore */ }
    }
  }

  return {
    kingdom: {
      ...k,
      stock_json: JSON.stringify(sim.exactStock),
      age: nextAge,
      grid_size: nextGrid,
      builder_slots: nextBuilderSlots,
      power_score: powerScore,
      active_blessing: activeBlessing,
      queued_action_json: nextQueuedJson,
      last_simulated_at: nowIso,
      updated_at: nowIso,
    } as RawKingdom,
    buildings,
    techLevels,
    sim,
  }
}

/** Re-reads fresh DB `stock_json` & `onboarding_json` so awarding a Founding Deed NEVER overwrites in-flight stock mutations! */
async function awardOnboardingStep(kingdomRef: Pick<RawKingdom, 'id' | 'user_id'>, stepId: string): Promise<{ newlyCompleted: boolean, completedIds: string[] }> {
  const freshRows = await db.unsafe(
    'SELECT "onboarding_json", "stock_json" FROM "kingdoms" WHERE "id" = ? LIMIT 1',
    [kingdomRef.id],
  ).execute() as unknown as { onboarding_json: string, stock_json: string }[]
  const fresh = freshRows?.[0]
  if (!fresh) return { newlyCompleted: false, completedIds: [] }
  const existing = parseJson<string[]>(fresh.onboarding_json, [])
  if (existing.includes(stepId)) return { newlyCompleted: false, completedIds: existing }
  const step = FOUNDING_GOVERNOR_DEEDS.find(s => s.id === stepId)
  if (!step) return { newlyCompleted: false, completedIds: existing }

  const nextIds = [...existing, stepId]
  const stock = parseStock(fresh.stock_json)
  stock.planks += step.rewardPlanks
  stock.stone += step.rewardStone
  stock.gold += step.rewardGold
  await db.unsafe(
    'UPDATE "kingdoms" SET "onboarding_json" = ?, "stock_json" = ?, "updated_at" = ? WHERE "id" = ?',
    [JSON.stringify(nextIds), JSON.stringify(stock), new Date().toISOString(), kingdomRef.id],
  ).execute()
  awardSeasonRenown(kingdomRef.user_id, step.rewardRenown, `onboarding:${stepId}`)
  return { newlyCompleted: true, completedIds: nextIds }
}

/** Grants a Supply Crate + Haste Minutes to the player's Homeland Capital (returns true when delivered). */
export function grantEmpireSupplyCrate(userId: number, crate: EmpireCratePayload): boolean {
  try {
    ensureKingdomTables()
    const rows = db.unsafe('SELECT "id", "pending_crates_json" FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1', [userId]).execute() as unknown as { id: number, pending_crates_json: string }[]
    const k = rows[0]
    if (!k) return false
    const list = parseJson<SupplyCrate[]>(k.pending_crates_json, [])
    if (list.some(c => c.source === crate.source)) return true
    const next: SupplyCrate[] = [
      ...list.slice(-19),
      {
        id: `crate-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...crate,
        createdAt: new Date().toISOString(),
      },
    ]
    db.unsafe(
      'UPDATE "kingdoms" SET "pending_crates_json" = ?, "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(next), new Date().toISOString(), k.id],
    ).execute()
    return true
  }
  catch {
    return false
  }
}

export function readEmpireProfileStats(userId: number) {
  try {
    ensureKingdomTables()
    const rows = db.unsafe('SELECT "id", "age", "power_score", "honor_points" FROM "kingdoms" WHERE "user_id" = ? ORDER BY "slot_index" ASC', [userId]).execute() as unknown as {
      id: number
      age: number
      power_score: number
      honor_points: number
    }[]
    if (!rows.length) return { empirePower: 0, empireAge: 0, empireHonor: 0, incomingRaid: null }
    const ids = rows.map(r => Number(r.id))
    const inc = db.unsafe(
      `SELECT "user_id", "arrives_at" FROM "world_marches"
       WHERE "target_kingdom_id" IN (${ids.map(() => '?').join(',')}) AND "status" = 'marching' AND "kind" IN ('raid', 'revenge_raid', 'rally_attack')
       ORDER BY "arrives_at" ASC LIMIT 1`,
      ids,
    ).execute() as unknown as { user_id: number, arrives_at: string }[]
    const incomingRaid = inc[0]
      ? {
          attackerName: safeUserMeta(Number(inc[0].user_id)).name,
          minutesLeft: Math.max(1, Math.ceil((Date.parse(inc[0].arrives_at) - Date.now()) / 60_000)),
        }
      : null
    return {
      empirePower: rows.reduce((s, r) => s + Number(r.power_score || 0), 0),
      empireAge: Math.max(...rows.map(r => Number(r.age || 1))),
      empireHonor: Number(rows[0]?.honor_points ?? 100),
      incomingRaid,
    }
  }
  catch {
    return { empirePower: 0, empireAge: 0, empireHonor: 0, incomingRaid: null }
  }
}

// Register bridge hooks into Engagement/Store at module load
registerEmpireEngagementHooks({
  grantCrate: grantEmpireSupplyCrate,
  profileStats: readEmpireProfileStats,
})

export async function foundKingdomFor(
  player: { id: number, name: string },
  fields: { name?: unknown, civilization?: unknown, slotIndex?: unknown, referrerHandle?: unknown, preferredRegionId?: unknown },
) {
  ensureKingdomTables()
  const rawSlot = Number(fields.slotIndex ?? 0)
  const slotIndex = Number.isFinite(rawSlot) ? Math.max(0, Math.min(5, Math.round(rawSlot))) : 0
  const civRaw = String(fields.civilization ?? 'roman').trim().toLowerCase() as Race
  const civilization: Race = VALID_RACES.has(civRaw) ? civRaw : 'roman'
  const cleanName = assertCleanUgcText(
    String(fields.name ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 64)
      || (slotIndex === 0 ? `${player.name}'s Capital` : `${civilization.toUpperCase()} Colony #${slotIndex}`),
    'Colony name',
  )

  // O14: Resolve Neighbor Region Referral (?ref=<handle>) so invited friends land in the same World Region
  let preferredRegionId = sanitizeFiniteInt(fields.preferredRegionId ?? 0, 0, 100_000) || undefined
  let referrerUserId = 0
  if (!preferredRegionId && typeof fields.referrerHandle === 'string' && fields.referrerHandle.trim()) {
    try {
      const refHandle = fields.referrerHandle.trim().toLowerCase()
      const refRows = db.unsafe(
        `SELECT p."user_id", k."region_id" FROM "player_profiles" p
         JOIN "kingdoms" k ON k."user_id" = p."user_id" AND k."slot_index" = 0
         WHERE LOWER(p."handle") = ? LIMIT 1`,
        [refHandle],
      ).execute() as unknown as { user_id: number, region_id: number }[]
      if (refRows[0] && Number(refRows[0].user_id) !== player.id) {
        preferredRegionId = Number(refRows[0].region_id)
        referrerUserId = Number(refRows[0].user_id)
      }
    }
    catch { /* ignore invalid referrer */ }
  }

  const existingSlot = db.unsafe('SELECT "id" FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = ? LIMIT 1', [player.id, slotIndex]).execute() as unknown as { id: number }[]
  if (existingSlot[0]) throw new RoomError('You already control a settlement in that empire slot.', 409)

  let homeKingdomId = 0
  if (slotIndex > 0) {
    const home = db.unsafe('SELECT "id", "age" FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1', [player.id]).execute() as unknown as { id: number, age: number }[]
    if (!home[0]) throw new RoomError('Found your Homeland Capital first.', 422)
    homeKingdomId = Number(home[0].id)
    const wonder = db.unsafe('SELECT "level" FROM "kingdom_buildings" WHERE "kingdom_id" = ? AND "building_type" = \'great-wonder\' AND "status" = \'active\' LIMIT 1', [homeKingdomId]).execute() as unknown as { level: number }[]
    if (!wonder[0] || Number(wonder[0].level) < slotIndex) {
      throw new RoomError(`Complete Great Wonder Stage ${slotIndex} in your Capital to unlock Overseas Colony #${slotIndex}.`, 422)
    }
  }

  const now = new Date()
  const nowIso = now.toISOString()
  // Homeland Capital gets 48h Novice Shield; newly chartered Overseas Colonies get 24h Founding Charter Shield!
  const noviceUntil = new Date(now.getTime() + (slotIndex === 0 ? 48 : 24) * 3_600_000).toISOString()
  const bankedCrates = slotIndex === 0 ? drainBankedEmpireCrates(player.id) : []
  let createdId = 0
  let regionId = 1

  await transaction(async () => {
    if (slotIndex > 0 && homeKingdomId > 0) {
      const homeRec = await reconcileKingdomNow(homeKingdomId, now)
      const charterCost: Partial<KingdomStock> = { planks: 200 * slotIndex, stone: 150 * slotIndex, relicShards: slotIndex * 3 }
      const nextHomeStock = assertAndDeductCost(homeRec.sim.exactStock, charterCost)
      await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextHomeStock), nowIso, homeKingdomId]).execute()
    }
    // Retry coordinate allocation on rare concurrent unique-slot collision
    let inserted = false
    for (let attempt = 0; attempt < 5 && !inserted; attempt++) {
      const alloc = allocateWorldCoordinates(preferredRegionId)
      regionId = alloc.region.id
      try {
        await db.unsafe(
          `INSERT INTO "kingdoms" ("user_id", "slot_index", "region_id", "world_x", "world_y", "name", "civilization", "age", "ascension_level", "grid_size", "builder_slots", "stock_json", "garrison_json", "wounded_json", "onboarding_json", "pending_crates_json", "novice_shield_until", "honor_points", "power_score", "haste_minutes_bank", "last_simulated_at", "created_at", "updated_at")
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 8, 2, ?, ?, '{}', ?, ?, ?, 100, 220, 15, ?, ?, ?)`,
          [
            player.id,
            slotIndex,
            alloc.region.id,
            alloc.worldX,
            alloc.worldY,
            cleanName,
            civilization,
            JSON.stringify(STARTER_STOCK()),
            JSON.stringify(STARTER_GARRISON()),
            JSON.stringify(['deed-1-found']),
            JSON.stringify(bankedCrates),
            noviceUntil,
            nowIso,
            nowIso,
            nowIso,
          ],
        ).execute()
        await db.unsafe('UPDATE "world_regions" SET "settlement_count" = "settlement_count" + 1, "updated_at" = ? WHERE "id" = ?', [nowIso, alloc.region.id]).execute()
        inserted = true
      }
      catch (err) {
        if (attempt === 4) throw err
      }
    }
    const createdRows = await db.unsafe('SELECT "id" FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = ? LIMIT 1', [player.id, slotIndex]).execute() as unknown as { id: number }[]
    createdId = Number(createdRows[0]!.id)

    await db.unsafe(
      `INSERT INTO "kingdom_buildings" ("user_id", "kingdom_id", "building_type", "level", "grid_x", "grid_y", "status", "started_at", "completes_at", "created_at", "updated_at")
       VALUES (?, ?, 'storage-area', 1, 3, 3, 'active', ?, ?, ?, ?),
              (?, ?, 'barracks', 1, 4, 3, 'active', ?, ?, ?, ?)`,
      [player.id, createdId, nowIso, nowIso, nowIso, nowIso, player.id, createdId, nowIso, nowIso, nowIso, nowIso],
    ).execute()
  })

  await flushRegionCache(regionId)
  // O14 + V5: Companion Supply Crates when a referred neighbor settles (capped at 5/month per referrer)
  if (slotIndex === 0 && referrerUserId > 0) {
    let allowReferrerCrate = true
    try {
      const refK = db.unsafe('SELECT "pending_crates_json" FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1', [referrerUserId]).execute() as unknown as { pending_crates_json?: string }[]
      const existingCrates = parseJson<Array<{ source?: string }>>(String(refK?.[0]?.pending_crates_json || '[]'), [])
      const referralCount = existingCrates.filter(c => String(c.source || '').startsWith('referral:')).length
      if (referralCount >= 5) allowReferrerCrate = false
    }
    catch { /* ignore */ }
    if (allowReferrerCrate) {
      grantEmpireSupplyCrate(referrerUserId, {
        source: `referral:${player.id}`,
        label: `Neighbor Companion Crate (${player.name})`,
        planks: 120,
        stone: 100,
        gold: 12,
        hasteMinutes: 20,
      })
    }
    grantEmpireSupplyCrate(player.id, {
      source: `referred-welcome:${referrerUserId}`,
      label: 'Frontier Neighbor Welcome Crate',
      planks: 120,
      stone: 100,
      gold: 12,
      hasteMinutes: 20,
    })
  }
  awardSeasonRenown(player.id, slotIndex === 0 ? 50 : 180, 'kingdom-founded')
  const distinctCivs = db.unsafe('SELECT COUNT(DISTINCT "civilization") AS cnt FROM "kingdoms" WHERE "user_id" = ?', [player.id]).execute() as unknown as { cnt?: number }[]
  const deedsToGrant: Record<string, string> = {}
  if (slotIndex === 0) deedsToGrant['founding-governor'] = nowIso
  if (Number(distinctCivs[0]?.cnt ?? 0) >= 4) deedsToGrant['four-faction-emperor'] = nowIso
  if (Object.keys(deedsToGrant).length) {
    await syncPlayerDeeds(player, deedsToGrant, 'empire', { trustedServer: true })
  }
  return getKingdomStateFor(player)
}

/** Fast, caller-scoped march reconciliation for interactive HTTP requests (never blocks on global 40-kingdom sweeps!). */
async function reconcileUserWorldMarches(userId: number, now: Date = new Date()): Promise<void> {
  ensureKingdomTables()
  const nowIso = now.toISOString()
  const due = await db.unsafe(
    `SELECT DISTINCT m."id" FROM "world_marches" m
     LEFT JOIN "kingdoms" k ON k."id" = m."target_kingdom_id"
     WHERE m."status" IN ('marching', 'returning', 'rallying') AND m."arrives_at" <= ?
       AND (m."user_id" = ? OR k."user_id" = ?)
     ORDER BY m."arrives_at" ASC LIMIT 12`,
    [nowIso, userId, userId],
  ).execute() as unknown as { id: number }[]
  for (const row of due) {
    await resolveWorldMarch(Number(row.id), now)
  }
}

export async function getKingdomStateFor(player: { id: number, name: string }) {
  ensureKingdomTables()
  await reconcileUserWorldMarches(player.id, new Date())
  const now = new Date()
  const nowIso = now.toISOString()
  const rows = db.unsafe('SELECT * FROM "kingdoms" WHERE "user_id" = ? ORDER BY "slot_index" ASC', [player.id]).execute() as unknown as RawKingdom[]
  const season = currentSeasonFor(now)

  if (!rows.length) {
    return {
      empireFounded: false,
      activeEra: { id: season.eraId, name: season.name, subtitle: season.subtitle, plate: season.plate },
      onboarding: { completedStepIds: [], nextStep: FOUNDING_GOVERNOR_DEEDS[0]!, allDone: false },
      colonies: [],
      empireHasteMinutes: 0,
      pantheonAuras: [] as Race[],
      research: { active: null, levels: {} },
      marches: { outgoing: [], incoming: [], stationedAllies: [], guildRallies: [] },
      unreadReportsCount: 0,
      guildCitadel: null,
    }
  }

  const colonies = await Promise.all(rows.map(async r => {
    const rec = await reconcileKingdomNow(r.id, now)
    const k = rec.kingdom
    const buildings = rec.buildings.map(b => {
      const adj = buildingAdjacencyMultiplier(b, rec.buildings)
      return {
        ...b,
        spec: KINGDOM_BUILDINGS[b.buildingType],
        adjacencyMultiplier: adj.multiplier,
        matchedNeighborIds: adj.matchedNeighborIds,
        nextUpgrade: buildingUpgradePlan(b.buildingType, b.level + 1, k.civilization as Race),
      }
    })
    const harborLv = rec.buildings.find(b => b.buildingType === 'harbor' && b.status === 'active')?.level ?? 0
    const rawQ = String((k as unknown as { queued_action_json?: string }).queued_action_json || '')
    const queuedAction = rawQ ? parseJson<{ kind: string, buildingId?: number, techId?: string } | null>(rawQ, null) : null
    return {
      id: Number(k.id),
      slotIndex: Number(k.slot_index),
      regionId: Number(k.region_id),
      worldX: Number(k.world_x),
      worldY: Number(k.world_y),
      name: String(k.name),
      civilization: k.civilization as Race,
      age: Number(k.age),
      veteranRank: Number((k as unknown as { veteran_rank?: number }).veteran_rank ?? 1),
      storyAct: storyActForAge(Number(k.age)),
      wonder: GREAT_WONDERS[(k.civilization as Race) || 'roman'],
      ascensionLevel: Number(k.ascension_level),
      gridSize: Number(k.grid_size),
      builderSlots: Number(k.builder_slots),
      activeBuilds: buildings.filter(b => b.status !== 'active').length,
      stock: rec.sim.nextStock,
      ratesPerHour: rec.sim.ratesPerHour,
      storageCap: rec.sim.storageCap,
      vaultFloorPerGood: rec.sim.vaultFloorPerGood,
      storageFullGoods: rec.sim.storageFullGoods,
      starvedGoods: rec.sim.starvedGoods,
      garrisonCap: computeGarrisonCap(rec.buildings),
      marchSlotLimit: computeMarchSlotLimit(rec.techLevels, harborLv),
      queuedAction,
      garrison: parseGarrison(k.garrison_json),
      wounded: parseGarrison(k.wounded_json),
      activeBlessing: k.active_blessing as TempleBlessingId,
      blessingExpiresAt: k.blessing_expires_at || null,
      peaceShieldUntil: k.peace_shield_until || null,
      noviceShieldUntil: k.novice_shield_until || null,
      peacefulMode: Boolean(k.peaceful_mode),
      honorPoints: Number(k.honor_points),
      raidsWon: Number(k.raids_won),
      raidsDefended: Number(k.raids_defended),
      powerScore: Number(k.power_score),
      hasteMinutesBank: Number(k.haste_minutes_bank),
      pendingCrates: parseJson<SupplyCrate[]>(k.pending_crates_json, []),
      buildings,
    }
  }))

  const empireHasteMinutes = colonies.reduce((sum, c) => sum + c.hasteMinutesBank, 0)
  const pantheonAuras = [...new Set(colonies.map(c => c.civilization))]

  const home = rows[0]!
  const completedStepIds = parseJson<string[]>(home.onboarding_json, [])
  if (colonies[0]!.age >= 2 && !completedStepIds.includes('deed-12-age2')) {
    await awardOnboardingStep(home, 'deed-12-age2')
    completedStepIds.push('deed-12-age2')
  }
  const nextStep = FOUNDING_GOVERNOR_DEEDS.find(s => !completedStepIds.includes(s.id)) ?? null

  const levels = await getTechLevels(player.id, nowIso)
  const activeRes = db.unsafe(
    'SELECT * FROM "kingdom_researches" WHERE "user_id" = ? AND "status" = \'researching\' LIMIT 1',
    [player.id],
  ).execute() as unknown as { tech_id: string, level: number, started_at: string, completes_at: string }[]

  const kingdomIds = colonies.map(c => c.id)
  const outgoing = db.unsafe(
    'SELECT * FROM "world_marches" WHERE "user_id" = ? AND "status" IN (\'rallying\', \'marching\', \'returning\') ORDER BY "arrives_at" ASC LIMIT 20',
    [player.id],
  ).execute() as unknown as RawMarch[]
  const incoming = db.unsafe(
    `SELECT * FROM "world_marches" WHERE "target_kingdom_id" IN (${kingdomIds.map(() => '?').join(',')}) AND "status" IN ('marching', 'rallying') AND "kind" IN ('raid', 'revenge_raid', 'rally_attack') ORDER BY "arrives_at" ASC LIMIT 20`,
    kingdomIds,
  ).execute() as unknown as RawMarch[]
  const stationed = db.unsafe(
    `SELECT * FROM "world_marches" WHERE "target_kingdom_id" IN (${kingdomIds.map(() => '?').join(',')}) AND "status" = 'stationed' AND "kind" = 'reinforce'`,
    kingdomIds,
  ).execute() as unknown as RawMarch[]

  const unreadRep = db.unsafe(
    'SELECT COUNT(*) as cnt FROM "raid_reports" WHERE ("attacker_user_id" = ? AND "read_by_attacker" = 0) OR ("defender_user_id" = ? AND "read_by_defender" = 0)',
    [player.id, player.id],
  ).execute() as unknown as { cnt: number }[]

  const meta = safeUserMeta(player.id)
  const guildCitadel = meta.guildTag ? ensureGuildCitadel(meta.guildTag) : null
  // K9: Query active guild rallies formed by guildmates so players can actually see & click "Join Rally"!
  const guildRallies: RawMarch[] = meta.guildTag
    ? (db.unsafe(
        `SELECT m.* FROM "world_marches" m
         JOIN "player_profiles" p ON p."user_id" = m."user_id"
         WHERE m."kind" = 'rally_attack' AND m."status" = 'rallying' AND UPPER(TRIM(p."guild_tag")) = ?
         ORDER BY m."arrives_at" ASC LIMIT 12`,
        [meta.guildTag],
      ).execute() as unknown as RawMarch[])
    : []

  return {
    empireFounded: true,
    activeEra: { id: season.eraId, name: season.name, subtitle: season.subtitle, plate: season.plate },
    onboarding: { completedStepIds, nextStep, allDone: !nextStep },
    colonies,
    empireHasteMinutes,
    pantheonAuras,
    research: {
      active: activeRes[0] ? { techId: activeRes[0].tech_id, level: Number(activeRes[0].level), startedAt: activeRes[0].started_at, completesAt: activeRes[0].completes_at } : null,
      levels,
    },
    marches: {
      outgoing: outgoing.map(formatMarchView),
      incoming: incoming.map(formatMarchView),
      stationedAllies: stationed.map(formatMarchView),
      guildRallies: guildRallies.map(formatMarchView),
    },
    unreadReportsCount: Number(unreadRep[0]?.cnt ?? 0),
    guildCitadel,
  }
}

function formatMarchView(m: RawMarch) {
  const owner = safeUserMeta(Number(m.user_id))
  return {
    id: Number(m.id),
    userId: Number(m.user_id),
    commanderName: owner.name,
    guildTag: owner.guildTag,
    sourceKingdomId: Number(m.source_kingdom_id),
    targetKingdomId: Number(m.target_kingdom_id),
    targetLandmarkId: Number(m.target_landmark_id),
    targetX: Number(m.target_x),
    targetY: Number(m.target_y),
    kind: m.kind,
    routeId: m.route_id,
    units: parseGarrison(m.units_json),
    cargo: parseJson<Partial<KingdomStock>>(m.cargo_json, {}),
    rallyId: m.rally_id || null,
    departsAt: m.departs_at,
    arrivesAt: m.arrives_at,
    status: m.status,
  }
}

function requireOwnedKingdom(userId: number, kingdomId: number): RawKingdom {
  ensureKingdomTables()
  const rows = db.unsafe('SELECT * FROM "kingdoms" WHERE "id" = ? AND "user_id" = ? LIMIT 1', [kingdomId, userId]).execute() as unknown as RawKingdom[]
  if (!rows[0]) throw new RoomError('Kingdom not found or not owned by you.', 404)
  return rows[0]
}

function sanitizeFiniteInt(value: unknown, min = 0, max = 1_000_000): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return min
  return Math.max(min, Math.min(max, Math.floor(n)))
}

function assertAndDeductCost(stock: KingdomStock, cost: Partial<KingdomStock>): KingdomStock {
  const next = { ...stock }
  for (const [good, rawQty] of Object.entries(cost)) {
    if (!(good in next)) throw new RoomError(`Unknown resource "${good}".`, 422)
    const numeric = Number(rawQty ?? 0)
    if (!Number.isFinite(numeric) || numeric < 0) {
      throw new RoomError(`Invalid quantity for ${good}.`, 422)
    }
    const need = Math.round(numeric)
    if (need <= 0) continue
    const have = Math.floor(Number(next[good as KingdomGood] ?? 0))
    if (have < need) {
      throw new RoomError(`Need ${need} ${good} (have ${have}).`, 422)
    }
    next[good as KingdomGood] = Math.max(0, Number(next[good as KingdomGood] ?? 0) - need)
  }
  return next
}

function scheduleDelayedKingdomJob(
  jobName: 'KingdomTimerCompleteJob',
  payload: { userId: number, kingdomId: number, kind: 'building' | 'research', entityId: number, expectedCompletesAt?: string, expectedLevel?: number },
  delaySeconds: number,
): void
function scheduleDelayedKingdomJob(
  jobName: 'ResolveMarchJob',
  payload: { marchId: number, expectedArrivesAt?: string },
  delaySeconds: number,
): void
function scheduleDelayedKingdomJob(
  jobName: 'KingdomTimerCompleteJob' | 'ResolveMarchJob',
  payload: { userId: number, kingdomId: number, kind: 'building' | 'research', entityId: number, expectedCompletesAt?: string, expectedLevel?: number } | { marchId: number, expectedArrivesAt?: string },
  delaySeconds: number,
): void {
  const driver = String(config.queue?.default || 'sync')
  if (!config.queue?.enabled || driver === 'sync' || driver === 'memory') return
  const delay = Math.max(1, Math.round(delaySeconds))
  const dispatched = jobName === 'KingdomTimerCompleteJob'
    ? job('KingdomTimerCompleteJob', payload as { userId: number, kingdomId: number, kind: 'building' | 'research', entityId: number })
    : job('ResolveMarchJob', payload as { marchId: number, expectedArrivesAt?: string })
  void dispatched
    .onQueue('kingdom')
    .delay(delay)
    .dispatch()
    .catch(() => {})
}

export async function constructBuilding(
  player: { id: number, name: string },
  kingdomId: number,
  fields: { buildingType?: unknown, gridX?: unknown, gridY?: unknown, liveActivityToken?: unknown },
) {
  requireOwnedKingdom(player.id, kingdomId)
  const buildingType = String(fields.buildingType ?? '') as KingdomBuildingType
  const spec = KINGDOM_BUILDINGS[buildingType]
  if (!spec) throw new RoomError('Unknown building type.', 422)

  const gridX = Math.round(Number(fields.gridX ?? -1))
  const gridY = Math.round(Number(fields.gridY ?? -1))
  const now = new Date()
  const nowIso = now.toISOString()
  let createdId = 0
  let completesAt = nowIso
  let durationSeconds = 30

  await transaction(async () => {
    const rec = await reconcileKingdomNow(kingdomId, now)
    const k = rec.kingdom
    if (k.age < spec.minAge) throw new RoomError(`${spec.name} unlocks at Age ${spec.minAge}.`, 422)
    if (gridX < 0 || gridY < 0 || gridX >= k.grid_size || gridY >= k.grid_size) {
      throw new RoomError(`Choose coordinates inside your ${k.grid_size}×${k.grid_size} Capital grid.`, 422)
    }
    const occupied = rec.buildings.some(b => b.gridX === gridX && b.gridY === gridY)
    if (occupied) throw new RoomError('That Capital plot is already occupied.', 409)

    const activeBuilds = rec.buildings.filter(b => b.status !== 'active').length
    if (activeBuilds >= k.builder_slots) {
      throw new RoomError(`All ${k.builder_slots} Builder Slots are busy. Wait or apply earned Haste tokens!`, 422)
    }
    const sameTypeCount = rec.buildings.filter(b => b.buildingType === buildingType).length
    if (sameTypeCount >= spec.maxCount) {
      throw new RoomError(`Maximum of ${spec.maxCount} ${spec.name} reached in this settlement.`, 422)
    }

    const plan = buildingUpgradePlan(buildingType, 1, k.civilization as Race)
    durationSeconds = plan.durationSeconds
    const nextStock = assertAndDeductCost(rec.sim.exactStock, plan.cost)
    completesAt = new Date(now.getTime() + durationSeconds * 1000).toISOString()
    const rawLiveToken = typeof fields.liveActivityToken === 'string' ? fields.liveActivityToken.trim().slice(0, 512) : ''
    const liveToken = rawLiveToken && /^[A-Za-z0-9._-]{16,512}$/.test(rawLiveToken) ? encryptPushField(rawLiveToken) : ''

    db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextStock), nowIso, kingdomId]).execute()
    db.unsafe(
      `INSERT INTO "kingdom_buildings" ("user_id", "kingdom_id", "building_type", "level", "grid_x", "grid_y", "status", "started_at", "completes_at", "live_activity_token", "created_at", "updated_at")
       VALUES (?, ?, ?, 1, ?, ?, 'constructing', ?, ?, ?, ?, ?)`,
      [player.id, kingdomId, buildingType, gridX, gridY, nowIso, completesAt, liveToken, nowIso, nowIso],
    ).execute()
    const created = db.unsafe('SELECT "id" FROM "kingdom_buildings" WHERE "kingdom_id" = ? AND "grid_x" = ? AND "grid_y" = ? LIMIT 1', [kingdomId, gridX, gridY]).execute() as unknown as { id: number }[]
    createdId = Number(created[0]?.id ?? 0)

    if (buildingType === 'woodcutter') await awardOnboardingStep(k, 'deed-2-woodcutter')
    if (buildingType === 'sawmill') await awardOnboardingStep(k, 'deed-3-sawmill')
    if (buildingType === 'stonecutter' || buildingType === 'storage-area') await awardOnboardingStep(k, 'deed-4-vault')
    if (buildingType === 'watchtower') await awardOnboardingStep(k, 'deed-10-watchtower')
  })

  scheduleDelayedKingdomJob('KingdomTimerCompleteJob', {
    userId: player.id,
    kingdomId,
    kind: 'building',
    entityId: createdId,
    expectedCompletesAt: completesAt,
  }, durationSeconds)

  return getKingdomStateFor(player)
}

export async function upgradeBuilding(player: { id: number, name: string }, kingdomId: number, buildingId: number) {
  requireOwnedKingdom(player.id, kingdomId)
  const now = new Date()
  const nowIso = now.toISOString()
  let completesAt = nowIso
  let durationSeconds = 60

  await transaction(async () => {
    const rec = await reconcileKingdomNow(kingdomId, now)
    const k = rec.kingdom
    const target = rec.buildings.find(b => b.id === buildingId)
    if (!target) throw new RoomError('Building not found.', 404)
    if (target.status !== 'active') throw new RoomError('This building is already under construction.', 409)
    const activeBuilds = rec.buildings.filter(b => b.status !== 'active').length
    if (activeBuilds >= k.builder_slots) throw new RoomError(`All ${k.builder_slots} Builder Slots are busy.`, 422)

    const plan = buildingUpgradePlan(target.buildingType, target.level + 1, k.civilization as Race)
    durationSeconds = plan.durationSeconds
    const nextStock = assertAndDeductCost(rec.sim.exactStock, plan.cost)
    completesAt = new Date(now.getTime() + durationSeconds * 1000).toISOString()

    db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextStock), nowIso, kingdomId]).execute()
    db.unsafe(
      'UPDATE "kingdom_buildings" SET "status" = \'upgrading\', "started_at" = ?, "completes_at" = ?, "updated_at" = ? WHERE "id" = ?',
      [nowIso, completesAt, nowIso, buildingId],
    ).execute()
  })

  scheduleDelayedKingdomJob('KingdomTimerCompleteJob', {
    userId: player.id,
    kingdomId,
    kind: 'building',
    entityId: buildingId,
    expectedCompletesAt: completesAt,
  }, durationSeconds)

  return getKingdomStateFor(player)
}

export async function applyBuildingHaste(player: { id: number, name: string }, kingdomId: number, buildingId: number, minutesRequested = 15) {
  requireOwnedKingdom(player.id, kingdomId)
  const mins = sanitizeFiniteInt(minutesRequested, 5, 120)
  const now = new Date()
  const nowIso = now.toISOString()
  let finishedLiveToken = ''
  let finishedLabel = ''
  let remainingSec = 0

  await transaction(async () => {
    const rec = await reconcileKingdomNow(kingdomId, now)
    const target = rec.buildings.find(b => b.id === buildingId)
    if (!target || target.status === 'active') throw new RoomError('Choose an active construction or upgrade to accelerate.', 422)

    // O2: Shared empire-wide Haste pool across all colonies (deduct from this colony first, then homeland/other colonies)
    const allCols = await db.unsafe('SELECT "id", "haste_minutes_bank" FROM "kingdoms" WHERE "user_id" = ? ORDER BY CASE WHEN "id" = ? THEN 0 ELSE 1 END, "slot_index" ASC', [player.id, kingdomId]).execute() as unknown as { id: number, haste_minutes_bank: number }[]
    const totalPool = allCols.reduce((s, c) => s + Math.max(0, Number(c.haste_minutes_bank ?? 0)), 0)
    if (totalPool < mins) {
      throw new RoomError(`Need ${mins}m Builder Haste (empire bank: ${totalPool}m). Win Daily Trials or Daily Contracts to earn more!`, 422)
    }
    let remainDeduct = mins
    for (const c of allCols) {
      if (remainDeduct <= 0) break
      const take = Math.min(remainDeduct, Math.max(0, Number(c.haste_minutes_bank ?? 0)))
      if (take > 0) {
        await db.unsafe('UPDATE "kingdoms" SET "haste_minutes_bank" = "haste_minutes_bank" - ?, "updated_at" = ? WHERE "id" = ?', [take, nowIso, c.id]).execute()
        remainDeduct -= take
      }
    }

    const nextCompleteMs = Math.max(now.getTime(), Date.parse(target.completesAt) - mins * 60_000)
    remainingSec = Math.max(0, Math.ceil((nextCompleteMs - now.getTime()) / 1000))
    await db.unsafe('UPDATE "kingdom_buildings" SET "completes_at" = ?, "updated_at" = ? WHERE "id" = ?', [new Date(nextCompleteMs).toISOString(), nowIso, buildingId]).execute()
    await reconcileKingdomNow(kingdomId, now)
    if (remainingSec === 0) {
      const tokRows = await db.unsafe('SELECT "live_activity_token" FROM "kingdom_buildings" WHERE "id" = ? LIMIT 1', [buildingId]).execute() as unknown as { live_activity_token?: string }[]
      finishedLiveToken = String(tokRows[0]?.live_activity_token || '')
      finishedLabel = KINGDOM_BUILDINGS[target.buildingType]?.name ?? target.buildingType
      if (finishedLiveToken) {
        await db.unsafe('UPDATE "kingdom_buildings" SET "live_activity_token" = \'\' WHERE "id" = ?', [buildingId]).execute()
      }
    }
  })

  if (finishedLiveToken) {
    await updateKingdomLiveActivity(finishedLiveToken, 'end', {
      status: `${finishedLabel} Complete`,
      detail: 'Finished immediately with Builder Haste!',
      progress: 1,
    })
  }
  else if (remainingSec > 0) {
    scheduleDelayedKingdomJob('KingdomTimerCompleteJob', {
      userId: player.id,
      kingdomId,
      kind: 'building',
      entityId: buildingId,
    }, remainingSec)
  }

  return getKingdomStateFor(player)
}

export async function openSupplyCrate(player: { id: number, name: string }, kingdomId: number, crateId: string) {
  requireOwnedKingdom(player.id, kingdomId)
  const now = new Date()
  const nowIso = now.toISOString()
  let opened: SupplyCrate | null = null

  await transaction(async () => {
    const rec = await reconcileKingdomNow(kingdomId, now)
    let crateOwnerId = kingdomId
    let crates = parseJson<SupplyCrate[]>(rec.kingdom.pending_crates_json, [])
    let idx = crates.findIndex(c => c.id === crateId)
    // O2: Allow opening Homeland Capital crates directly into any Overseas Colony!
    if (idx < 0 && rec.kingdom.slot_index > 0) {
      const homeRows = await db.unsafe('SELECT "id", "pending_crates_json" FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1', [player.id]).execute() as unknown as { id: number, pending_crates_json: string }[]
      if (homeRows[0]) {
        const homeCrates = parseJson<SupplyCrate[]>(homeRows[0].pending_crates_json, [])
        const hIdx = homeCrates.findIndex(c => c.id === crateId)
        if (hIdx >= 0) {
          crateOwnerId = Number(homeRows[0].id)
          crates = homeCrates
          idx = hIdx
        }
      }
    }
    if (idx < 0) throw new RoomError('Supply crate not found.', 404)
    opened = crates[idx]!
    const remaining = crates.filter(c => c.id !== crateId)
    const stock = { ...rec.sim.exactStock }
    stock.planks += Math.max(0, Number(opened.planks || 0))
    stock.stone += Math.max(0, Number(opened.stone || 0))
    stock.gold += Math.max(0, Number(opened.gold || 0))
    if (opened.iron) stock.iron += Math.max(0, Number(opened.iron))
    if (opened.coal) stock.coal += Math.max(0, Number(opened.coal))
    if (opened.manna) stock.manna += Math.max(0, Number(opened.manna))
    if (opened.relicShards) stock.relicShards += Math.max(0, Number(opened.relicShards))
    if (crateOwnerId === kingdomId) {
      await db.unsafe(
        'UPDATE "kingdoms" SET "stock_json" = ?, "haste_minutes_bank" = "haste_minutes_bank" + ?, "pending_crates_json" = ?, "updated_at" = ? WHERE "id" = ?',
        [JSON.stringify(stock), Math.max(0, Number(opened.hasteMinutes || 0)), JSON.stringify(remaining), nowIso, kingdomId],
      ).execute()
    }
    else {
      await db.unsafe('UPDATE "kingdoms" SET "pending_crates_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(remaining), nowIso, crateOwnerId]).execute()
      await db.unsafe(
        'UPDATE "kingdoms" SET "stock_json" = ?, "haste_minutes_bank" = "haste_minutes_bank" + ?, "updated_at" = ? WHERE "id" = ?',
        [JSON.stringify(stock), Math.max(0, Number(opened.hasteMinutes || 0)), nowIso, kingdomId],
      ).execute()
    }
    await awardOnboardingStep(rec.kingdom, 'deed-7-classic-bridge')
  })

  return { opened: opened as SupplyCrate | null, state: await getKingdomStateFor(player) }
}

export async function collectHarvest(player: { id: number, name: string }, kingdomId: number) {
  requireOwnedKingdom(player.id, kingdomId)
  const rec = await reconcileKingdomNow(kingdomId, new Date())
  const planksDelta = Number(rec.sim.producedDelta.planks ?? 0)
  const stoneDelta = Number(rec.sim.producedDelta.stone ?? 0)
  if (planksDelta > 0 || stoneDelta > 0) {
    await syncContractProgress(
      player,
      {
        ...(planksDelta > 0 ? { kingdomPlanksHarvested: planksDelta } : {}),
        ...(stoneDelta > 0 ? { kingdomStoneHarvested: stoneDelta } : {}),
      },
      undefined,
      { trustedServer: true },
    )
  }
  return {
    producedDelta: rec.sim.producedDelta,
    state: await getKingdomStateFor(player),
  }
}

/** O5: Apply earned empire-wide Haste minutes to accelerate active Imperial Academy research. */
export async function applyResearchHaste(player: { id: number, name: string }, minutesRequested = 15) {
  ensureKingdomTables()
  const mins = sanitizeFiniteInt(minutesRequested, 5, 120)
  const now = new Date()
  const nowIso = now.toISOString()

  await transaction(async () => {
    const active = await db.unsafe(
      'SELECT "id", "tech_id", "completes_at" FROM "kingdom_researches" WHERE "user_id" = ? AND "status" = \'researching\' LIMIT 1',
      [player.id],
    ).execute() as unknown as { id: number, tech_id: string, completes_at: string }[]
    const cur = active[0]
    if (!cur) throw new RoomError('No Imperial Academy research is currently in progress.', 422)

    const allCols = await db.unsafe('SELECT "id", "haste_minutes_bank" FROM "kingdoms" WHERE "user_id" = ? ORDER BY "slot_index" ASC', [player.id]).execute() as unknown as { id: number, haste_minutes_bank: number }[]
    const totalPool = allCols.reduce((s, c) => s + Math.max(0, Number(c.haste_minutes_bank ?? 0)), 0)
    if (totalPool < mins) {
      throw new RoomError(`Need ${mins}m Haste (empire bank: ${totalPool}m).`, 422)
    }
    let remain = mins
    for (const c of allCols) {
      if (remain <= 0) break
      const take = Math.min(remain, Math.max(0, Number(c.haste_minutes_bank ?? 0)))
      if (take > 0) {
        await db.unsafe('UPDATE "kingdoms" SET "haste_minutes_bank" = "haste_minutes_bank" - ?, "updated_at" = ? WHERE "id" = ?', [take, nowIso, c.id]).execute()
        remain -= take
      }
    }
    const nextCompMs = Math.max(now.getTime(), Date.parse(cur.completes_at) - mins * 60_000)
    const nextCompIso = new Date(nextCompMs).toISOString()
    await db.unsafe('UPDATE "kingdom_researches" SET "completes_at" = ?, "updated_at" = ? WHERE "id" = ?', [nextCompIso, nowIso, cur.id]).execute()
    await getTechLevels(player.id, nowIso)
    const remSec = Math.ceil((nextCompMs - now.getTime()) / 1000)
    if (remSec > 0 && allCols[0]) {
      scheduleDelayedKingdomJob('KingdomTimerCompleteJob', { userId: player.id, kingdomId: allCols[0].id, kind: 'research', entityId: cur.id, expectedCompletesAt: nextCompIso }, remSec)
    }
  })

  return getKingdomStateFor(player)
}

/** O5 + Q3: Free 1-slot "Next Queue" allowing players to queue 1 upcoming building upgrade or tech research overnight. */
export async function queueNextEmpireAction(
  player: { id: number, name: string },
  kingdomId: number,
  action: { kind: 'upgrade' | 'research' | 'clear', buildingId?: number, techId?: string },
) {
  const k = requireOwnedKingdom(player.id, kingdomId)
  const nowIso = new Date().toISOString()
  if (action.kind === 'clear') {
    await db.unsafe('UPDATE "kingdoms" SET "queued_action_json" = \'\', "updated_at" = ? WHERE "id" = ?', [nowIso, kingdomId]).execute()
    return getKingdomStateFor(player)
  }
  if (action.kind === 'upgrade') {
    const bId = sanitizeFiniteInt(action.buildingId ?? 0, 1, 10_000_000)
    const rows = await db.unsafe('SELECT "id", "building_type", "level" FROM "kingdom_buildings" WHERE "id" = ? AND "kingdom_id" = ? LIMIT 1', [bId, kingdomId]).execute() as unknown as { id: number, building_type: string, level: number }[]
    if (!rows?.[0]) throw new RoomError('Building not found in this Capital.', 404)
    await db.unsafe('UPDATE "kingdoms" SET "queued_action_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify({ kind: 'upgrade', buildingId: bId }), nowIso, kingdomId]).execute()
    return getKingdomStateFor(player)
  }
  if (action.kind !== 'research') {
    throw new RoomError('Choose a valid queue action (upgrade, research, or clear).', 422)
  }
  const techId = String(action.techId || '').trim()
  const spec = IMPERIAL_TECH_TREE.find(t => t.id === techId)
  if (!spec) throw new RoomError('Unknown Academy technology.', 422)
  if (k.age < spec.minAge) throw new RoomError(`Requires Capital Age ${spec.minAge} to queue ${spec.name}.`, 422)
  const levels = await getTechLevels(player.id, nowIso)
  if (spec.maxLevel > 0 && (levels[techId] ?? 0) >= spec.maxLevel) {
    throw new RoomError(`${spec.name} is already at maximum level.`, 422)
  }
  await db.unsafe('UPDATE "kingdoms" SET "queued_action_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify({ kind: 'research', techId }), nowIso, kingdomId]).execute()
  return getKingdomStateFor(player)
}

/** O3: Non-destructive Pantheon Ascension prestige (+5% all-colony output, +10% cap, +1 Builder Slot at Ascension II). */
export async function ascendEmpireFor(player: { id: number, name: string }, kingdomId: number) {
  const k = requireOwnedKingdom(player.id, kingdomId)
  if (k.slot_index !== 0) throw new RoomError('Pantheon Ascension must be enacted from your Homeland Capital.', 422)
  const now = new Date()
  const nowIso = now.toISOString()
  let nextAscension = 0

  await transaction(async () => {
    const rec = await reconcileKingdomNow(k.id, now)
    const curAsc = Math.max(0, Number(rec.kingdom.ascension_level ?? 0))
    const reqWonderStage = 5 * (curAsc + 1)
    const reqShards = 20 * (curAsc + 1)
    const wonder = rec.buildings.find(b => b.buildingType === 'great-wonder' && b.status === 'active')
    if (!wonder || wonder.level < reqWonderStage) {
      throw new RoomError(`Complete Great Wonder Stage ${reqWonderStage} to enact Pantheon Ascension ${curAsc + 1}.`, 422)
    }
    const nextStock = assertAndDeductCost(rec.sim.exactStock, { relicShards: reqShards })
    nextAscension = curAsc + 1
    await db.unsafe(
      'UPDATE "kingdoms" SET "stock_json" = ?, "ascension_level" = ?, "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(nextStock), nextAscension, nowIso, k.id],
    ).execute()
    await reconcileKingdomNow(k.id, now)
  })

  await flushRegionCache(k.region_id)
  awardSeasonRenown(player.id, 300, `pantheon-ascension:${nextAscension}`)
  if (nextAscension >= 1) {
    void recordRetentionMilestone(player.id, 'ascension_1', { ascensionLevel: nextAscension })
    const ascDeeds: Record<string, string> = { 'prestige-ascension-1': nowIso }
    if (nextAscension >= 3) ascDeeds['prestige-ascension-3'] = nowIso
    void syncPlayerDeeds(player, ascDeeds, 'empire', { trustedServer: true }).catch(() => {})
  }
  return { ascended: true, ascensionLevel: nextAscension, state: await getKingdomStateFor(player) }
}

/** O4 + Q4: Daily opt-in Peaceful Governor PvE Defense Siege ("Test Your Walls: Ashen Corsair Siege") with zero plunder risk! */
export async function launchPeacefulPvESiege(player: { id: number, name: string }, kingdomId: number) {
  const k = requireOwnedKingdom(player.id, kingdomId)
  const now = new Date()
  const nowIso = now.toISOString()
  const todayKey = utcDateKey(now)
  let resultSummary: ReturnType<typeof resolveSettlersRaid> | null = null
  let reportId = 0

  await transaction(async () => {
    const rec = await reconcileKingdomNow(k.id, now)
    // Enforce 1/day limit per PLAYER across all colonies (not per colony)
    const lastAcross = await db.unsafe(
      'SELECT MAX("last_pve_siege_date") AS last_date FROM "kingdoms" WHERE "user_id" = ?',
      [player.id],
    ).execute() as unknown as { last_date?: string }[]
    const lastDate = String(lastAcross?.[0]?.last_date || (rec.kingdom as unknown as { last_pve_siege_date?: string }).last_pve_siege_date || '')
    if (lastDate === todayKey) {
      throw new RoomError('You already repelled today\'s Ashen Corsair Siege. Another wave gathers at 00:00 UTC!', 429)
    }
    const waveScale = Math.max(1, rec.kingdom.age)
    const corsairUnits: GarrisonComposition = {
      swordsmen: 5 * waveScale,
      archers: 4 * waveScale,
      spearmen: 3 * waveScale,
      priests: waveScale >= 3 ? 1 : 0,
      siege: waveScale >= 4 ? 1 : 0,
      donkeys: 0,
      ships: 0,
    }
    const watchtowerLevels = rec.buildings.filter(b => b.buildingType === 'watchtower' && b.status === 'active').reduce((s, b) => s + b.level, 0)
    const castleLevel = rec.buildings.find(b => b.buildingType === 'castle' && b.status === 'active')?.level ?? 0
    const healerTentLevel = rec.buildings.filter(b => b.buildingType === 'healer-tent' && b.status === 'active').reduce((s, b) => s + b.level, 0)
    const defGarrison = parseGarrison(rec.kingdom.garrison_json)
    const combatSeed = k.id * 919 + Number(todayKey.replace(/-/g, ''))

    const result = resolveSettlersRaid({
      seed: combatSeed,
      attacker: {
        civilization: 'asian',
        units: corsairUnits,
        goldBars: waveScale * 4,
      },
      defender: {
        civilization: rec.kingdom.civilization as Race,
        units: defGarrison,
        goldBars: rec.sim.nextStock.gold,
        steelTechLevel: rec.techLevels['tempered-steel'] ?? 0,
        healerTechLevel: rec.techLevels['field-healers'] ?? 0,
        healerTentLevel,
        watchtowerLevels,
        castleLevel,
        veteranRank: Number((rec.kingdom as unknown as { veteran_rank?: number }).veteran_rank ?? 1),
        blessing: rec.kingdom.active_blessing as TempleBlessingId,
      },
      defenderStock: EMPTY_STOCK(),
      defenderVaultFloor: 999_999, // Zero plunder risk!
      attackerAge: waveScale,
      defenderAge: rec.kingdom.age,
      isPvE: true,
    })
    resultSummary = result
    // Zero permanent troop deaths on Peaceful Defense Drill: half of simulated casualties go to Healer Tent, rest hold!
    const nextWounded = parseGarrison(rec.kingdom.wounded_json)
    const nextGarrison = { ...defGarrison }
    const actualDrillWounded: GarrisonComposition = EMPTY_GARRISON()
    for (const u of ['swordsmen', 'archers', 'spearmen', 'priests'] as const) {
      const drillWounded = Math.min(nextGarrison[u], Math.ceil(result.defenderWounded[u] * 0.5))
      nextGarrison[u] -= drillWounded
      nextWounded[u] += drillWounded
      actualDrillWounded[u] = drillWounded
    }
    const nextStock = { ...rec.sim.exactStock }
    const wonDefense = result.winner === 'defender'
    if (wonDefense) {
      nextStock.planks = Math.min(storageCapForGood(rec.sim.storageCap, 'planks'), nextStock.planks + 80 * waveScale)
      nextStock.stone = Math.min(storageCapForGood(rec.sim.storageCap, 'stone'), nextStock.stone + 60 * waveScale)
      nextStock.gold = Math.min(storageCapForGood(rec.sim.storageCap, 'gold'), nextStock.gold + 6 * waveScale)
      nextStock.relicShards = Math.min(storageCapForGood(rec.sim.storageCap, 'relicShards'), nextStock.relicShards + 1)
    }
    await db.unsafe(
      `UPDATE "kingdoms"
       SET "stock_json" = ?, "garrison_json" = ?, "wounded_json" = ?, "last_pve_siege_date" = ?,
           "raids_defended" = "raids_defended" + ?, "honor_points" = "honor_points" + ?, "updated_at" = ?
       WHERE "id" = ?`,
      [JSON.stringify(nextStock), JSON.stringify(nextGarrison), JSON.stringify(nextWounded), todayKey, wonDefense ? 1 : 0, wonDefense ? 15 : 5, nowIso, k.id],
    ).execute()

    const ins = await db.unsafe(
      `INSERT INTO "raid_reports" ("march_id", "kind", "attacker_user_id", "defender_user_id", "attacker_kingdom_id", "defender_kingdom_id", "attacker_name", "defender_name", "winner", "seed", "rounds_json", "loot_json", "attacker_losses_json", "defender_losses_json", "defender_wounded_json", "honor_delta", "attacker_kampfkraft", "defender_kampfkraft", "read_by_attacker", "created_at", "updated_at")
       VALUES (0, 'live_siege', 0, ?, 0, ?, 'Ashen Corsair Armada', ?, ?, ?, ?, '{}', ?, ?, ?, ?, ?, ?, 1, ?, ?)
       RETURNING "id"`,
      [
        player.id, k.id, rec.kingdom.name, result.winner, combatSeed,
        JSON.stringify(result.rounds), JSON.stringify(result.attackerLosses), JSON.stringify(EMPTY_GARRISON()), JSON.stringify(actualDrillWounded),
        wonDefense ? 15 : 5, result.attackerKampfkraftPct, result.defenderKampfkraftPct, nowIso, nowIso,
      ],
    ).execute() as unknown as { id: number }[]
    reportId = Number(ins[0]?.id ?? 0)
  })

  const typedResult = resultSummary as ReturnType<typeof resolveSettlersRaid> | null
  const won = typedResult?.winner === 'defender'
  if (won) {
    awardSeasonRenown(player.id, 45, 'pve-defense-victory')
  }
  const summary = won
    ? 'Walls held against the Ashen Corsair Armada! +45 Renown, +1 Relic Shard & salvaged timber/stone.'
    : 'Ashen Corsair Siege test completed (zero plunder lost) — heal wounded defenders in your Healer Tent!'
  return { ok: true, reportId, winner: typedResult?.winner ?? 'defender', summary, result: resultSummary, state: await getKingdomStateFor(player) }
}

export async function startAcademyResearch(player: { id: number, name: string }, kingdomId: number, techId: string) {
  requireOwnedKingdom(player.id, kingdomId)
  const spec = IMPERIAL_TECH_TREE.find(t => t.id === techId)
  if (!spec) throw new RoomError('Unknown Academy technology.', 422)
  const now = new Date()
  const nowIso = now.toISOString()
  let researchId = 0
  let durSec = 60
  let completesAt = nowIso

  await transaction(async () => {
    const rec = await reconcileKingdomNow(kingdomId, now)
    if (rec.kingdom.age < spec.minAge) throw new RoomError(`${spec.name} unlocks at Age ${spec.minAge}.`, 422)
    const active = await db.unsafe('SELECT "tech_id" FROM "kingdom_researches" WHERE "user_id" = ? AND "status" = \'researching\' LIMIT 1', [player.id]).execute() as unknown as { tech_id: string }[]
    if (active[0]) throw new RoomError('Your Imperial Academy is already researching a technology.', 422)

    const curLevel = rec.techLevels[techId] ?? 0
    if (spec.maxLevel > 0 && curLevel >= spec.maxLevel) throw new RoomError(`${spec.name} is already maxed.`, 422)
    if (spec.prereq && (rec.techLevels[spec.prereq.techId] ?? 0) < spec.prereq.level) {
      throw new RoomError(`Requires ${spec.prereq.techId} Level ${spec.prereq.level} first.`, 422)
    }

    const wonderLevel = rec.buildings.find(b => b.buildingType === 'great-wonder' && b.status === 'active')?.level ?? 0
    const plan = researchUpgradePlan(techId, curLevel + 1, rec.kingdom.civilization as Race, wonderLevel)
    const nextStock = assertAndDeductCost(rec.sim.exactStock, plan.cost)
    durSec = plan.durationSeconds
    completesAt = new Date(now.getTime() + durSec * 1000).toISOString()

    await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextStock), nowIso, kingdomId]).execute()
    await db.unsafe(
      `INSERT INTO "kingdom_researches" ("user_id", "tech_id", "level", "status", "started_at", "completes_at", "created_at", "updated_at")
       VALUES (?, ?, ?, 'researching', ?, ?, ?, ?)
       ON CONFLICT("user_id", "tech_id") DO UPDATE SET
         "status" = 'researching', "started_at" = excluded."started_at", "completes_at" = excluded."completes_at", "updated_at" = excluded."updated_at"`,
      [player.id, techId, curLevel, nowIso, completesAt, nowIso, nowIso],
    ).execute()
    const rRows = await db.unsafe('SELECT "id" FROM "kingdom_researches" WHERE "user_id" = ? AND "tech_id" = ? LIMIT 1', [player.id, techId]).execute() as unknown as { id: number }[]
    researchId = Number(rRows[0]?.id ?? 0)
    await awardOnboardingStep(rec.kingdom, 'deed-9-academy')
  })

  if (researchId > 0) {
    scheduleDelayedKingdomJob('KingdomTimerCompleteJob', {
      userId: player.id,
      kingdomId,
      kind: 'research',
      entityId: researchId,
      expectedCompletesAt: completesAt,
    }, durSec)
  }

  return getKingdomStateFor(player)
}

export async function trainGarrisonUnits(player: { id: number, name: string }, kingdomId: number, counts: Partial<GarrisonComposition>) {
  requireOwnedKingdom(player.id, kingdomId)
  const now = new Date()
  const nowIso = now.toISOString()
  await transaction(async () => {
    const rec = await reconcileKingdomNow(kingdomId, now)
    const sw = sanitizeFiniteInt(counts.swordsmen ?? 0, 0, 50)
    const ar = sanitizeFiniteInt(counts.archers ?? 0, 0, 50)
    const sp = sanitizeFiniteInt(counts.spearmen ?? 0, 0, 50)
    const pr = sanitizeFiniteInt(counts.priests ?? 0, 0, 10)
    const sg = sanitizeFiniteInt(counts.siege ?? 0, 0, 10)
    const dn = sanitizeFiniteInt(counts.donkeys ?? 0, 0, 30)
    const sh = sanitizeFiniteInt(counts.ships ?? 0, 0, 10)
    const requestedTotal = sw + ar + sp + pr + sg + dn + sh
    if (requestedTotal === 0) throw new RoomError('Choose at least one unit to train.', 422)

    // Enforce authentic Settlers III building prerequisites for each unit class
    const requestedMap: Array<[keyof GarrisonComposition, number]> = [
      ['swordsmen', sw],
      ['archers', ar],
      ['spearmen', sp],
      ['priests', pr],
      ['siege', sg],
      ['donkeys', dn],
      ['ships', sh],
    ]
    for (const [unit, qty] of requestedMap) {
      if (qty <= 0) continue
      const req = requiredBuildingForUnit(unit)
      if (!req) continue
      const hasBuilding = rec.buildings.some(b => b.status === 'active' && (b.buildingType === req || (req === 'small-temple' && b.buildingType === 'large-temple')))
      if (!hasBuilding) {
        throw new RoomError(`Construct an active ${KINGDOM_BUILDINGS[req].name} before training ${unit}.`, 422)
      }
    }

    const g = parseGarrison(rec.kingdom.garrison_json)
    const curCombat = g.swordsmen + g.archers + g.spearmen + g.priests + g.siege
    const cap = computeGarrisonCap(rec.buildings)
    if (curCombat + sw + ar + sp + pr + sg > cap) {
      throw new RoomError(`Garrison cap (${cap}) exceeded. Build or upgrade Residences/Barracks to house more troops.`, 422)
    }

    const cost: Partial<KingdomStock> = {
      weapons: sw + ar + sp,
      bread: (sw + ar + sp) * 2 + dn * 3,
      planks: sg * 35 + sh * 45 + dn * 5,
      iron: sg * 15,
      manna: pr * 20,
    }
    const nextStock = assertAndDeductCost(rec.sim.exactStock, cost)
    g.swordsmen += sw
    g.archers += ar
    g.spearmen += sp
    g.priests += pr
    g.siege += sg
    g.donkeys += dn
    g.ships += sh
    await db.unsafe(
      'UPDATE "kingdoms" SET "stock_json" = ?, "garrison_json" = ?, "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(nextStock), JSON.stringify(g), nowIso, kingdomId],
    ).execute()
  })
  return getKingdomStateFor(player)
}

export async function healWoundedUnits(player: { id: number, name: string }, kingdomId: number) {
  requireOwnedKingdom(player.id, kingdomId)
  const now = new Date()
  const nowIso = now.toISOString()
  await transaction(async () => {
    const rec = await reconcileKingdomNow(kingdomId, now)
    const wounded = parseGarrison(rec.kingdom.wounded_json)
    const total = wounded.swordsmen + wounded.archers + wounded.spearmen + wounded.priests
    if (total <= 0) throw new RoomError('No wounded settlers require healing right now.', 422)
    const nextStock = assertAndDeductCost(rec.sim.exactStock, { bread: Math.max(4, total) })
    const g = parseGarrison(rec.kingdom.garrison_json)
    g.swordsmen += wounded.swordsmen
    g.archers += wounded.archers
    g.spearmen += wounded.spearmen
    g.priests += wounded.priests
    await db.unsafe(
      'UPDATE "kingdoms" SET "stock_json" = ?, "garrison_json" = ?, "wounded_json" = \'{}\', "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(nextStock), JSON.stringify(g), nowIso, kingdomId],
    ).execute()
  })
  return getKingdomStateFor(player)
}

export async function activateTempleBlessing(player: { id: number, name: string }, kingdomId: number, blessingId: string) {
  requireOwnedKingdom(player.id, kingdomId)
  const spec = TEMPLE_BLESSINGS[blessingId as TempleBlessingId]
  if (!spec || spec.id === 'none') throw new RoomError('Choose a valid Temple Blessing.', 422)
  const now = new Date()
  const nowIso = now.toISOString()
  await transaction(async () => {
    const rec = await reconcileKingdomNow(kingdomId, now)
    const traits = CIVILIZATION_TRAITS[rec.kingdom.civilization as Race] ?? CIVILIZATION_TRAITS.roman
    const mannaCost = traits.nativeBlessing === spec.id ? Math.round(spec.mannaCost * 0.75) : spec.mannaCost
    const liturgyLv = rec.techLevels['divine-liturgy'] ?? 0
    const durationHours = spec.durationHours * (1 + liturgyLv * 0.1)
    const nextStock = assertAndDeductCost(rec.sim.exactStock, { manna: mannaCost })
    const expires = new Date(now.getTime() + durationHours * 3_600_000).toISOString()
    await db.unsafe(
      'UPDATE "kingdoms" SET "stock_json" = ?, "active_blessing" = ?, "blessing_expires_at" = ?, "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(nextStock), spec.id, expires, nowIso, kingdomId],
    ).execute()
  })
  return getKingdomStateFor(player)
}

export async function activateMannaPeaceShield(player: { id: number, name: string }, kingdomId: number) {
  const k = requireOwnedKingdom(player.id, kingdomId)
  const now = new Date()
  const nowIso = now.toISOString()
  await transaction(async () => {
    const rec = await reconcileKingdomNow(kingdomId, now)
    const aegisLv = rec.techLevels['aegis-wards'] ?? 0
    const cost = Math.max(30, Math.round(60 * (1 - aegisLv * 0.06)))
    const nextStock = assertAndDeductCost(rec.sim.exactStock, { manna: cost })
    const until = new Date(now.getTime() + 12 * 3_600_000).toISOString()
    await db.unsafe(
      'UPDATE "kingdoms" SET "stock_json" = ?, "peace_shield_until" = ?, "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(nextStock), until, nowIso, kingdomId],
    ).execute()
  })
  await flushRegionCache(k.region_id)
  return getKingdomStateFor(player)
}

export async function togglePeacefulGovernorMode(player: { id: number, name: string }, kingdomId: number, enabled: boolean) {
  const k = requireOwnedKingdom(player.id, kingdomId)
  const now = new Date()
  if (enabled) {
    // Prevent hit-and-run Peaceful Mode activation while outgoing offensive raids are in flight
    const activeRaids = await db.unsafe(
      'SELECT "id" FROM "world_marches" WHERE "user_id" = ? AND "kind" IN (\'raid\', \'revenge_raid\', \'rally_attack\') AND "status" IN (\'marching\', \'rallying\') LIMIT 1',
      [player.id],
    ).execute() as unknown as { id: number }[]
    if (activeRaids[0]) {
      throw new RoomError('Recall or complete active outgoing raids before enabling Peaceful Governor mode.', 409)
    }
  }
  if (k.peaceful_toggle_at && now.getTime() - Date.parse(k.peaceful_toggle_at) < 72 * 3_600_000) {
    throw new RoomError('Peaceful Governor mode can only be switched once every 72 hours.', 422)
  }
  await db.unsafe(
    'UPDATE "kingdoms" SET "peaceful_mode" = ?, "peaceful_toggle_at" = ?, "updated_at" = ? WHERE "user_id" = ?',
    [enabled ? 1 : 0, now.toISOString(), now.toISOString(), player.id],
  ).execute()
  const regionRows = db.unsafe('SELECT DISTINCT "region_id" FROM "kingdoms" WHERE "user_id" = ?', [player.id]).execute() as unknown as { region_id: number }[]
  for (const r of regionRows) await flushRegionCache(Number(r.region_id))
  return getKingdomStateFor(player)
}

/** Shared atomic weekly Guild War points helper (K12): initializes missing citadels & rolls week keys atomically. */
function addGuildWeeklyCampaignPoints(guildTagRaw: string, points: number, now: Date = new Date()): void {
  const cleanTag = guildTagRaw.trim().toUpperCase().slice(0, 5)
  const pts = Math.max(0, Math.round(points))
  if (!cleanTag || pts <= 0) return
  ensureGuildCitadel(cleanTag)
  const weekKey = utcIsoWeekKey(now)
  const nowIso = now.toISOString()
  db.unsafe(
    `UPDATE "guild_citadels"
     SET "weekly_campaign_points" = CASE WHEN "weekly_campaign_week_key" = ? THEN "weekly_campaign_points" + ? ELSE ? END,
         "weekly_campaign_week_key" = ?,
         "updated_at" = ?
     WHERE "guild_tag" = ?`,
    [weekKey, pts, pts, weekKey, nowIso, cleanTag],
  ).execute()
}

function areRivalGuilds(tagA: string, tagB: string): boolean {
  if (!tagA || !tagB || tagA === tagB) return false
  const [ga, gb] = [tagA, tagB].sort()
  const rows = db.unsafe('SELECT "stance" FROM "guild_diplomacies" WHERE "guild_a" = ? AND "guild_b" = ? LIMIT 1', [ga, gb]).execute() as unknown as { stance?: string }[]
  return rows[0]?.stance === 'rival'
}

/** K9 + L12: Splits survivors & loot back to the rally leader AND every Guild Rally contributor, returning all created/updated return march IDs. */
async function splitAndReturnRallyMarch(params: {
  marchId: number
  fresh: RawMarch
  survivors: GarrisonComposition
  committedTotalUnits: GarrisonComposition
  loot: Partial<KingdomStock>
  targetKingdomId: number
  targetX: number
  targetY: number
  returnSec: number
  now: Date
}): Promise<Array<{ marchId: number, arrivesAt: string, delaySec: number }>> {
  const { marchId, fresh, survivors, committedTotalUnits, loot, targetKingdomId, targetX, targetY, returnSec, now } = params
  const nowIso = now.toISOString()
  const returnArrivesAt = new Date(now.getTime() + returnSec * 1000).toISOString()
  const scheduled: Array<{ marchId: number, arrivesAt: string, delaySec: number }> = []
  const rallyContribs = parseJson<Array<{ userId: number, sourceKingdomId: number, units: GarrisonComposition }>>(
    String((fresh as unknown as { rally_contributions_json?: string }).rally_contributions_json || '[]'),
    [],
  )

  if (fresh.kind === 'rally_attack' && rallyContribs.length > 0) {
    const leaderSurvivors = { ...survivors }
    const leaderLoot: Partial<KingdomStock> = { ...loot }
    const totalCommitted = Math.max(1, committedTotalUnits.swordsmen + committedTotalUnits.archers + committedTotalUnits.spearmen + committedTotalUnits.priests + committedTotalUnits.siege)
    const totalSurvived = survivors.swordsmen + survivors.archers + survivors.spearmen + survivors.priests + survivors.siege
    const survivorRate = Math.max(0, Math.min(1, totalSurvived / totalCommitted))
    for (const contrib of rallyContribs) {
      const cUnits = EMPTY_GARRISON()
      let cTotal = 0
      for (const k of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege'] as const) {
        const sent = Math.max(0, Number(contrib.units[k] || 0))
        cTotal += sent
        const back = Math.min(leaderSurvivors[k], Math.round(sent * survivorRate))
        cUnits[k] = back
        leaderSurvivors[k] = Math.max(0, leaderSurvivors[k] - back)
      }
      const share = cTotal / totalCommitted
      const cLoot: Partial<KingdomStock> = {}
      for (const [gk, gv] of Object.entries(loot)) {
        const take = Math.min(Number(leaderLoot[gk as KingdomGood] || 0), Math.floor(Number(gv || 0) * share))
        if (take > 0) {
          cLoot[gk as KingdomGood] = take
          leaderLoot[gk as KingdomGood] = Math.max(0, Number(leaderLoot[gk as KingdomGood] || 0) - take)
        }
      }
      const ins = await db.unsafe(
        `INSERT INTO "world_marches" ("user_id", "source_kingdom_id", "target_kingdom_id", "target_landmark_id", "target_x", "target_y", "kind", "units_json", "cargo_json", "departs_at", "arrives_at", "status", "created_at", "updated_at")
         VALUES (?, ?, ?, 0, ?, ?, 'return', ?, ?, ?, ?, 'returning', ?, ?)
         RETURNING "id"`,
        [contrib.userId, contrib.sourceKingdomId, targetKingdomId, targetX, targetY, JSON.stringify(cUnits), JSON.stringify(cLoot), nowIso, returnArrivesAt, nowIso, nowIso],
      ).execute() as unknown as { id: number }[]
      const cid = Number(ins[0]?.id ?? 0)
      if (cid > 0) scheduled.push({ marchId: cid, arrivesAt: returnArrivesAt, delaySec: returnSec })
    }
    await db.unsafe(
      'UPDATE "world_marches" SET "status" = \'returning\', "kind" = \'return\', "units_json" = ?, "cargo_json" = ?, "rally_contributions_json" = \'[]\', "departs_at" = ?, "arrives_at" = ?, "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(leaderSurvivors), JSON.stringify(leaderLoot), nowIso, returnArrivesAt, nowIso, marchId],
    ).execute()
    scheduled.push({ marchId, arrivesAt: returnArrivesAt, delaySec: returnSec })
    return scheduled
  }

  await db.unsafe(
    'UPDATE "world_marches" SET "status" = \'returning\', "kind" = \'return\', "units_json" = ?, "cargo_json" = ?, "departs_at" = ?, "arrives_at" = ?, "updated_at" = ? WHERE "id" = ?',
    [JSON.stringify(survivors), JSON.stringify(loot), nowIso, returnArrivesAt, nowIso, marchId],
  ).execute()
  scheduled.push({ marchId, arrivesAt: returnArrivesAt, delaySec: returnSec })
  return scheduled
}

export async function dispatchWorldMarch(
  player: { id: number, name: string },
  fields: Record<string, unknown>,
) {
  ensureKingdomTables()
  const sourceKingdomId = Number(fields.sourceKingdomId ?? 0)
  requireOwnedKingdom(player.id, sourceKingdomId)
  const kind = String(fields.kind ?? 'raid')
  const now = new Date()
  const nowIso = now.toISOString()
  let marchId = 0
  let travelSec = 120
  let arrivesAt = nowIso
  let raidNotify: { defenderUserId: number, kingdomName: string, minutes: number } | null = null
  let rallyNotify: { guildTag: string, targetName: string } | null = null
  const rawStance = String(fields.stance ?? 'balanced')
  const stance: RaidStance = (['balanced', 'phalanx', 'volley-screen', 'siege-breach'] as const).includes(rawStance as RaidStance) ? (rawStance as RaidStance) : 'balanced'

  await transaction(async () => {
    const rec = await reconcileKingdomNow(sourceKingdomId, now)
    const src = rec.kingdom
    const activeMarches = await db.unsafe(
      'SELECT COUNT(*) as cnt FROM "world_marches" WHERE "user_id" = ? AND "status" IN (\'rallying\', \'marching\', \'returning\')',
      [player.id],
    ).execute() as unknown as { cnt: number }[]
    const harbor = rec.buildings.find(b => b.buildingType === 'harbor' && b.status === 'active')
    const maxSlots = computeMarchSlotLimit(rec.techLevels, harbor?.level ?? 0)
    if (Number(activeMarches[0]?.cnt ?? 0) >= maxSlots) {
      throw new RoomError(`All ${maxSlots} march slots are active. Research Imperial Colony Charters for more!`, 422)
    }

    const speedLv = rec.techLevels['cartography-sails'] ?? 0
    const civTraits = CIVILIZATION_TRAITS[src.civilization as Race] ?? CIVILIZATION_TRAITS.roman
    const wonderLv = rec.buildings.find(b => b.buildingType === 'great-wonder' && b.status === 'active')?.level ?? 0
    const garrison = parseGarrison(src.garrison_json)
    const sendUnits = EMPTY_GARRISON()
    const rawUnits = (fields.units && typeof fields.units === 'object' ? fields.units : {}) as Partial<GarrisonComposition>
    for (const key of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege', 'donkeys', 'ships'] as const) {
      const n = sanitizeFiniteInt(rawUnits[key] ?? 0, 0, 10_000)
      if (n > garrison[key]) throw new RoomError(`Not enough ${key} in garrison (have ${garrison[key]}).`, 422)
      sendUnits[key] = n
    }

    let targetKingdomId = sanitizeFiniteInt(fields.targetKingdomId ?? 0, 0, 10_000_000)
    const targetLandmarkId = sanitizeFiniteInt(fields.targetLandmarkId ?? 0, 0, 10_000_000)
    let targetX = src.world_x + 2
    let targetY = src.world_y + 2
    let routeId = ''
    let rallyId = ''
    let rallyClosesAt = ''
    let initialStatus: 'marching' | 'rallying' = 'marching'
    let cargo: Partial<KingdomStock> = {}
    let nextStock = { ...rec.sim.exactStock }
    let revengeForReportId = 0

    if (kind === 'naval_expedition') {
      routeId = String(fields.routeId ?? 'coastal-trade')
      const route = EXPEDITION_ROUTES.find(r => r.id === routeId)
      if (!route) throw new RoomError('Choose a valid Harbor expedition route.', 422)
      if (!harbor || harbor.level < route.minHarborLevel) {
        throw new RoomError(`Requires Imperial Harbor Level ${route.minHarborLevel}.`, 422)
      }
      if (garrison.ships < route.minShips) throw new RoomError(`Requires ${route.minShips} vessel(s) in harbor.`, 422)
      nextStock = assertAndDeductCost(nextStock, route.rationCost)
      sendUnits.swordsmen = 0; sendUnits.archers = 0; sendUnits.spearmen = 0; sendUnits.priests = 0; sendUnits.siege = 0; sendUnits.donkeys = 0
      sendUnits.ships = route.minShips
      const harborAdj = buildingAdjacencyMultiplier(harbor, rec.buildings).multiplier
      const expMult = (1 + speedLv * 0.06) * civTraits.expeditionSpeedMult * harborAdj * (src.civilization === 'asian' && wonderLv > 0 ? 1.2 : 1)
      const fastExpMult = isLiveOpsFlagActiveSync('liveops.fast_expeditions') ? 0.65 : 1
      travelSec = Math.max(60, Math.round((route.durationSeconds / expMult) * fastExpMult))
    }
    else if (kind === 'scout') {
      sendUnits.swordsmen = 0; sendUnits.archers = 0; sendUnits.spearmen = 0; sendUnits.priests = 0; sendUnits.siege = 0; sendUnits.donkeys = 0; sendUnits.ships = 0
      if (targetKingdomId > 0) {
        const def = (await db.unsafe('SELECT * FROM "kingdoms" WHERE "id" = ? LIMIT 1', [targetKingdomId]).execute() as unknown as RawKingdom[])[0]
        if (!def) throw new RoomError('Target empire not found.', 404)
        if (def.user_id === player.id) throw new RoomError('You cannot scout your own settlement.', 422)
        if (def.peaceful_mode) throw new RoomError('Cannot scout a Peaceful Governor.', 422)
        if (def.novice_shield_until && Date.parse(def.novice_shield_until) > now.getTime()) {
          throw new RoomError('Cannot scout a settlement protected by a Novice Shield.', 422)
        }
        targetX = def.world_x
        targetY = def.world_y
      }
      else if (targetLandmarkId > 0) {
        const lm = (await db.unsafe('SELECT * FROM "world_landmarks" WHERE "id" = ? LIMIT 1', [targetLandmarkId]).execute() as unknown as RawLandmark[])[0]
        if (!lm) throw new RoomError('Target landmark not found.', 404)
        targetX = lm.world_x
        targetY = lm.world_y
      }
      else {
        throw new RoomError('Select a target empire or World Landmark to scout.', 422)
      }
      travelSec = Math.max(30, Math.round(marchTravelSeconds(worldDistance(src.world_x, src.world_y, targetX, targetY), 'scout', speedLv) / civTraits.marchSpeedMult))
    }
    else if (kind === 'raid' || kind === 'revenge_raid' || kind === 'landmark_capture' || kind === 'rally_attack') {
      const combatCount = sendUnits.swordsmen + sendUnits.archers + sendUnits.spearmen + sendUnits.priests + sendUnits.siege
      if (combatCount < 1) throw new RoomError('Assign at least 1 combat soldier to march.', 422)

      const isRally = kind === 'rally_attack'
      if (isRally) {
        const myTag = safeUserMeta(player.id).guildTag
        if (!myTag) throw new RoomError('Join or set a Guild [TAG] to sound a Guild Rally Horn.', 422)
        rallyId = `rally-${myTag}-${Date.now().toString(36)}`
        rallyClosesAt = new Date(now.getTime() + 300_000).toISOString()
        initialStatus = 'rallying'
      }

      if (kind === 'landmark_capture' || targetLandmarkId > 0) {
        const lm = (await db.unsafe('SELECT * FROM "world_landmarks" WHERE "id" = ? LIMIT 1', [targetLandmarkId]).execute() as unknown as RawLandmark[])[0]
        if (!lm) throw new RoomError('World Landmark not found.', 404)
        if (lm.owner_user_id === player.id) throw new RoomError('You already control this World Landmark.', 422)
        const myTag = safeUserMeta(player.id).guildTag
        if (myTag && lm.owner_guild_tag && lm.owner_guild_tag.toUpperCase() === myTag) {
          throw new RoomError('Cannot attack a landmark held by your own guild.', 422)
        }
        if (lm.shield_until && Date.parse(lm.shield_until) > now.getTime()) {
          throw new RoomError('This World Landmark is protected by a 4-hour capture shield.', 422)
        }
        if (lm.respawns_at && Date.parse(lm.respawns_at) > now.getTime()) {
          const mins = Math.max(1, Math.ceil((Date.parse(lm.respawns_at) - now.getTime()) / 60_000))
          throw new RoomError(`Ashen Camp is regrouping — available again in ~${mins}m.`, 422)
        }
        targetX = lm.world_x
        targetY = lm.world_y
        travelSec = Math.max(60, Math.round(marchTravelSeconds(worldDistance(src.world_x, src.world_y, targetX, targetY), 'landmark_capture', speedLv) / civTraits.marchSpeedMult))
        if (isRally) {
          travelSec += 300
          rallyNotify = { guildTag: myTag, targetName: lm.name }
        }
      }
      else {
        const isRevenge = kind === 'revenge_raid'
        // Resolve revenge targetKingdomId FIRST before loading defender (prevents wrong-target hijack!)
        if (isRevenge) {
          revengeForReportId = sanitizeFiniteInt(fields.revengeForReportId ?? 0, 0, 10_000_000)
          const rep = await db.unsafe(
            `SELECT "id", "attacker_kingdom_id", "revenge_expires_at", "revenge_used" FROM "raid_reports"
             WHERE "id" = ? AND "defender_user_id" = ? AND "kind" IN ('raid', 'rally_attack', 'live_siege') AND "revenge_expires_at" != '' LIMIT 1`,
            [revengeForReportId, player.id],
          ).execute() as unknown as { id: number, attacker_kingdom_id: number, revenge_expires_at: string, revenge_used: number }[]
          const expMs = rep[0] ? Date.parse(rep[0].revenge_expires_at) : Number.NaN
          if (!rep[0] || rep[0].revenge_used || !Number.isFinite(expMs) || expMs <= now.getTime()) {
            throw new RoomError('Revenge window has expired or was already used.', 422)
          }
          targetKingdomId = Number(rep[0].attacker_kingdom_id)
        }

        const def = (await db.unsafe('SELECT * FROM "kingdoms" WHERE "id" = ? LIMIT 1', [targetKingdomId]).execute() as unknown as RawKingdom[])[0]
        if (!def) throw new RoomError('Target empire not found.', 404)

        // Check active in-flight raids against ANY settlement of defender_user_id (prevents multi-colony simultaneous spam!)
        if (!isRevenge) {
          const inFlightSame = await db.unsafe(
            `SELECT m."id" FROM "world_marches" m
             JOIN "kingdoms" tk ON tk."id" = m."target_kingdom_id"
             WHERE m."user_id" = ? AND tk."user_id" = ? AND m."kind" IN ('raid', 'rally_attack') AND m."status" IN ('marching', 'rallying') LIMIT 1`,
            [player.id, def.user_id],
          ).execute() as unknown as { id: number }[]
          if (inFlightSame[0]) {
            throw new RoomError('You already have an active raid marching on this commander.', 409)
          }
        }

        // Mutual two-way Allied guild diplomacy grants raid immunity only once accepted by BOTH guilds!
        const atkTag = safeUserMeta(player.id).guildTag
        const defTag = safeUserMeta(def.user_id).guildTag
        if (atkTag && defTag && atkTag !== defTag) {
          const [ga, gb] = [atkTag, defTag].sort()
          const dipRows = await db.unsafe(
            'SELECT "stance", "accepted_at" FROM "guild_diplomacies" WHERE "guild_a" = ? AND "guild_b" = ? LIMIT 1',
            [ga, gb],
          ).execute() as unknown as { stance?: string, accepted_at?: string }[]
          if (dipRows[0]?.stance === 'allied' && dipRows[0]?.accepted_at) {
            throw new RoomError(`Cannot raid [${defTag}] while your guilds have an active Allied pact.`, 422)
          }
        }

        const lastPair = await db.unsafe(
          'SELECT "created_at" FROM "raid_reports" WHERE "attacker_user_id" = ? AND "defender_user_id" = ? AND "kind" IN (\'raid\', \'rally_attack\', \'live_siege\') ORDER BY "id" DESC LIMIT 1',
          [player.id, def.user_id],
        ).execute() as unknown as { created_at: string }[]
        const rivalWar = areRivalGuilds(atkTag, defTag)
        const effectiveLastRaidAt = rivalWar && lastPair[0]?.created_at && (now.getTime() - Date.parse(lastPair[0].created_at) >= 6 * 3_600_000)
          ? undefined
          : lastPair[0]?.created_at

        const elig = validateRaidEligibility({
          attackerUserId: player.id,
          attackerAge: src.age,
          attackerPeacefulMode: Boolean(src.peaceful_mode),
          defenderUserId: def.user_id,
          defenderAge: def.age,
          defenderPeacefulMode: Boolean(def.peaceful_mode),
          defenderNoviceShieldUntil: def.novice_shield_until,
          defenderPeaceShieldUntil: def.peace_shield_until,
          lastRaidByAttackerAt: effectiveLastRaidAt,
          isRevengeRaid: isRevenge,
          attackerGuildTag: atkTag,
          defenderGuildTag: defTag,
          now,
        })
        if (!elig.allowed) throw new RoomError(elig.reason || 'Raid not permitted.', 422)

        if (elig.dropsAttackerShield) {
          await db.unsafe('UPDATE "kingdoms" SET "peace_shield_until" = \'\', "novice_shield_until" = \'\' WHERE "id" = ?', [src.id]).execute()
        }
        if (isRevenge && revengeForReportId > 0) {
          await db.unsafe('UPDATE "raid_reports" SET "revenge_used" = 1 WHERE "id" = ?', [revengeForReportId]).execute()
        }

        targetX = def.world_x
        targetY = def.world_y
        travelSec = Math.max(60, Math.round(marchTravelSeconds(worldDistance(src.world_x, src.world_y, targetX, targetY), isRevenge ? 'revenge_raid' : 'raid', speedLv) / civTraits.marchSpeedMult))
        if (isRally) {
          travelSec += 300
          rallyNotify = { guildTag: atkTag, targetName: def.name }
        }
        raidNotify = { defenderUserId: def.user_id, kingdomName: def.name, minutes: Math.max(1, Math.ceil(travelSec / 60)) }
      }
    }
    else if (kind === 'reinforce' || kind === 'trade_caravan' || kind === 'naval_transfer') {
      const target = (await db.unsafe('SELECT * FROM "kingdoms" WHERE "id" = ? LIMIT 1', [targetKingdomId]).execute() as unknown as RawKingdom[])[0]
      if (!target) throw new RoomError('Target settlement not found.', 404)
      if (target.id === src.id) throw new RoomError('Choose a different settlement or ally colony.', 422)
      const myTag = safeUserMeta(player.id).guildTag
      const theirTag = safeUserMeta(target.user_id).guildTag
      let alliedGuilds = false
      if (myTag && theirTag && myTag !== theirTag) {
        const [ga, gb] = [myTag, theirTag].sort()
        const dip = await db.unsafe('SELECT "stance", "accepted_at" FROM "guild_diplomacies" WHERE "guild_a" = ? AND "guild_b" = ? LIMIT 1', [ga, gb]).execute() as unknown as { stance?: string, accepted_at?: string }[]
        alliedGuilds = dip[0]?.stance === 'allied' && Boolean(dip[0]?.accepted_at)
      }
      if (target.user_id !== player.id && (!myTag || (myTag !== theirTag && !alliedGuilds))) {
        throw new RoomError('Reinforcements and Shipments can only travel to your own colonies, [TAG] guildmates, or Allied guilds.', 422)
      }
      if (kind === 'reinforce') {
        const combatSent = sendUnits.swordsmen + sendUnits.archers + sendUnits.spearmen + sendUnits.priests + sendUnits.siege
        if (combatSent < 1) throw new RoomError('Commit at least 1 combat soldier to reinforce an ally.', 422)
        const existingAllies = await db.unsafe(
          'SELECT COUNT(*) AS cnt FROM "world_marches" WHERE "target_kingdom_id" = ? AND "kind" = \'reinforce\' AND "status" IN (\'marching\', \'stationed\')',
          [target.id],
        ).execute() as unknown as { cnt?: number }[]
        if (Number(existingAllies[0]?.cnt ?? 0) >= 6) {
          throw new RoomError('Target Capital already hosts the maximum 6 allied reinforcement columns.', 422)
        }
      }
      if (kind === 'trade_caravan' || kind === 'naval_transfer') {
        const isNaval = kind === 'naval_transfer'
        const reqBuilding = isNaval ? 'harbor' : 'marketplace'
        const bInst = rec.buildings.find(b => b.buildingType === reqBuilding && b.status === 'active')
        if (!bInst) throw new RoomError(isNaval ? 'Build a Harbor before dispatching Inter-Colony Cargo Ships.' : 'Build a Grand Marketplace before dispatching Trade Caravans.', 422)
        const adjMult = buildingAdjacencyMultiplier(bInst, rec.buildings).multiplier
        if (isNaval) {
          if (garrison.ships < 1) throw new RoomError('Build at least 1 Ship before sending a Naval Cargo Transfer.', 422)
          sendUnits.swordsmen = 0; sendUnits.archers = 0; sendUnits.spearmen = 0; sendUnits.priests = 0; sendUnits.siege = 0; sendUnits.donkeys = 0
          const shipsUsed = Math.max(1, Math.min(garrison.ships, sendUnits.ships || 1))
          sendUnits.ships = shipsUsed
          const allyBonus = alliedGuilds && target.user_id !== player.id ? 1.15 : 1
          const maxCargo = Math.round(shipsUsed * 400 * adjMult * allyBonus)
          const rawCargo = (fields.cargo && typeof fields.cargo === 'object' ? fields.cargo : {}) as Record<string, unknown>
          const sanitizedCargo: Partial<KingdomStock> = {}
          let totalCargo = 0
          for (const [gk, rawV] of Object.entries(rawCargo)) {
            if ((gk === 'relicShards' && target.user_id !== player.id) || !(gk in nextStock)) throw new RoomError(`Resource "${gk}" cannot be shipped by cargo fleet.`, 422)
            const num = Number(rawV)
            if (!Number.isFinite(num) || num < 0) throw new RoomError(`Cargo amount for ${gk} must be a positive number.`, 422)
            const cleanQty = Math.floor(num)
            if (cleanQty > 0) {
              sanitizedCargo[gk as KingdomGood] = cleanQty
              totalCargo += cleanQty
            }
          }
          if (totalCargo <= 0) throw new RoomError('Load at least 1 resource onto your Cargo Ship.', 422)
          if (totalCargo > maxCargo) throw new RoomError(`Shipment exceeds Cargo Ship capacity (${maxCargo}). Assign more Ships.`, 422)
          cargo = sanitizedCargo
          nextStock = assertAndDeductCost(nextStock, cargo)
        }
        else {
          if (garrison.donkeys < 1) throw new RoomError('Train at least 1 Donkey before sending a Trade Caravan.', 422)
          sendUnits.swordsmen = 0; sendUnits.archers = 0; sendUnits.spearmen = 0; sendUnits.priests = 0; sendUnits.siege = 0; sendUnits.ships = 0
          const donkeysUsed = Math.max(1, Math.min(garrison.donkeys, sendUnits.donkeys || 1))
          sendUnits.donkeys = donkeysUsed
          const allyBonus = alliedGuilds && target.user_id !== player.id ? 1.15 : 1
          const maxCargo = Math.round(donkeysUsed * 120 * adjMult * allyBonus)
          const rawCargo = (fields.cargo && typeof fields.cargo === 'object' ? fields.cargo : {}) as Record<string, unknown>
          const sanitizedCargo: Partial<KingdomStock> = {}
          let totalCargo = 0
          for (const [gk, rawV] of Object.entries(rawCargo)) {
            if ((gk === 'relicShards' && target.user_id !== player.id) || !(gk in nextStock)) throw new RoomError(`Resource "${gk}" cannot be sent via cross-account Trade Caravan.`, 422)
            const num = Number(rawV)
            if (!Number.isFinite(num) || num < 0) throw new RoomError(`Cargo amount for ${gk} must be a positive number.`, 422)
            const cleanQty = Math.floor(num)
            if (cleanQty > 0) {
              sanitizedCargo[gk as KingdomGood] = cleanQty
              totalCargo += cleanQty
            }
          }
          if (totalCargo <= 0) throw new RoomError('Load at least 1 resource onto your Trade Caravan.', 422)
          if (totalCargo > maxCargo) throw new RoomError(`Caravan exceeds Donkey capacity (${maxCargo}). Assign more Donkeys.`, 422)
          cargo = sanitizedCargo
          nextStock = assertAndDeductCost(nextStock, cargo)
        }
      }
      targetX = target.world_x
      targetY = target.world_y
      const fastCaravanMult = (kind === 'trade_caravan' || kind === 'naval_transfer') && isLiveOpsFlagActiveSync('liveops.fast_expeditions') ? 0.65 : 1
      travelSec = Math.max(45, Math.round((marchTravelSeconds(worldDistance(src.world_x, src.world_y, targetX, targetY), kind === 'naval_transfer' ? 'trade_caravan' : kind, speedLv) / civTraits.marchSpeedMult) * fastCaravanMult))
    }
    else {
      throw new RoomError('Unsupported march type.', 422)
    }

    // Deduct dispatched units from source garrison
    for (const key of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege', 'donkeys', 'ships'] as const) {
      garrison[key] = Math.max(0, garrison[key] - sendUnits[key])
    }
    arrivesAt = new Date(now.getTime() + travelSec * 1000).toISOString()
    const rawLiveToken = typeof fields.liveActivityToken === 'string' ? fields.liveActivityToken.trim().slice(0, 512) : ''
    const liveToken = rawLiveToken && /^[A-Za-z0-9._-]{16,512}$/.test(rawLiveToken) ? encryptPushField(rawLiveToken) : ''

    await db.unsafe(
      'UPDATE "kingdoms" SET "stock_json" = ?, "garrison_json" = ?, "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(nextStock), JSON.stringify(garrison), nowIso, src.id],
    ).execute()

    const inserted = await db.unsafe(
      `INSERT INTO "world_marches" ("user_id", "source_kingdom_id", "target_kingdom_id", "target_landmark_id", "target_x", "target_y", "kind", "route_id", "rally_id", "rally_closes_at", "stance", "units_json", "cargo_json", "blessing_id", "departs_at", "arrives_at", "status", "revenge_for_report_id", "live_activity_token", "created_at", "updated_at")
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING "id"`,
      [
        player.id,
        src.id,
        targetKingdomId,
        targetLandmarkId,
        targetX,
        targetY,
        kind,
        routeId,
        rallyId,
        rallyClosesAt,
        stance,
        JSON.stringify(sendUnits),
        JSON.stringify(cargo),
        src.active_blessing,
        nowIso,
        arrivesAt,
        initialStatus,
        revengeForReportId,
        liveToken,
        nowIso,
        nowIso,
      ],
    ).execute() as unknown as { id: number }[]
    marchId = Number(inserted[0]?.id ?? 0)
    // Award onboarding steps AFTER final stock write so rewards are never overwritten
    if (kind === 'naval_expedition') await awardOnboardingStep(src, 'deed-8-harbor')
    else if (kind === 'scout') await awardOnboardingStep(src, 'deed-5-scout')
  })

  const outgoingRaidNotify = raidNotify as { defenderUserId: number, kingdomName: string, minutes: number } | null
  if (outgoingRaidNotify) {
    dispatch('kingdom:raid-incoming', {
      defenderUserId: outgoingRaidNotify.defenderUserId,
      attackerUserId: player.id,
      attackerName: player.name,
      kingdomName: outgoingRaidNotify.kingdomName,
      marchId,
      minutes: outgoingRaidNotify.minutes,
      arrivesAt,
    })
  }
  const outgoingRally = rallyNotify as { guildTag: string, targetName: string } | null
  if (outgoingRally && outgoingRally.guildTag) {
    try {
      const members = await db.unsafe('SELECT "user_id" FROM "player_profiles" WHERE UPPER(TRIM("guild_tag")) = ?', [outgoingRally.guildTag]).execute() as unknown as { user_id: number }[]
      dispatch('guild:rally-forming', {
        guildTag: outgoingRally.guildTag,
        leaderUserId: player.id,
        leaderName: player.name,
        targetName: outgoingRally.targetName,
        marchId,
        memberUserIds: members.map(m => Number(m.user_id)),
      })
      postGuildSystemBanner(outgoingRally.guildTag, `📯 ${player.name} sounded the War Horn! Guild Rally #${marchId} forming against ${outgoingRally.targetName} (5m window).`)
    }
    catch { /* non-blocking */ }
  }

  scheduleDelayedKingdomJob('ResolveMarchJob', {
    marchId,
    expectedArrivesAt: arrivesAt,
  }, travelSec)

  return { marchId, arrivesAt, travelSeconds: travelSec, state: await getKingdomStateFor(player) }
}

/** Resolves a single arriving WorldMarch inside a deadlock-safe ascending-ID transaction. */
export async function resolveWorldMarch(marchId: number, now: Date = new Date()): Promise<{ resolved: boolean, reportId?: number }> {
  ensureKingdomTables()
  const nowIso = now.toISOString()
  const rows = await db.unsafe('SELECT * FROM "world_marches" WHERE "id" = ? LIMIT 1', [marchId]).execute() as unknown as RawMarch[]
  const m = rows?.[0]
  if (!m || !['marching', 'returning', 'rallying'].includes(m.status)) return { resolved: false }
  if (Date.parse(m.arrives_at) > now.getTime()) return { resolved: false }

  let createdReportId = 0
  let raidEvent: {
    reportId: number
    attackerUserId: number
    defenderUserId: number
    attackerName: string
    defenderName: string
    winner: 'attacker' | 'defender'
    summary: string
  } | null = null
  const liveTokenToEnd = m.live_activity_token

  let postCommitTasks: Array<() => Promise<void>> = []

  await transaction(async () => {
    const freshRows = await db.unsafe('SELECT * FROM "world_marches" WHERE "id" = ? LIMIT 1', [marchId]).execute() as unknown as RawMarch[]
    const fresh = freshRows?.[0]
    if (!fresh || !['marching', 'returning', 'rallying'].includes(fresh.status)) return
    const claim = await db.unsafe(
      'UPDATE "world_marches" SET "updated_at" = ? WHERE "id" = ? AND "status" = ? AND "arrives_at" <= ?',
      [nowIso, marchId, fresh.status, nowIso],
    ).execute()
    if (mutationCount(claim) === 0) return

    const units = parseGarrison(fresh.units_json)
    const cargo = parseJson<Partial<KingdomStock>>(fresh.cargo_json, {})
    const srcRows = await db.unsafe('SELECT * FROM "kingdoms" WHERE "id" = ? LIMIT 1', [fresh.source_kingdom_id]).execute() as unknown as RawKingdom[]
    const src = srcRows?.[0]
    if (!src) {
      await db.unsafe('UPDATE "world_marches" SET "status" = \'resolved\', "updated_at" = ? WHERE "id" = ?', [nowIso, marchId]).execute()
      return
    }

    // 1. Returning march: deposit survivors & loot into source Capital (preserving exactStock fractions!)
    if (fresh.status === 'returning' || fresh.kind === 'return') {
      const rec = await reconcileKingdomNow(src.id, now)
      const g = parseGarrison(rec.kingdom.garrison_json)
      for (const k of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege', 'donkeys', 'ships'] as const) g[k] += units[k]
      const stock = { ...rec.sim.exactStock }
      for (const [gk, gv] of Object.entries(cargo)) {
        if (gv && gk in stock) stock[gk as KingdomGood] += Math.round(gv)
      }
      await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "garrison_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(stock), JSON.stringify(g), nowIso, src.id]).execute()
      await db.unsafe('UPDATE "world_marches" SET "status" = \'resolved\', "updated_at" = ? WHERE "id" = ?', [nowIso, marchId]).execute()
      return
    }

    // 2. Naval Expedition arrival (preserving exactStock fractions!)
    if (fresh.kind === 'naval_expedition') {
      const route = EXPEDITION_ROUTES.find(r => r.id === fresh.route_id) ?? EXPEDITION_ROUTES[0]!
      const rec = await reconcileKingdomNow(src.id, now)
      const stock = { ...rec.sim.exactStock }
      for (const [gk, gv] of Object.entries(route.baseRewards)) {
        if (gv && gk in stock) stock[gk as KingdomGood] += gv
      }
      const g = parseGarrison(rec.kingdom.garrison_json)
      g.ships += units.ships
      await db.unsafe(
        'UPDATE "kingdoms" SET "stock_json" = ?, "garrison_json" = ?, "haste_minutes_bank" = "haste_minutes_bank" + ?, "updated_at" = ? WHERE "id" = ?',
        [JSON.stringify(stock), JSON.stringify(g), route.hasteMinutesReward, nowIso, src.id],
      ).execute()
      await db.unsafe('UPDATE "world_marches" SET "status" = \'resolved\', "updated_at" = ? WHERE "id" = ?', [nowIso, marchId]).execute()
      awardSeasonRenown(src.user_id, route.renownReward, `expedition:${route.id}`)
      incrementWeeklyDecreeStep(src.user_id, 'raids_or_expeditions', 1)
      const routeName = route.name
      const hasteMins = route.hasteMinutesReward
      const srcUserId = src.user_id
      const srcName = src.name
      postCommitTasks.push(async () => {
        await syncContractProgress({ id: srcUserId, name: safeUserMeta(srcUserId).name }, { kingdomExpeditionsCompleted: 1 }, undefined, { trustedServer: true })
        ensureEngagementBroadcastHub()
        await useDatabase().send({
          userId: srcUserId,
          type: 'kingdom.fleet_returned',
          data: { title: `${routeName} docked in ${srcName}!`, body: `Collected fresh cargo + ${hasteMins}m Builder Haste.`, url: '/kingdom?tab=war' },
          idempotencyKey: `fleet-done:${marchId}`,
        })
      })
      return
    }

    // 3. Reinforce, Trade Caravan, or Inter-Colony Naval Transfer arrival
    if (fresh.kind === 'reinforce' && fresh.target_kingdom_id > 0) {
      await db.unsafe('UPDATE "world_marches" SET "status" = \'stationed\', "updated_at" = ? WHERE "id" = ?', [nowIso, marchId]).execute()
      return
    }
    if ((fresh.kind === 'trade_caravan' || fresh.kind === 'naval_transfer') && fresh.target_kingdom_id > 0) {
      const targetRec = await reconcileKingdomNow(fresh.target_kingdom_id, now)
      const stock = { ...targetRec.sim.exactStock }
      const overflowCargo: Partial<KingdomStock> = {}
      for (const [gk, gv] of Object.entries(cargo)) {
        const cleanAdd = Math.round(Number(gv))
        if (Number.isFinite(cleanAdd) && cleanAdd > 0 && gk in stock) {
          const cap = storageCapForGood(targetRec.sim.storageCap, gk as KingdomGood)
          const headroom = Math.max(0, Math.floor(cap - stock[gk as KingdomGood]))
          const delivered = Math.min(cleanAdd, headroom)
          const overflow = cleanAdd - delivered
          if (delivered > 0) stock[gk as KingdomGood] += delivered
          if (overflow > 0) overflowCargo[gk as KingdomGood] = overflow
        }
      }
      await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(stock), nowIso, fresh.target_kingdom_id]).execute()
      const returnSec = Math.max(30, Math.round(marchTravelSeconds(worldDistance(src.world_x, src.world_y, targetRec.kingdom.world_x, targetRec.kingdom.world_y), 'return', 0) * 0.5))
      const returnArrivesAt = new Date(now.getTime() + returnSec * 1000).toISOString()
      await db.unsafe(
        'UPDATE "world_marches" SET "status" = \'returning\', "kind" = \'return\', "cargo_json" = ?, "departs_at" = ?, "arrives_at" = ?, "updated_at" = ? WHERE "id" = ?',
        [JSON.stringify(overflowCargo), nowIso, returnArrivesAt, nowIso, marchId],
      ).execute()
      const srcUid = src.user_id
      const isCaravan = fresh.kind === 'trade_caravan'
      postCommitTasks.push(async () => {
        scheduleDelayedKingdomJob('ResolveMarchJob', { marchId, expectedArrivesAt: returnArrivesAt }, returnSec)
        if (isCaravan) {
          await syncContractProgress({ id: srcUid, name: safeUserMeta(srcUid).name }, { kingdomExpeditionsCompleted: 1 }, undefined, { trustedServer: true })
        }
      })
      return
    }

    // 4. Scout arrival with Watchtower/Dragon's Fog counter-play & structured scout_intel_json (FIX: column is read_by_defender!)
    if (fresh.kind === 'scout') {
      const atkMeta = safeUserMeta(src.user_id)
      const srcRec = await reconcileKingdomNow(src.id, now)
      let defName = 'Frontier Camp'
      let rounds: Array<Record<string, unknown>> = []
      let lootPreview: Partial<KingdomStock> = {}
      let scoutIntel: Record<string, unknown> = {}
      if (fresh.target_kingdom_id > 0) {
        const defRec = await reconcileKingdomNow(fresh.target_kingdom_id, now)
        defName = defRec.kingdom.name
        const wtLevels = defRec.buildings.filter(b => b.buildingType === 'watchtower' && b.status === 'active').reduce((s, b) => s + b.level, 0)
        const counter = evaluateScoutCounterplay({
          watchtowerLevels: wtLevels,
          defenderBlessing: defRec.kingdom.active_blessing as TempleBlessingId,
          attackerSpeedTech: srcRec.techLevels['cartography-sails'] ?? 0,
          seed: marchId * 97 + defRec.kingdom.id,
        })
        const rawGarrison = parseGarrison(defRec.kingdom.garrison_json)
        if (counter.outcome === 'intercepted') {
          scoutIntel = { targetType: 'kingdom', targetId: defRec.kingdom.id, intercepted: true, powerScore: defRec.kingdom.power_score }
          rounds = [{ round: 1, phase: 'scout', summary: `Scout intercepted by ${defName}'s Watchtowers! No garrison details recovered.` }]
        }
        else if (counter.outcome === 'obscured') {
          const totalDef = rawGarrison.swordsmen + rawGarrison.archers + rawGarrison.spearmen + rawGarrison.priests + rawGarrison.siege
          const band = totalDef < 10 ? '< 10' : totalDef < 25 ? '10–25' : totalDef < 50 ? '25–50' : '50+'
          lootPreview = { planks: defRec.sim.nextStock.planks, stone: defRec.sim.nextStock.stone, gold: defRec.sim.nextStock.gold }
          scoutIntel = { targetType: 'kingdom', targetId: defRec.kingdom.id, obscured: true, powerScore: defRec.kingdom.power_score, vaultFloor: defRec.sim.vaultFloorPerGood, estimatedGarrisonBand: band }
          rounds = [{ round: 1, phase: 'scout', summary: `Partial intel on ${defName} (Watchtower fog): Power ${defRec.kingdom.power_score}, Vault Floor ${defRec.sim.vaultFloorPerGood}, Est. Garrison ${band} warriors.` }]
        }
        else {
          lootPreview = defRec.sim.nextStock
          scoutIntel = { targetType: 'kingdom', targetId: defRec.kingdom.id, powerScore: defRec.kingdom.power_score, vaultFloor: defRec.sim.vaultFloorPerGood, garrison: rawGarrison, age: defRec.kingdom.age }
          rounds = [{ round: 1, phase: 'scout', summary: `Clean scout report on ${defName}: Power ${defRec.kingdom.power_score}, Vault Floor ${defRec.sim.vaultFloorPerGood}, ${rawGarrison.swordsmen} Swords / ${rawGarrison.archers} Archers / ${rawGarrison.spearmen} Spears.` }]
        }
        if (wtLevels > 0 && defRec.kingdom.user_id !== src.user_id) {
          const defUid = defRec.kingdom.user_id
          const defKName = defRec.kingdom.name
          const atkName = atkMeta.name
          postCommitTasks.push(async () => {
            const locRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [defUid]).execute() as unknown as { locale?: string }[]
            const locale = locRows[0]?.locale === 'de' ? 'de' : 'en'
            const rendered = engagementTemplates.render('kingdom_scout_spotted', { attackerName: atkName, kingdomName: defKName }, locale)
            ensureEngagementBroadcastHub()
            await useDatabase().send({
              userId: defUid,
              type: 'kingdom.scout_spotted',
              data: { title: rendered.subject, body: rendered.body, url: '/kingdom?tab=war' },
              idempotencyKey: `scout-spotted:${marchId}`,
            })
          })
        }
      }
      else if (fresh.target_landmark_id > 0) {
        const lm = (await db.unsafe('SELECT * FROM "world_landmarks" WHERE "id" = ? LIMIT 1', [fresh.target_landmark_id]).execute() as unknown as RawLandmark[])[0]
        if (lm) {
          defName = lm.name
          const lmGarrison = parseGarrison(lm.garrison_json)
          scoutIntel = { targetType: 'landmark', targetId: lm.id, tier: lm.tier, yieldGood: lm.yield_good, yieldPerHour: lm.yield_per_hour, garrison: lmGarrison }
          rounds = [{ round: 1, phase: 'scout', summary: `Scouted ${lm.name} (Tier ${lm.tier}): Yield +${lm.yield_per_hour} ${lm.yield_good}/hr, ${lmGarrison.swordsmen} Swords / ${lmGarrison.archers} Archers.` }]
        }
      }
      await db.unsafe(
        `INSERT INTO "raid_reports" ("march_id", "kind", "attacker_user_id", "defender_user_id", "attacker_kingdom_id", "defender_kingdom_id", "target_landmark_id", "attacker_name", "defender_name", "winner", "seed", "rounds_json", "loot_json", "scout_intel_json", "read_by_defender", "created_at", "updated_at")
         VALUES (?, 'scout', ?, 0, ?, ?, ?, ?, ?, 'attacker', ?, ?, ?, ?, 1, ?, ?)`,
        [marchId, src.user_id, src.id, fresh.target_kingdom_id, fresh.target_landmark_id, atkMeta.name, defName, marchId * 31, JSON.stringify(rounds), JSON.stringify(lootPreview), JSON.stringify(scoutIntel), nowIso, nowIso],
      ).execute()
      await db.unsafe('UPDATE "world_marches" SET "status" = \'resolved\', "updated_at" = ? WHERE "id" = ?', [nowIso, marchId]).execute()
      const scoutUid = src.user_id
      const scoutNm = atkMeta.name
      postCommitTasks.push(async () => {
        const cntRows = await db.unsafe('SELECT COUNT(*) AS cnt FROM "raid_reports" WHERE "attacker_user_id" = ? AND "kind" = \'scout\'', [scoutUid]).execute() as unknown as { cnt?: number }[]
        if (Number(cntRows[0]?.cnt ?? 0) >= 5) {
          await syncPlayerDeeds({ id: scoutUid, name: scoutNm }, { 'master-scout': nowIso }, 'empire', { trustedServer: true })
        }
      })
      return
    }

    // 5. Landmark / PvE Ashen Camp Raid
    if (fresh.kind === 'landmark_capture' || fresh.target_landmark_id > 0) {
      const lm = (await db.unsafe('SELECT * FROM "world_landmarks" WHERE "id" = ? LIMIT 1', [fresh.target_landmark_id]).execute() as unknown as RawLandmark[])[0]
      const srcRec = await reconcileKingdomNow(src.id, now)
      if (!lm) {
        await db.unsafe('UPDATE "world_marches" SET "status" = \'resolved\', "updated_at" = ? WHERE "id" = ?', [nowIso, marchId]).execute()
        return
      }
      const lmStock: KingdomStock = { ...EMPTY_STOCK(), planks: 220 * lm.tier, stone: 180 * lm.tier, gold: 18 * lm.tier, iron: 60 * lm.tier }
      const marchStance = String((fresh as unknown as { stance?: string }).stance || 'balanced') as RaidStance
      const result = resolveSettlersRaid({
        seed: lm.seed + marchId,
        attacker: {
          civilization: src.civilization as Race,
          units,
          goldBars: srcRec.sim.nextStock.gold,
          steelTechLevel: srcRec.techLevels['tempered-steel'] ?? 0,
          siegeTechLevel: srcRec.techLevels['eternal-warfare'] ?? 0,
          wonderLevel: srcRec.buildings.find(b => b.buildingType === 'great-wonder' && b.status === 'active')?.level ?? 0,
          blessing: fresh.blessing_id as TempleBlessingId,
          stance: marchStance,
        },
        defender: {
          units: parseGarrison(lm.garrison_json),
          goldBars: lm.tier * 4,
          watchtowerLevels: lm.kind === 'ancient_tower' ? 2 : 1,
          healerTentLevel: 0,
        },
        defenderStock: lmStock,
        defenderVaultFloor: 0,
        attackerAge: src.age,
        defenderAge: Math.min(5, lm.tier),
        isPvE: lm.owner_user_id === 0,
      })

      const atkMeta = safeUserMeta(src.user_id)
      const lootWithRelics: Partial<KingdomStock> = { ...result.loot }
      if (result.winner === 'attacker') {
        if (result.warSpoils.relicShards > 0) {
          lootWithRelics.relicShards = (lootWithRelics.relicShards ?? 0) + result.warSpoils.relicShards
        }
        if (lm.kind === 'barbarian_camp') {
          // Enforce 3-hour camp respawn cooldown (closes infinite PvE farming exploit!)
          const respawnAt = new Date(now.getTime() + 3 * 3_600_000).toISOString()
          await db.unsafe('UPDATE "world_landmarks" SET "respawns_at" = ?, "updated_at" = ? WHERE "id" = ?', [respawnAt, nowIso, lm.id]).execute()
        }
        else {
          const prevOwnerUid = Number(lm.owner_user_id || 0)
          const lmShieldUntil = new Date(now.getTime() + 4 * 3_600_000).toISOString()
          await db.unsafe(
            'UPDATE "world_landmarks" SET "owner_user_id" = ?, "owner_kingdom_id" = ?, "owner_guild_tag" = ?, "shield_until" = ?, "updated_at" = ? WHERE "id" = ?',
            [src.user_id, src.id, atkMeta.guildTag, lmShieldUntil, nowIso, lm.id],
          ).execute()
          if (lm.kind === 'regional_monument' || lm.kind === 'world_wonder') {
            await db.unsafe(
              'UPDATE "world_regions" SET "monument_owner_guild_tag" = ?, "monument_captured_at" = ?, "updated_at" = ? WHERE "id" = ?',
              [atkMeta.guildTag, nowIso, nowIso, lm.region_id],
            ).execute()
          }
          if (prevOwnerUid > 0 && prevOwnerUid !== src.user_id) {
            const lmName = lm.name
            const atkNm = atkMeta.name
            postCommitTasks.push(async () => {
              ensureEngagementBroadcastHub()
              await useDatabase().send({
                userId: prevOwnerUid,
                type: 'kingdom.landmark_lost',
                data: { title: `${atkNm} captured ${lmName}!`, body: 'Your World Landmark fell on the Frontier. Rally your legion once its 4h shield drops.', url: '/kingdom?tab=world' },
                idempotencyKey: `landmark-lost:${marchId}`,
              })
            })
          }
        }
        await db.unsafe('UPDATE "kingdoms" SET "raids_won" = "raids_won" + 1, "honor_points" = "honor_points" + ?, "updated_at" = ? WHERE "id" = ?', [result.honorDeltaAttacker, nowIso, src.id]).execute()
        await awardOnboardingStep(src, 'deed-6-first-raid')
        void recordRetentionMilestone(src.user_id, 'first_raid', { marchId })
        awardSeasonRenown(src.user_id, result.warSpoils.renown || 20, 'landmark-raid')
        incrementCommunityGoal('raids_won', 1)
        incrementWeeklyDecreeStep(src.user_id, 'raids_or_expeditions', 1)
        const atkUid = src.user_id
        const atkNm = atkMeta.name
        const lmKind = lm.kind
        const lmRegionId = lm.region_id
        postCommitTasks.push(async () => {
          await syncContractProgress({ id: atkUid, name: atkNm }, { kingdomRaidsCompleted: 1 }, undefined, { trustedServer: true })
          const deeds: Record<string, string> = { 'first-raid-victory': nowIso }
          if (lmKind !== 'barbarian_camp') deeds['oasis-lord'] = nowIso
          await syncPlayerDeeds({ id: atkUid, name: atkNm }, deeds, 'empire', { trustedServer: true })
          if (atkMeta.guildTag) {
            addGuildWeeklyCampaignPoints(atkMeta.guildTag, 40, now)
            if (lmKind === 'regional_monument' || lmKind === 'world_wonder') {
              postGuildSystemBanner(atkMeta.guildTag, `🏛 ${atkNm} captured ${lm.name} (+40 Guild War pts)!`)
            }
          }
          await flushRegionCache(lmRegionId)
        })
      }

      await db.unsafe(
        `INSERT INTO "raid_reports" ("march_id", "kind", "attacker_user_id", "defender_user_id", "attacker_kingdom_id", "defender_kingdom_id", "target_landmark_id", "attacker_name", "defender_name", "winner", "seed", "rounds_json", "loot_json", "attacker_losses_json", "defender_losses_json", "defender_wounded_json", "honor_delta", "created_at", "updated_at")
         VALUES (?, 'landmark_capture', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          marchId, src.user_id, lm.owner_user_id, src.id, lm.owner_kingdom_id, lm.id, atkMeta.name, lm.name,
          result.winner, lm.seed + marchId, JSON.stringify(result.rounds), JSON.stringify(lootWithRelics),
          JSON.stringify(result.attackerLosses), JSON.stringify(result.defenderLosses), JSON.stringify(result.defenderWounded),
          result.honorDeltaAttacker, nowIso, nowIso,
        ],
      ).execute()

      const returnSec = Math.max(30, Math.round(marchTravelSeconds(worldDistance(src.world_x, src.world_y, lm.world_x, lm.world_y), 'return', srcRec.techLevels['cartography-sails'] ?? 0) * 0.5))
      const scheduledReturns = await splitAndReturnRallyMarch({
        marchId,
        fresh,
        survivors: result.attackerSurvivors,
        committedTotalUnits: units,
        loot: lootWithRelics,
        targetKingdomId: 0,
        targetX: lm.world_x,
        targetY: lm.world_y,
        returnSec,
        now,
      })
      postCommitTasks.push(async () => {
        for (const r of scheduledReturns) scheduleDelayedKingdomJob('ResolveMarchJob', { marchId: r.marchId, expectedArrivesAt: r.arrivesAt }, r.delaySec)
      })
      return
    }

    // 6. Player-vs-Player Raid / Revenge Raid / Coordinated Guild Rally (deadlock-safe ascending ID reconciliation)
    if (fresh.target_kingdom_id > 0) {
      const orderedIds = [src.id, fresh.target_kingdom_id].sort((a, b) => a - b)
      const recs = new Map<number, Awaited<ReturnType<typeof reconcileKingdomNow>>>()
      for (const id of orderedIds) recs.set(id, await reconcileKingdomNow(id, now))
      const srcRec = recs.get(src.id)!
      const defRec = recs.get(fresh.target_kingdom_id)!
      const def = defRec.kingdom

      // Re-verify Peace Shield, Novice Shield, and Peaceful Mode at impact (unless Revenge Raid!)
      const isRevenge = fresh.kind === 'revenge_raid'
      const shieldedAtImpact = Boolean(def.peaceful_mode)
        || (Boolean(def.novice_shield_until) && Date.parse(def.novice_shield_until) > now.getTime())
        || (!isRevenge && Boolean(def.peace_shield_until) && Date.parse(def.peace_shield_until) > now.getTime())

      if (shieldedAtImpact) {
        const returnSec = Math.max(30, Math.round(marchTravelSeconds(worldDistance(src.world_x, src.world_y, def.world_x, def.world_y), 'return', srcRec.techLevels['cartography-sails'] ?? 0) * 0.5))
        const scheduledReturns = await splitAndReturnRallyMarch({
          marchId,
          fresh,
          survivors: units,
          committedTotalUnits: units,
          loot: {},
          targetKingdomId: def.id,
          targetX: def.world_x,
          targetY: def.world_y,
          returnSec,
          now,
        })
        const atkUid = src.user_id
        const defName = def.name
        postCommitTasks.push(async () => {
          for (const r of scheduledReturns) scheduleDelayedKingdomJob('ResolveMarchJob', { marchId: r.marchId, expectedArrivesAt: r.arrivesAt }, r.delaySec)
          ensureEngagementBroadcastHub()
          await useDatabase().send({
            userId: atkUid,
            type: 'kingdom.raid_bounced',
            data: { title: `${defName} raised a Peace Shield`, body: 'Your raiding column turned back peacefully with zero casualties.', url: '/kingdom?tab=war' },
            idempotencyKey: `raid-bounced:${marchId}`,
          })
        })
        return
      }

      // Include stationed allied guild reinforcements (and apply proportional casualties to them after battle!)
      const allyRows = await db.unsafe(
        'SELECT "id", "user_id", "source_kingdom_id", "units_json" FROM "world_marches" WHERE "target_kingdom_id" = ? AND "status" = \'stationed\' AND "kind" = \'reinforce\'',
        [def.id],
      ).execute() as unknown as { id: number, user_id: number, source_kingdom_id: number, units_json: string }[]
      const reinforcements = EMPTY_GARRISON()
      for (const ally of allyRows) {
        const u = parseGarrison(ally.units_json)
        for (const k of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege'] as const) reinforcements[k] += u[k]
      }

      const activeWatchtowers = defRec.buildings.filter(b => b.buildingType === 'watchtower' && b.status === 'active')
      const watchtowerLevels = activeWatchtowers.reduce((s, b) => {
        const damaged = b.damagedUntil && Date.parse(b.damagedUntil) > now.getTime()
        return s + (damaged ? b.level * 0.5 : b.level)
      }, 0)
      const watchtowerAdjBonus = activeWatchtowers.reduce((m, b) => Math.max(m, buildingAdjacencyMultiplier(b, defRec.buildings).multiplier - 1), 0)
      const castleB = defRec.buildings.find(b => b.buildingType === 'castle' && b.status === 'active')
      const castleLevel = castleB?.level ?? 0
      const castleAdjBonus = castleB ? buildingAdjacencyMultiplier(castleB, defRec.buildings).multiplier - 1 : 0
      const defBarracksB = defRec.buildings.find(b => b.buildingType === 'barracks' && b.status === 'active')
      const atkBarracksB = srcRec.buildings.find(b => b.buildingType === 'barracks' && b.status === 'active')
      const healerTentLevel = defRec.buildings.filter(b => b.buildingType === 'healer-tent' && b.status === 'active').reduce((s, b) => s + b.level, 0)
      const defWonderLevel = defRec.buildings.find(b => b.buildingType === 'great-wonder' && b.status === 'active')?.level ?? 0
      const atkWonderLevel = srcRec.buildings.find(b => b.buildingType === 'great-wonder' && b.status === 'active')?.level ?? 0
      const atkVetRank = Number((src as unknown as { veteran_rank?: number }).veteran_rank ?? 1)
      const defVetRank = Number((def as unknown as { veteran_rank?: number }).veteran_rank ?? 1)

      const marchStance = String((fresh as unknown as { stance?: string }).stance || 'balanced') as RaidStance
      const result = resolveSettlersRaid({
        seed: marchId * 7919 + def.id,
        attacker: {
          civilization: src.civilization as Race,
          units,
          goldBars: srcRec.sim.nextStock.gold,
          steelTechLevel: srcRec.techLevels['tempered-steel'] ?? 0,
          siegeTechLevel: srcRec.techLevels['eternal-warfare'] ?? 0,
          wonderLevel: atkWonderLevel,
          barracksAdjBonus: atkBarracksB ? buildingAdjacencyMultiplier(atkBarracksB, srcRec.buildings).multiplier - 1 : 0,
          veteranRank: atkVetRank,
          blessing: fresh.blessing_id as TempleBlessingId,
          stance: marchStance,
        },
        defender: {
          civilization: def.civilization as Race,
          units: parseGarrison(def.garrison_json),
          reinforcements,
          goldBars: defRec.sim.nextStock.gold,
          steelTechLevel: defRec.techLevels['tempered-steel'] ?? 0,
          healerTechLevel: defRec.techLevels['field-healers'] ?? 0,
          aegisTechLevel: defRec.techLevels['aegis-wards'] ?? 0,
          healerTentLevel,
          watchtowerLevels,
          castleLevel,
          wonderLevel: defWonderLevel,
          watchtowerAdjBonus,
          castleAdjBonus,
          barracksAdjBonus: defBarracksB ? buildingAdjacencyMultiplier(defBarracksB, defRec.buildings).multiplier - 1 : 0,
          veteranRank: defVetRank,
          blessing: def.active_blessing as TempleBlessingId,
        },
        defenderStock: defRec.sim.nextStock,
        defenderVaultFloor: defRec.sim.vaultFloorPerGood,
        defenderVaultRatio: defRec.sim.vaultProtectedRatio,
        attackerAge: src.age,
        defenderAge: def.age,
        isPvE: false,
      })

      if (result.towerBreached && activeWatchtowers[0]) {
        const breachUntil = new Date(now.getTime() + 2 * 3_600_000).toISOString()
        await db.unsafe('UPDATE "kingdom_buildings" SET "damaged_until" = ?, "updated_at" = ? WHERE "id" = ?', [breachUntil, nowIso, activeWatchtowers[0].id]).execute()
      }

      // Apply proportional casualties to stationed allied reinforcement marches (closes immortal reinforcement exploit!)
      for (const ally of allyRows) {
        const allyUnits = parseGarrison(ally.units_json)
        let survivingTotal = 0
        for (const k of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege'] as const) {
          const loss = Math.min(allyUnits[k], Math.round(allyUnits[k] * result.reinforcementLossRatio))
          allyUnits[k] = Math.max(0, allyUnits[k] - loss)
          survivingTotal += allyUnits[k]
        }
        if (survivingTotal <= 0) {
          await db.unsafe('UPDATE "world_marches" SET "status" = \'resolved\', "units_json" = \'{}\', "updated_at" = ? WHERE "id" = ?', [nowIso, ally.id]).execute()
        }
        else {
          await db.unsafe('UPDATE "world_marches" SET "units_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(allyUnits), nowIso, ally.id]).execute()
        }
      }

      // Apply defender losses, wounded recovery queue, loot deduction, and automatic 12h Peace Shield on defeat!
      const nextDefStock = { ...defRec.sim.exactStock }
      for (const [gk, gv] of Object.entries(result.loot)) {
        if (gv && gk in nextDefStock) nextDefStock[gk as KingdomGood] = Math.max(0, nextDefStock[gk as KingdomGood] - gv)
      }
      const nextDefWounded = parseGarrison(def.wounded_json)
      for (const k of ['swordsmen', 'archers', 'spearmen', 'priests'] as const) nextDefWounded[k] += result.defenderWounded[k]
      const shieldUntil = result.grantPeaceShieldHours > 0
        ? new Date(now.getTime() + result.grantPeaceShieldHours * 3_600_000).toISOString()
        : def.peace_shield_until
      const revengeExpires = new Date(now.getTime() + 48 * 3_600_000).toISOString()

      await db.unsafe(
        `UPDATE "kingdoms"
         SET "stock_json" = ?, "garrison_json" = ?, "wounded_json" = ?, "peace_shield_until" = ?,
             "honor_points" = MAX(0, "honor_points" + ?),
             "raids_defended" = "raids_defended" + ?, "updated_at" = ?
         WHERE "id" = ?`,
        [
          JSON.stringify(nextDefStock),
          JSON.stringify(result.defenderSurvivors),
          JSON.stringify(nextDefWounded),
          shieldUntil,
          result.honorDeltaDefender,
          result.winner === 'defender' ? 1 : 0,
          nowIso,
          def.id,
        ],
      ).execute()

      await db.unsafe(
        'UPDATE "kingdoms" SET "honor_points" = MAX(0, "honor_points" + ?), "raids_won" = "raids_won" + ?, "updated_at" = ? WHERE "id" = ?',
        [result.honorDeltaAttacker, result.winner === 'attacker' ? 1 : 0, nowIso, src.id],
      ).execute()

      const lootWithSpoils: Partial<KingdomStock> = { ...result.loot }
      if (result.winner === 'attacker' && result.warSpoils.relicShards > 0) {
        lootWithSpoils.relicShards = (lootWithSpoils.relicShards ?? 0) + result.warSpoils.relicShards
      }

      const atkMeta = safeUserMeta(src.user_id)
      const defMeta = safeUserMeta(def.user_id)
      const repRows = await db.unsafe(
        `INSERT INTO "raid_reports" ("march_id", "kind", "attacker_user_id", "defender_user_id", "attacker_kingdom_id", "defender_kingdom_id", "attacker_name", "defender_name", "winner", "seed", "rounds_json", "loot_json", "attacker_losses_json", "defender_losses_json", "defender_wounded_json", "honor_delta", "shield_granted_until", "revenge_expires_at", "attacker_kampfkraft", "defender_kampfkraft", "created_at", "updated_at")
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING "id"`,
        [
          marchId, fresh.kind, src.user_id, def.user_id, src.id, def.id, atkMeta.name, defMeta.name,
          result.winner, marchId * 7919 + def.id, JSON.stringify(result.rounds), JSON.stringify(result.loot),
          JSON.stringify(result.attackerLosses), JSON.stringify(result.defenderLosses), JSON.stringify(result.defenderWounded),
          result.honorDeltaAttacker, shieldUntil, revengeExpires, result.attackerKampfkraftPct, result.defenderKampfkraftPct, nowIso, nowIso,
        ],
      ).execute() as unknown as { id: number }[]
      createdReportId = Number(repRows[0]?.id ?? 0)

      const returnSec = Math.max(45, marchTravelSeconds(worldDistance(src.world_x, src.world_y, def.world_x, def.world_y), 'return', srcRec.techLevels['cartography-sails'] ?? 0))
      const scheduledReturns = await splitAndReturnRallyMarch({
        marchId,
        fresh,
        survivors: result.attackerSurvivors,
        committedTotalUnits: units,
        loot: lootWithSpoils,
        targetKingdomId: def.id,
        targetX: def.world_x,
        targetY: def.world_y,
        returnSec,
        now,
      })
      const defRegionId = def.region_id
      postCommitTasks.push(async () => {
        for (const r of scheduledReturns) scheduleDelayedKingdomJob('ResolveMarchJob', { marchId: r.marchId, expectedArrivesAt: r.arrivesAt }, r.delaySec)
        if (result.grantPeaceShieldHours > 0) await flushRegionCache(defRegionId)
      })

      if (result.winner === 'attacker') {
        awardSeasonRenown(src.user_id, result.warSpoils.renown || 55, 'pvp-raid-win')
        incrementCommunityGoal('raids_won', 1)
        incrementWeeklyDecreeStep(src.user_id, 'raids_or_expeditions', 1)
        const atkUid = src.user_id
        const atkNm = atkMeta.name
        const wasRevenge = fresh.kind === 'revenge_raid'
        const isRivalRaid = areRivalGuilds(atkMeta.guildTag, defMeta.guildTag)
        postCommitTasks.push(async () => {
          await syncContractProgress({ id: atkUid, name: atkNm }, { kingdomRaidsCompleted: 1 }, undefined, { trustedServer: true })
          const deeds: Record<string, string> = { 'first-raid-victory': nowIso }
          if (wasRevenge) deeds['revenge-served'] = nowIso
          const raidCountRows = db.unsafe('SELECT COALESCE(SUM("raids_won"), 0) AS total FROM "kingdoms" WHERE "user_id" = ?', [atkUid]).execute() as unknown as { total: number }[]
          if (Number(raidCountRows?.[0]?.total ?? 0) >= 25) deeds['prestige-warlord-25'] = nowIso
          await syncPlayerDeeds({ id: atkUid, name: atkNm }, deeds, 'empire', { trustedServer: true })
          if (atkMeta.guildTag) {
            addGuildWeeklyCampaignPoints(atkMeta.guildTag, isRivalRaid ? 50 : 25, now)
            if (isRivalRaid && defMeta.guildTag) {
              const { recordRivalGuildWarClash } = await import('./Endgame')
              await recordRivalGuildWarClash(atkMeta.guildTag, defMeta.guildTag, 50)
            }
          }
        })
      }
      else {
        const defUid = def.user_id
        const defNm = defMeta.name
        postCommitTasks.push(async () => {
          await syncPlayerDeeds({ id: defUid, name: defNm }, { 'impregnable-fortress': nowIso }, 'empire', { trustedServer: true })
        })
      }

      raidEvent = {
        reportId: createdReportId,
        attackerUserId: src.user_id,
        defenderUserId: def.user_id,
        attackerName: atkMeta.name,
        defenderName: defMeta.name,
        winner: result.winner,
        summary: result.rounds[3]?.summary ?? 'Battle resolved on the Eternal Frontier.',
      }
    }
  })

  for (const fn of postCommitTasks) {
    try { await fn() } catch { /* non-fatal post-commit hook */ }
  }
  postCommitTasks = []

  const resolvedRaidEvent = raidEvent as {
    reportId: number
    attackerUserId: number
    defenderUserId: number
    attackerName: string
    defenderName: string
    winner: 'attacker' | 'defender'
    summary: string
  } | null
  if (resolvedRaidEvent) {
    dispatch('kingdom:raid-resolved', resolvedRaidEvent)
  }
  if (liveTokenToEnd) {
    await updateKingdomLiveActivity(liveTokenToEnd, 'end', {
      status: 'March Resolved',
      detail: resolvedRaidEvent ? resolvedRaidEvent.summary : 'Your settlers returned home safely.',
      progress: 1,
    })
    await db.unsafe('UPDATE "world_marches" SET "live_activity_token" = \'\' WHERE "id" = ?', [marchId]).execute()
  }

  return { resolved: true, reportId: createdReportId || undefined }
}

/** Reconciles all overdue WorldMarches and notifies players whose storage silos reached >=95% (quiet-hours safe). */
export async function reconcileDueWorldMarches(now: Date = new Date()): Promise<{ marchesResolved: number, storageAlerts: number }> {
  ensureKingdomTables()
  const nowIso = now.toISOString()
  let marchesResolved = 0
  const deadlineMs = Date.now() + 12_000
  // Drain overdue marches in bounded batches so queues never lag behind
  for (let batch = 0; batch < 5 && Date.now() < deadlineMs; batch++) {
    const due = await db.unsafe(
      'SELECT "id" FROM "world_marches" WHERE "status" IN (\'marching\', \'returning\', \'rallying\') AND "arrives_at" <= ? ORDER BY "arrives_at" ASC LIMIT 50',
      [nowIso],
    ).execute() as unknown as { id: number }[]
    if (!due.length) break
    let resolvedThisBatch = 0
    for (const row of due) {
      const r = await resolveWorldMarch(Number(row.id), now)
      if (r.resolved) {
        marchesResolved++
        resolvedThisBatch++
      }
    }
    if (resolvedThisBatch === 0) break
  }

  let storageAlerts = 0
  const dayAgoIso = new Date(now.getTime() - 24 * 3_600_000).toISOString()
  // L14: Prune stale/expired live_siege_sessions older than 24h
  try {
    await db.unsafe('DELETE FROM "live_siege_sessions" WHERE "expires_at" < ?', [dayAgoIso]).execute()
  }
  catch { /* ignore */ }

  // O6: Award hourly Guild War points for holding Regional Monuments (+15/hr) & Sunken Sanctuaries (+40/hr)
  try {
    const hourKey = nowIso.slice(0, 13)
    const monRows = await db.unsafe(
      'SELECT UPPER(TRIM("owner_guild_tag")) AS tag, "kind" FROM "world_landmarks" WHERE "owner_guild_tag" != \'\' AND "kind" IN (\'regional_monument\', \'world_wonder\')',
    ).execute() as unknown as Array<{ tag: string, kind: string }>
    const ptsByGuild = new Map<string, number>()
    for (const r of monRows) {
      if (!r.tag) continue
      ptsByGuild.set(r.tag, (ptsByGuild.get(r.tag) ?? 0) + (r.kind === 'world_wonder' ? 40 : 15))
    }
    for (const [tag, pts] of ptsByGuild.entries()) {
      ensureGuildCitadel(tag)
      const tickClaim = await db.unsafe(
        'UPDATE "guild_citadels" SET "last_monument_tick_at" = ? WHERE "guild_tag" = ? AND COALESCE("last_monument_tick_at", \'\') != ?',
        [hourKey, tag, hourKey],
      ).execute()
      if (mutationCount(tickClaim) > 0) addGuildWeeklyCampaignPoints(tag, pts, now)
    }
  }
  catch { /* ignore */ }

  // L13: Monitor BOTH Homeland Capitals AND Overseas Colonies (slot_index >= 0), rotating fairly by last_storage_checked_at ASC
  const checkKingdoms = await db.unsafe(
    'SELECT "id", "user_id", "name", "last_storage_alert_at" FROM "kingdoms" WHERE ("last_storage_alert_at" = \'\' OR "last_storage_alert_at" <= ?) ORDER BY COALESCE("last_storage_checked_at", \'\') ASC LIMIT 40',
    [dayAgoIso],
  ).execute() as unknown as { id: number, user_id: number, name: string, last_storage_alert_at: string }[]

  for (const k of checkKingdoms) {
    try {
      await db.unsafe('UPDATE "kingdoms" SET "last_storage_checked_at" = ? WHERE "id" = ?', [nowIso, k.id]).execute()
      const rec = await reconcileKingdomNow(k.id, now)
      if (!rec.sim.storageFullGoods.length) continue
      const eng = await ensurePlayerEngagement(k.user_id)
      if (isInPlayerQuietHours(now, eng.quiet_hours_start, eng.quiet_hours_end, eng.timezone)) continue
      const goodsList = rec.sim.storageFullGoods.slice(0, 3).join(', ')
      const locale = eng.locale === 'de' ? 'de' : 'en'
      const rendered = engagementTemplates.render('kingdom_storage_full', { kingdomName: k.name, goods: goodsList }, locale)
      ensureEngagementBroadcastHub()
      await useDatabase().send({
        userId: k.user_id,
        type: 'kingdom.storage_full',
        data: { title: rendered.subject, body: rendered.body, url: '/kingdom' },
        idempotencyKey: `storage-full:${k.id}:${nowIso.slice(0, 10)}`,
      })
      await dispatchUserPush(k.user_id, 'kingdom_timers', {
        title: rendered.subject,
        body: rendered.body,
        url: '/kingdom',
        tag: `storage-${k.id}`,
      })
      await db.unsafe('UPDATE "kingdoms" SET "last_storage_alert_at" = ? WHERE "id" = ?', [nowIso, k.id]).execute()
      storageAlerts++
    }
    catch { /* continue */ }
  }

  return { marchesResolved, storageAlerts }
}

export async function recallWorldMarch(player: { id: number, name: string }, marchId: number) {
  ensureKingdomTables()
  const now = new Date()
  const nowIso = now.toISOString()
  const returnAt = new Date(now.getTime() + 30_000).toISOString()
  await transaction(async () => {
    const mRows = await db.unsafe(
      'SELECT * FROM "world_marches" WHERE "id" = ? AND "user_id" = ? AND "status" IN (\'marching\', \'stationed\', \'rallying\') AND ("status" = \'stationed\' OR "arrives_at" > ?) LIMIT 1',
      [marchId, player.id, nowIso],
    ).execute() as unknown as Array<RawMarch & { rally_contributions_json?: string }>
    const march = mRows[0]
    if (!march) throw new RoomError('March cannot be recalled (already arrived or resolved).', 409)

    // Return each Guild Rally contributor's own troops to their own capital (closes cross-account troop transfer via Recall!)
    const contribs = parseJson<Array<{ userId: number, sourceKingdomId: number, units: GarrisonComposition }>>(String(march.rally_contributions_json || '[]'), [])
    const leaderUnits = parseGarrison(march.units_json)
    if (contribs.length > 0) {
      for (const c of contribs) {
        for (const k of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege'] as const) {
          leaderUnits[k] = Math.max(0, leaderUnits[k] - Math.max(0, Number(c.units[k] || 0)))
        }
        await db.unsafe(
          `INSERT INTO "world_marches" ("user_id", "source_kingdom_id", "target_kingdom_id", "target_landmark_id", "target_x", "target_y", "kind", "units_json", "cargo_json", "departs_at", "arrives_at", "status", "created_at", "updated_at")
           VALUES (?, ?, 0, 0, ?, ?, 'return', ?, '{}', ?, ?, 'returning', ?, ?)`,
          [c.userId, c.sourceKingdomId, march.target_x, march.target_y, JSON.stringify(c.units), nowIso, returnAt, nowIso, nowIso],
        ).execute()
      }
    }

    const res = await db.unsafe(
      `UPDATE "world_marches"
       SET "status" = 'returning', "kind" = 'return', "units_json" = ?, "rally_contributions_json" = '[]', "departs_at" = ?, "arrives_at" = ?, "updated_at" = ?
       WHERE "id" = ? AND "user_id" = ? AND "status" IN ('marching', 'stationed', 'rallying')`,
      [JSON.stringify(leaderUnits), nowIso, returnAt, nowIso, marchId, player.id],
    ).execute()
    if (mutationCount(res) === 0) {
      throw new RoomError('March cannot be recalled (already arrived or resolved).', 409)
    }
  })
  scheduleDelayedKingdomJob('ResolveMarchJob', { marchId, expectedArrivesAt: returnAt }, 30)
  return getKingdomStateFor(player)
}

export async function getWorldViewport(player: { id: number, name: string }, rxParam?: number, ryParam?: number) {
  ensureKingdomTables()
  await reconcileUserWorldMarches(player.id, new Date())

  let rx = Number.isFinite(rxParam) ? Math.round(rxParam!) : 0
  let ry = Number.isFinite(ryParam) ? Math.round(ryParam!) : 0
  if (rxParam === undefined || ryParam === undefined) {
    const mine = db.unsafe('SELECT "region_id" FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1', [player.id]).execute() as unknown as { region_id: number }[]
    if (mine[0]) {
      const reg = db.unsafe('SELECT "rx", "ry" FROM "world_regions" WHERE "id" = ? LIMIT 1', [mine[0].region_id]).execute() as unknown as { rx: number, ry: number }[]
      if (reg[0]) { rx = reg[0].rx; ry = reg[0].ry }
    }
  }

  let region = (db.unsafe('SELECT * FROM "world_regions" WHERE "rx" = ? AND "ry" = ? LIMIT 1', [rx, ry]).execute() as unknown as RawRegion[])[0]
  if (!region) {
    region = createWorldRegion(0)
    rx = region.rx
    ry = region.ry
  }

  const myKingdom = (db.unsafe('SELECT * FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1', [player.id]).execute() as unknown as RawKingdom[])[0]
  const myTag = safeUserMeta(player.id).guildTag
  const now = new Date()

  const loadRegionStatic = () => {
    const ks = db.unsafe('SELECT * FROM "kingdoms" WHERE "region_id" = ? ORDER BY "power_score" DESC', [region!.id]).execute() as unknown as RawKingdom[]
    const lms = db.unsafe('SELECT * FROM "world_landmarks" WHERE "region_id" = ? ORDER BY "id" ASC', [region!.id]).execute() as unknown as RawLandmark[]
    const neighbors = db.unsafe(
      'SELECT "rx", "ry", "name", "ring" FROM "world_regions" WHERE "rx" BETWEEN ? AND ? AND "ry" BETWEEN ? AND ? ORDER BY "spiral_index" ASC',
      [rx - 1, rx + 1, ry - 1, ry + 1],
    ).execute() as unknown as { rx: number, ry: number, name: string, ring: number }[]
    return { ks, lms, neighbors }
  }

  let data: ReturnType<typeof loadRegionStatic>
  try {
    data = await cache
      .tags([`world:region:${rx}:${ry}`])
      .remember(cacheKey('world:region', { rx, ry }), 15, loadRegionStatic)
  }
  catch {
    data = loadRegionStatic()
  }

  const viewportMeta = safeUserMetaBatch([
    ...data.ks.map(k => Number(k.user_id)),
    ...data.lms.map(lm => Number(lm.owner_user_id)),
  ])
  const kingdoms = data.ks.map(k => {
    const meta = viewportMeta.get(Number(k.user_id)) ?? { name: `Commander ${k.user_id}`, handle: `commander-${k.user_id}`, guildTag: '' }
    const shielded = Boolean((k.peace_shield_until && Date.parse(k.peace_shield_until) > now.getTime())
      || (k.novice_shield_until && Date.parse(k.novice_shield_until) > now.getTime()))
    const elig = myKingdom
      ? validateRaidEligibility({
          attackerUserId: player.id,
          attackerAge: myKingdom.age,
          attackerPeacefulMode: Boolean(myKingdom.peaceful_mode),
          defenderUserId: k.user_id,
          defenderAge: k.age,
          defenderPeacefulMode: Boolean(k.peaceful_mode),
          defenderNoviceShieldUntil: k.novice_shield_until,
          defenderPeaceShieldUntil: k.peace_shield_until,
          attackerGuildTag: myTag,
          defenderGuildTag: meta.guildTag,
          now,
        })
      : { allowed: false, reason: 'Found your Capital first.' }

    return {
      id: Number(k.id),
      userId: Number(k.user_id),
      handle: meta.handle,
      displayName: meta.name,
      guildTag: meta.guildTag,
      name: String(k.name),
      civilization: k.civilization as Race,
      age: Number(k.age),
      powerScore: Number(k.power_score),
      honorPoints: Number(k.honor_points),
      worldX: Number(k.world_x),
      worldY: Number(k.world_y),
      shielded,
      peacefulMode: Boolean(k.peaceful_mode),
      raidable: elig.allowed,
      raidBlockReason: elig.reason,
      isSelf: k.user_id === player.id,
      isGuildAlly: Boolean(myTag && meta.guildTag && myTag === meta.guildTag && k.user_id !== player.id),
    }
  })

  const landmarks = data.lms.map(lm => ({
    id: Number(lm.id),
    kind: lm.kind,
    tier: Number(lm.tier),
    name: lm.name,
    worldX: Number(lm.world_x),
    worldY: Number(lm.world_y),
    ownerUserId: Number(lm.owner_user_id),
    ownerHandle: lm.owner_user_id > 0 ? (viewportMeta.get(Number(lm.owner_user_id))?.handle ?? null) : null,
    ownerGuildTag: lm.owner_guild_tag || null,
    yieldGood: lm.yield_good,
    yieldPerHour: Number(lm.yield_per_hour),
    shielded: Boolean(lm.shield_until && Date.parse(lm.shield_until) > now.getTime()),
    respawnsAt: lm.respawns_at && Date.parse(lm.respawns_at) > now.getTime() ? lm.respawns_at : null,
  }))

  const activeMarches = (db.unsafe(
    'SELECT * FROM "world_marches" WHERE "user_id" = ? AND "status" IN (\'marching\', \'returning\', \'rallying\') ORDER BY "arrives_at" ASC LIMIT 20',
    [player.id],
  ).execute() as unknown as RawMarch[]).map(formatMarchView)

  // K9: Expose guildmates' active rallies in the World Viewport so allies can spot & join them!
  const guildRallies = myTag
    ? (db.unsafe(
        `SELECT m.* FROM "world_marches" m
         JOIN "player_profiles" p ON p."user_id" = m."user_id"
         WHERE m."kind" = 'rally_attack' AND m."status" = 'rallying' AND UPPER(TRIM(p."guild_tag")) = ?
         ORDER BY m."arrives_at" ASC LIMIT 12`,
        [myTag],
      ).execute() as unknown as RawMarch[]).map(formatMarchView)
    : []

  return {
    region: {
      id: Number(region.id),
      spiralIndex: Number(region.spiral_index),
      rx: Number(region.rx),
      ry: Number(region.ry),
      ring: Number(region.ring),
      name: region.name,
      biome: region.biome,
      settlementCount: Number(region.settlement_count),
      maxSettlements: Number(region.max_settlements),
      monumentOwnerGuildTag: region.monument_owner_guild_tag || null,
    },
    neighbors: data.neighbors,
    kingdoms,
    landmarks,
    activeMarches,
    guildRallies,
  }
}

/** 1-click matchmaking helper finding fair raidable rival empires & Ashen camps nearby. */
export function findRaidTargets(player: { id: number, name: string }) {
  ensureKingdomTables()
  const myKingdom = (db.unsafe('SELECT * FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1', [player.id]).execute() as unknown as RawKingdom[])[0]
  if (!myKingdom) throw new RoomError('Found your Eternal Capital first.', 422)
  const myTag = safeUserMeta(player.id).guildTag
  const now = new Date()

  const others = db.unsafe(
    'SELECT * FROM "kingdoms" WHERE "user_id" != ? AND "peaceful_mode" = 0 ORDER BY ABS("age" - ?) ASC, "power_score" DESC LIMIT 30',
    [player.id, myKingdom.age],
  ).execute() as unknown as RawKingdom[]

  const rivals = others
    .map(k => {
      const meta = safeUserMeta(k.user_id)
      const elig = validateRaidEligibility({
        attackerUserId: player.id,
        attackerAge: myKingdom.age,
        attackerPeacefulMode: Boolean(myKingdom.peaceful_mode),
        defenderUserId: k.user_id,
        defenderAge: k.age,
        defenderPeacefulMode: Boolean(k.peaceful_mode),
        defenderNoviceShieldUntil: k.novice_shield_until,
        defenderPeaceShieldUntil: k.peace_shield_until,
        attackerGuildTag: myTag,
        defenderGuildTag: meta.guildTag,
        now,
      })
      return {
        id: Number(k.id),
        name: k.name,
        commanderName: meta.name,
        handle: meta.handle,
        guildTag: meta.guildTag,
        civilization: k.civilization as Race,
        age: Number(k.age),
        powerScore: Number(k.power_score),
        distance: Math.round(worldDistance(myKingdom.world_x, myKingdom.world_y, k.world_x, k.world_y)),
        raidable: elig.allowed,
      }
    })
    .filter(r => r.raidable)
    .slice(0, 8)

  const camps = (db.unsafe(
    'SELECT * FROM "world_landmarks" WHERE "region_id" = ? ORDER BY "tier" ASC LIMIT 6',
    [myKingdom.region_id],
  ).execute() as unknown as RawLandmark[]).map(lm => ({
    id: Number(lm.id),
    name: lm.name,
    kind: lm.kind,
    tier: Number(lm.tier),
    yieldGood: lm.yield_good,
    yieldPerHour: Number(lm.yield_per_hour),
    distance: Math.round(worldDistance(myKingdom.world_x, myKingdom.world_y, lm.world_x, lm.world_y)),
  }))

  return { rivals, camps }
}

export function listRaidReportsFor(player: { id: number, name: string }) {
  ensureKingdomTables()
  const rows = db.unsafe(
    'SELECT * FROM "raid_reports" WHERE "attacker_user_id" = ? OR "defender_user_id" = ? ORDER BY "id" DESC LIMIT 30',
    [player.id, player.id],
  ).execute() as unknown as Array<Record<string, unknown>>
  const nowMs = Date.now()
  return {
    reports: rows.map(r => ({
      id: Number(r.id),
      kind: String(r.kind),
      attackerUserId: Number(r.attacker_user_id),
      defenderUserId: Number(r.defender_user_id),
      attackerKingdomId: Number(r.attacker_kingdom_id),
      defenderKingdomId: Number(r.defender_kingdom_id),
      attackerName: String(r.attacker_name),
      defenderName: String(r.defender_name),
      winner: String(r.winner),
      rounds: parseJson<Array<Record<string, unknown>>>(String(r.rounds_json || '[]'), []),
      loot: parseJson<Partial<KingdomStock>>(String(r.loot_json || '{}'), {}),
      attackerLosses: parseGarrison(String(r.attacker_losses_json || '{}')),
      defenderLosses: parseGarrison(String(r.defender_losses_json || '{}')),
      defenderWounded: parseGarrison(String(r.defender_wounded_json || '{}')),
      honorDelta: Number(r.honor_delta ?? 0),
      shieldGrantedUntil: String(r.shield_granted_until || ''),
      revengeExpiresAt: String(r.revenge_expires_at || ''),
      attackerKampfkraft: Number(r.attacker_kampfkraft ?? 100),
      defenderKampfkraft: Number(r.defender_kampfkraft ?? 100),
      scoutIntel: r.scout_intel_json ? parseJson<Record<string, unknown> | null>(String(r.scout_intel_json), null) : null,
      canRevenge: Number(r.defender_user_id) === player.id
        && ['raid', 'rally_attack', 'live_siege'].includes(String(r.kind))
        && Number(r.revenge_used ?? 0) === 0
        && Boolean(r.revenge_expires_at)
        && Date.parse(String(r.revenge_expires_at)) > nowMs,
      read: Number(r.attacker_user_id) === player.id ? Boolean(r.read_by_attacker) : Boolean(r.read_by_defender),
      createdAt: String(r.created_at || ''),
    })),
  }
}

export function markRaidReportRead(player: { id: number, name: string }, reportId: number) {
  ensureKingdomTables()
  db.unsafe('UPDATE "raid_reports" SET "read_by_attacker" = 1 WHERE "id" = ? AND "attacker_user_id" = ?', [reportId, player.id]).execute()
  db.unsafe('UPDATE "raid_reports" SET "read_by_defender" = 1 WHERE "id" = ? AND "defender_user_id" = ?', [reportId, player.id]).execute()
  return { ok: true, id: reportId }
}

export function ensureGuildCitadel(guildTagRaw: string) {
  ensureKingdomTables()
  const guildTag = guildTagRaw.trim().toUpperCase().slice(0, 5)
  if (!guildTag) return null
  const now = new Date().toISOString()
  const weekKey = utcIsoWeekKey()
  db.unsafe(
    `INSERT OR IGNORE INTO "guild_citadels" ("guild_tag", "wonder_name", "wonder_stage", "progress_json", "weekly_campaign_points", "weekly_campaign_week_key", "contributors_json", "created_at", "updated_at")
     VALUES (?, ?, 1, '{"planks":0,"stone":0,"gold":0}', 0, ?, '{}', ?, ?)`,
    [guildTag, `Colossus of [${guildTag}]`, weekKey, now, now],
  ).execute()
  const row = (db.unsafe('SELECT * FROM "guild_citadels" WHERE "guild_tag" = ? LIMIT 1', [guildTag]).execute() as unknown as Array<Record<string, unknown>>)[0]!
  const stage = Number(row.wonder_stage || 1)
  const targetPlanks = stage * 500
  const targetStone = stage * 400
  const targetGold = stage * 40
  const progress = parseJson<{ planks?: number, stone?: number, gold?: number }>(String(row.progress_json || '{}'), {})
  const festivalEndsAt = String(row.festival_ends_at || '')
  // K18: Include full two-way diplomacy list (Allies, Rivals, Incoming & Outgoing Alliance proposals)
  const dipRows = db.unsafe(
    'SELECT "guild_a", "guild_b", "stance", COALESCE("pending_from_guild", \'\') AS "pending_from_guild", COALESCE("accepted_at", \'\') AS "accepted_at" FROM "guild_diplomacies" WHERE "guild_a" = ? OR "guild_b" = ? ORDER BY "updated_at" DESC LIMIT 30',
    [guildTag, guildTag],
  ).execute() as unknown as Array<{ guild_a: string, guild_b: string, stance: string, pending_from_guild: string, accepted_at: string }>
  const diplomacy = dipRows
    .filter(d => d.stance !== 'neutral')
    .map(d => {
      const otherGuild = d.guild_a === guildTag ? d.guild_b : d.guild_a
      const pending = d.stance === 'allied' && !d.accepted_at && Boolean(d.pending_from_guild)
      return {
        otherGuild,
        stance: d.stance as 'allied' | 'rival',
        pending,
        incomingProposal: pending && d.pending_from_guild !== guildTag,
        outgoingProposal: pending && d.pending_from_guild === guildTag,
        accepted: d.stance === 'allied' && Boolean(d.accepted_at),
      }
    })
  return {
    guildTag,
    wonderName: String(row.wonder_name),
    wonderStage: stage,
    motd: String(row.motd || ''),
    hasWebhook: Boolean(String(row.webhook_url || '').trim()),
    progress: { planks: Number(progress.planks ?? 0), stone: Number(progress.stone ?? 0), gold: Number(progress.gold ?? 0) },
    targets: { planks: targetPlanks, stone: targetStone, gold: targetGold },
    festivalActive: Boolean(festivalEndsAt && Date.parse(festivalEndsAt) > Date.now()),
    festivalEndsAt: festivalEndsAt || null,
    weeklyCampaignPoints: String(row.weekly_campaign_week_key || '') === weekKey ? Number(row.weekly_campaign_points ?? 0) : 0,
    contributors: parseJson<Record<string, number>>(String(row.contributors_json || '{}'), {}),
    diplomacy,
  }
}

export async function donateToGuildCitadel(player: { id: number, name: string }, kingdomId: number, good: 'planks' | 'stone' | 'gold' | 'iron' | 'weapons', amount: number) {
  requireOwnedKingdom(player.id, kingdomId)
  const meta = safeUserMeta(player.id)
  if (!meta.guildTag) throw new RoomError('Set a Guild [TAG] on your commander profile first to build a Guild Citadel!', 422)
  if (!['planks', 'stone', 'gold', 'iron', 'weapons'].includes(good)) throw new RoomError('Donate planks, stone, iron, weapons, or gold to your Guild Citadel.', 422)
  const numAmount = Number(amount)
  if (!Number.isFinite(numAmount) || numAmount < 1) throw new RoomError('Donation amount must be a positive number.', 422)
  const qty = Math.max(1, Math.min(500, Math.round(numAmount)))
  const scarcityWeight = good === 'gold' ? 10 : good === 'weapons' ? 4 : good === 'iron' ? 3 : good === 'stone' ? 1.5 : 1
  const weightedPts = Math.max(1, Math.round(qty * scarcityWeight))
  const now = new Date()
  const nowIso = now.toISOString()
  const currentWeek = utcIsoWeekKey(now)
  let stageCompleted: { stage: number, wonderName: string } | null = null

  let warPtsEarned = 0
  await transaction(async () => {
    const rec = await reconcileKingdomNow(kingdomId, now)
    const nextStock = assertAndDeductCost(rec.sim.exactStock, { [good]: qty })
    await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextStock), nowIso, kingdomId]).execute()

    const citadel = ensureGuildCitadel(meta.guildTag)!
    const rawRow = (await db.unsafe('SELECT "weekly_campaign_week_key", COALESCE("daily_donation_log_json", \'{}\') AS "daily_donation_log_json" FROM "guild_citadels" WHERE "guild_tag" = ? LIMIT 1', [meta.guildTag]).execute() as unknown as { weekly_campaign_week_key?: string, daily_donation_log_json?: string }[])[0]
    const sameWeek = rawRow?.weekly_campaign_week_key === currentWeek
    // O6 + V6: Cap BOTH Guild War Points and Season Renown at 400 weighted pts/member/day
    const todayKey = utcDateKey(now)
    const donLog = parseJson<Record<string, { date: string, pts: number }>>(String(rawRow?.daily_donation_log_json || '{}'), {})
    const uKey = String(player.id)
    const usedToday = donLog[uKey]?.date === todayKey ? Number(donLog[uKey]!.pts || 0) : 0
    const warPtsGranted = Math.max(0, Math.min(weightedPts, 400 - usedToday))
    warPtsEarned = warPtsGranted
    donLog[uKey] = { date: todayKey, pts: usedToday + warPtsGranted }

    const nextProg = { ...citadel.progress }
    if (good === 'planks' || good === 'stone' || good === 'gold') {
      nextProg[good] = (nextProg[good] ?? 0) + qty
    }
    const contribs = { ...citadel.contributors, [meta.name]: (citadel.contributors[meta.name] ?? 0) + weightedPts }
    const sortedContribs = Object.fromEntries(Object.entries(contribs).sort((a, b) => b[1] - a[1]).slice(0, 50))
    let nextStage = citadel.wonderStage
    let festivalEndsAt = citadel.festivalEndsAt || ''

    if (nextProg.planks >= citadel.targets.planks && nextProg.stone >= citadel.targets.stone && nextProg.gold >= citadel.targets.gold) {
      nextStage += 1
      nextProg.planks = 0
      nextProg.stone = 0
      nextProg.gold = 0
      festivalEndsAt = new Date(now.getTime() + 48 * 3_600_000).toISOString()
      stageCompleted = { stage: nextStage, wonderName: citadel.wonderName }
    }

    await db.unsafe(
      `UPDATE "guild_citadels"
       SET "wonder_stage" = ?, "progress_json" = ?, "festival_ends_at" = ?,
           "weekly_campaign_points" = CASE WHEN ? = 1 THEN "weekly_campaign_points" + ? ELSE ? END,
           "weekly_campaign_week_key" = ?, "contributors_json" = ?, "daily_donation_log_json" = ?, "updated_at" = ?
       WHERE "guild_tag" = ?`,
      [nextStage, JSON.stringify(nextProg), festivalEndsAt, sameWeek ? 1 : 0, warPtsGranted, warPtsGranted, currentWeek, JSON.stringify(sortedContribs), JSON.stringify(donLog), nowIso, meta.guildTag],
    ).execute()
    await awardOnboardingStep(rec.kingdom, 'deed-11-guild')
  })

  // V6: Tie Season Renown strictly to daily-capped `warPtsEarned` so donations cannot farm infinite Paragon Crates
  const renownEarned = Math.min(60, Math.floor(warPtsEarned * 0.4))
  if (renownEarned > 0) awardSeasonRenown(player.id, renownEarned, 'guild-donation')
  if (weightedPts >= 25) {
    incrementWeeklyDecreeStep(player.id, 'guild_donations', 1)
    await syncContractProgress(player, { guildDonations: 1 }, undefined, { trustedServer: true })
  }

  if (stageCompleted) {
    const members = await db.unsafe('SELECT "user_id" FROM "player_profiles" WHERE UPPER(TRIM("guild_tag")) = ?', [meta.guildTag]).execute() as unknown as { user_id: number }[]
    dispatch('guild:wonder-advanced', {
      guildTag: meta.guildTag,
      wonderName: (stageCompleted as { stage: number, wonderName: string }).wonderName,
      stage: (stageCompleted as { stage: number, wonderName: string }).stage,
      memberUserIds: members.map(m => Number(m.user_id)),
    })
  }

  return { citadel: ensureGuildCitadel(meta.guildTag), state: await getKingdomStateFor(player) }
}

export async function buildLiveSiegeForTarget(player: { id: number, name: string }, targetKingdomId: number, targetLandmarkId: number) {
  ensureKingdomTables()
  const myK = (db.unsafe('SELECT * FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1', [player.id]).execute() as unknown as RawKingdom[])[0]
  if (!myK) throw new RoomError('Found your Eternal Capital first.', 422)
  const now = new Date()
  const nowIso = now.toISOString()
  const expiresAt = new Date(now.getTime() + 90 * 60_000).toISOString()
  const sessionToken = randomUUID()
  const myMeta = safeUserMeta(player.id)

  if (targetLandmarkId > 0) {
    const lm = (db.unsafe('SELECT * FROM "world_landmarks" WHERE "id" = ? LIMIT 1', [targetLandmarkId]).execute() as unknown as RawLandmark[])[0]
    if (!lm) throw new RoomError('Landmark not found.', 404)
    if (lm.owner_user_id === player.id) throw new RoomError('You already control this landmark.', 422)
    // V3: Enforce real garrison & Age eligibility on Live Siege landmarks
    const myGar = parseGarrison(myK.garrison_json)
    const myTroops = myGar.swordsmen + myGar.archers + myGar.spearmen + myGar.priests + myGar.siege
    if (myTroops < 5) {
      throw new RoomError('Muster at least 5 garrison soldiers in your Capital before launching a Live Siege.', 422)
    }
    if (lm.owner_user_id > 0 && myK.peaceful_mode === 1) {
      throw new RoomError('Disable Peaceful Governor Mode before sieging a player-held World Landmark.', 422)
    }
    if (lm.tier >= 4 && myK.age + 1 < lm.tier) {
      throw new RoomError(`Reach Age ${lm.tier - 1} before launching a Live Siege against a Tier ${lm.tier} Monument or World Wonder.`, 422)
    }
    if (myMeta.guildTag && lm.owner_guild_tag && lm.owner_guild_tag.toUpperCase() === myMeta.guildTag) {
      throw new RoomError('Cannot siege a landmark held by your own guild.', 422)
    }
    if (lm.shield_until && Date.parse(lm.shield_until) > now.getTime()) {
      throw new RoomError('This landmark is protected by a 4-hour capture shield.', 422)
    }
    if (lm.respawns_at && Date.parse(lm.respawns_at) > now.getTime()) {
      throw new RoomError('This camp is regrouping — wait until it respawns.', 422)
    }
    db.unsafe(
      'INSERT INTO "live_siege_sessions" ("token", "user_id", "kingdom_id", "target_type", "target_id", "seed", "started_at", "expires_at", "consumed_at") VALUES (?, ?, ?, \'landmark\', ?, ?, ?, ?, \'\')',
      [sessionToken, player.id, myK.id, lm.id, lm.seed, nowIso, expiresAt],
    ).execute()
    const landmarkCivs: readonly Race[] = ['roman', 'egyptian', 'asian', 'amazon']
    const defCiv = landmarkCivs[Math.abs(lm.seed) % landmarkCivs.length]!
    return {
      sessionToken,
      kingdomId: myK.id,
      targetType: 'landmark' as const,
      targetId: lm.id,
      title: lm.name,
      config: buildLiveSiegeConfig({
        seed: lm.seed,
        attackerCiv: myK.civilization as Race,
        defenderCiv: defCiv,
        defenderName: lm.name,
        defenderAge: Math.min(5, lm.tier),
      }),
    }
  }

  const def = (db.unsafe('SELECT * FROM "kingdoms" WHERE "id" = ? LIMIT 1', [targetKingdomId]).execute() as unknown as RawKingdom[])[0]
  if (!def) throw new RoomError('Target empire not found.', 404)
  const defMeta = safeUserMeta(def.user_id)
  if (myMeta.guildTag && defMeta.guildTag && myMeta.guildTag !== defMeta.guildTag) {
    const [ga, gb] = [myMeta.guildTag, defMeta.guildTag].sort()
    const dip = db.unsafe('SELECT "stance", "accepted_at" FROM "guild_diplomacies" WHERE "guild_a" = ? AND "guild_b" = ? LIMIT 1', [ga, gb]).execute() as unknown as { stance?: string, accepted_at?: string }[]
    if (dip[0]?.stance === 'allied' && dip[0]?.accepted_at) {
      throw new RoomError(`Cannot siege [${defMeta.guildTag}] while Allied.`, 422)
    }
  }
  const lastPair = db.unsafe(
    'SELECT "created_at" FROM "raid_reports" WHERE "attacker_user_id" = ? AND "defender_user_id" = ? AND "kind" IN (\'raid\', \'rally_attack\', \'live_siege\') ORDER BY "id" DESC LIMIT 1',
    [player.id, def.user_id],
  ).execute() as unknown as { created_at: string }[]
  const elig = validateRaidEligibility({
    attackerUserId: player.id,
    attackerAge: myK.age,
    attackerPeacefulMode: Boolean(myK.peaceful_mode),
    defenderUserId: def.user_id,
    defenderAge: def.age,
    defenderPeacefulMode: Boolean(def.peaceful_mode),
    defenderNoviceShieldUntil: def.novice_shield_until,
    defenderPeaceShieldUntil: def.peace_shield_until,
    lastRaidByAttackerAt: lastPair[0]?.created_at,
    attackerGuildTag: myMeta.guildTag,
    defenderGuildTag: defMeta.guildTag,
  })
  if (!elig.allowed) throw new RoomError(elig.reason || 'Live Siege not permitted against this target.', 422)
  const seed = def.id * 4099 + def.world_x * 31 + def.world_y
  db.unsafe(
    'INSERT INTO "live_siege_sessions" ("token", "user_id", "kingdom_id", "target_type", "target_id", "seed", "started_at", "expires_at", "consumed_at") VALUES (?, ?, ?, \'kingdom\', ?, ?, ?, ?, \'\')',
    [sessionToken, player.id, myK.id, def.id, seed, nowIso, expiresAt],
  ).execute()
  // O8: Translate real defender Watchtowers, Veteran Rank, and Gold Bars into Live Siege RTS config!
  const defBuildings = await getKingdomBuildings(def.id)
  const defWtLevels = defBuildings.filter(b => b.buildingType === 'watchtower' && b.status === 'active').reduce((s, b) => s + b.level, 0)
  const defStock = parseStock(def.stock_json)
  const defVetRank = Number((def as unknown as { veteran_rank?: number }).veteran_rank ?? 1)
  return {
    sessionToken,
    kingdomId: myK.id,
    targetType: 'kingdom' as const,
    targetId: def.id,
    title: `Siege of ${def.name}`,
    config: buildLiveSiegeConfig({
      seed,
      attackerCiv: myK.civilization as Race,
      defenderCiv: def.civilization as Race,
      defenderName: def.name,
      defenderAge: def.age,
      defenderWatchtowers: defWtLevels,
      defenderVeteranRank: defVetRank,
      defenderGoldBars: defStock.gold,
      attackerHardcore: Number((myK as unknown as { veteran_rank?: number }).veteran_rank ?? 1) >= 3,
    }),
  }
}

/** Completes a live Settlers III Siege battle after verifying & atomically consuming its single-use server session nonce. */
export async function completeLiveSiegeBattle(
  player: { id: number, name: string },
  fields: { sessionToken?: string, kingdomId: number, targetType: 'kingdom' | 'landmark', targetId: number, outcome: 'won' | 'lost', durationSeconds: number, score: number, checksum: string, replayJson?: string },
) {
  ensureKingdomTables()
  const myK = fields.kingdomId > 0
    ? requireOwnedKingdom(player.id, fields.kingdomId)
    : (await db.unsafe('SELECT * FROM "kingdoms" WHERE "user_id" = ? AND "slot_index" = 0 LIMIT 1', [player.id]).execute() as unknown as RawKingdom[])[0]
  if (!myK) throw new RoomError('Found your Eternal Capital first.', 422)

  const now = new Date()
  const nowIso = now.toISOString()
  const cleanScore = sanitizeFiniteInt(fields.score, 0, 500_000)
  const cleanDuration = sanitizeFiniteInt(fields.durationSeconds, 0, 864_000)
  const winner: 'attacker' | 'defender' = fields.outcome === 'won' ? 'attacker' : 'defender'
  if (winner === 'attacker' && cleanDuration < 45) {
    throw new RoomError('Live Siege battle duration is below minimum plausible combat time (45s).', 422)
  }
  if (fields.replayJson && fields.replayJson.trim()) {
    const verified = verifySubmittedReplayJson(fields.replayJson)
    if (!verified.ok) {
      throw new RoomError(verified.reason || 'Live Siege replay failed deterministic engine verification.', 422)
    }
  }
  const atkMeta = safeUserMeta(player.id)
  let reportId = 0
  let loot: Partial<KingdomStock> = {}
  let shieldGrantedUntil = ''
  let regionToFlush = 0
  let liveRaidEvent: { reportId: number, attackerUserId: number, defenderUserId: number, attackerName: string, defenderName: string, winner: 'attacker' | 'defender', summary: string } | null = null

  await transaction(async () => {
    // K14: Verify kingdom_id, single-use token, and real server elapsed time (>= 45s in non-test environments)
    const token = String(fields.sessionToken || '').trim()
    if (!token) {
      throw new RoomError('Missing Live Siege session token. Launch a siege from the World Atlas first.', 422)
    }
    const sessRows = await db.unsafe(
      'SELECT "started_at", "kingdom_id" FROM "live_siege_sessions" WHERE "token" = ? AND "user_id" = ? AND "target_type" = ? AND "target_id" = ? AND "consumed_at" = \'\' AND "expires_at" > ? LIMIT 1',
      [token, player.id, fields.targetType, fields.targetId, nowIso],
    ).execute() as unknown as { started_at?: string, kingdom_id?: number }[]
    const sess = sessRows[0]
    if (!sess) {
      throw new RoomError('Invalid, expired, or already-claimed Live Siege session. Launch a fresh siege from the World Atlas.', 409)
    }
    if (Number(sess.kingdom_id) !== Number(myK.id)) {
      throw new RoomError('Live Siege session does not match the attacking Capital.', 403)
    }
    const isTestEnv = String(process.env.NODE_ENV || '').toLowerCase() === 'test'
    if (!isTestEnv && winner === 'attacker' && sess.started_at) {
      const elapsedMs = now.getTime() - Date.parse(sess.started_at)
      if (Number.isFinite(elapsedMs) && elapsedMs < 45_000) {
        throw new RoomError('Live Siege finished faster than real-time battle minimum (45s).', 422)
      }
    }
    const claim = await db.unsafe(
      'UPDATE "live_siege_sessions" SET "consumed_at" = ? WHERE "token" = ? AND "user_id" = ? AND "kingdom_id" = ? AND "target_type" = ? AND "target_id" = ? AND "consumed_at" = \'\' AND "expires_at" > ?',
      [nowIso, token, player.id, myK.id, fields.targetType, fields.targetId, nowIso],
    ).execute()
    if (mutationCount(claim) <= 0) {
      throw new RoomError('Invalid, expired, or already-claimed Live Siege session. Launch a fresh siege from the World Atlas.', 409)
    }

    if (fields.targetType === 'landmark') {
      const srcRec = await reconcileKingdomNow(myK.id, now)
      const srcStock = { ...srcRec.sim.exactStock }
      const lm = (await db.unsafe('SELECT * FROM "world_landmarks" WHERE "id" = ? LIMIT 1', [fields.targetId]).execute() as unknown as RawLandmark[])[0]
      if (!lm) throw new RoomError('Landmark not found.', 404)
      if (lm.owner_user_id === player.id) throw new RoomError('You already control this landmark.', 409)
      if (atkMeta.guildTag && lm.owner_guild_tag && lm.owner_guild_tag.toUpperCase() === atkMeta.guildTag) {
        throw new RoomError('Cannot capture a landmark held by your own guild.', 409)
      }
      if (lm.shield_until && Date.parse(lm.shield_until) > now.getTime()) {
        throw new RoomError('Landmark is currently protected by a 4-hour capture shield.', 409)
      }
      if (lm.respawns_at && Date.parse(lm.respawns_at) > now.getTime()) {
        throw new RoomError('Ashen Camp is regrouping and cannot be raided again yet.', 409)
      }
      if (winner === 'attacker') {
        loot = {
          planks: Math.round(140 * lm.tier * 1.2),
          stone: Math.round(110 * lm.tier * 1.2),
          gold: Math.round(12 * lm.tier * 1.2),
          relicShards: Math.max(2, lm.tier),
        }
        for (const [gk, gv] of Object.entries(loot)) {
          if (gv && gk in srcStock) {
            const cap = storageCapForGood(srcRec.sim.storageCap, gk as KingdomGood)
            srcStock[gk as KingdomGood] = Math.min(cap, srcStock[gk as KingdomGood] + gv)
          }
        }
        await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "raids_won" = "raids_won" + 1, "honor_points" = "honor_points" + 20, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(srcStock), nowIso, myK.id]).execute()
        if (lm.kind === 'barbarian_camp') {
          await db.unsafe('UPDATE "world_landmarks" SET "respawns_at" = ?, "updated_at" = ? WHERE "id" = ?', [new Date(now.getTime() + 3 * 3_600_000).toISOString(), nowIso, lm.id]).execute()
          regionToFlush = lm.region_id
        }
        else {
          await db.unsafe(
            'UPDATE "world_landmarks" SET "owner_user_id" = ?, "owner_kingdom_id" = ?, "owner_guild_tag" = ?, "shield_until" = ?, "updated_at" = ? WHERE "id" = ?',
            [player.id, myK.id, atkMeta.guildTag, new Date(now.getTime() + 4 * 3_600_000).toISOString(), nowIso, lm.id],
          ).execute()
          if (lm.kind === 'regional_monument' || lm.kind === 'world_wonder') {
            await db.unsafe(
              'UPDATE "world_regions" SET "monument_owner_guild_tag" = ?, "monument_captured_at" = ?, "updated_at" = ? WHERE "id" = ?',
              [atkMeta.guildTag, nowIso, nowIso, lm.region_id],
            ).execute()
          }
          regionToFlush = lm.region_id
        }
        if (atkMeta.guildTag) addGuildWeeklyCampaignPoints(atkMeta.guildTag, 40, now)
      }
      const rounds = [{ round: 1, phase: 'live-siege', summary: `Live Settlers III Siege at ${lm.name}: ${winner === 'attacker' ? 'Commander Victory (+20% Spoils!)' : 'Repelled by garrison'} (${cleanScore.toLocaleString('en-US')} pts, ${cleanDuration}s).`, attackerPower: cleanScore, defenderPower: lm.tier * 500 }]
      const repIns = await db.unsafe(
        `INSERT INTO "raid_reports" ("march_id", "kind", "attacker_user_id", "defender_user_id", "attacker_kingdom_id", "defender_kingdom_id", "target_landmark_id", "attacker_name", "defender_name", "winner", "seed", "rounds_json", "loot_json", "honor_delta", "created_at", "updated_at")
         VALUES (0, 'live_siege', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING "id"`,
        [player.id, lm.owner_user_id, myK.id, lm.owner_kingdom_id, lm.id, atkMeta.name, lm.name, winner, lm.seed, JSON.stringify(rounds), JSON.stringify(loot), winner === 'attacker' ? 20 : -5, nowIso, nowIso],
      ).execute() as unknown as { id: number }[]
      reportId = Number(repIns[0]?.id ?? 0)
    }
    else {
      // Deadlock-safe ascending ID reconciliation
      const orderedIds = [myK.id, fields.targetId].sort((a, b) => a - b)
      const recs = new Map<number, Awaited<ReturnType<typeof reconcileKingdomNow>>>()
      for (const id of orderedIds) recs.set(id, await reconcileKingdomNow(id, now))
      const srcRec = recs.get(myK.id)!
      const defRec = recs.get(fields.targetId)!
      const srcStock = { ...srcRec.sim.exactStock }
      const def = defRec.kingdom
      const defMeta = safeUserMeta(def.user_id)
      if (atkMeta.guildTag && defMeta.guildTag && atkMeta.guildTag !== defMeta.guildTag) {
        const [ga, gb] = [atkMeta.guildTag, defMeta.guildTag].sort()
        const dip = await db.unsafe('SELECT "stance", "accepted_at" FROM "guild_diplomacies" WHERE "guild_a" = ? AND "guild_b" = ? LIMIT 1', [ga, gb]).execute() as unknown as { stance?: string, accepted_at?: string }[]
        if (dip[0]?.stance === 'allied' && dip[0]?.accepted_at) {
          throw new RoomError(`Cannot complete Live Siege against Allied guild [${defMeta.guildTag}].`, 409)
        }
      }
      const lastPair = await db.unsafe(
        'SELECT "created_at" FROM "raid_reports" WHERE "attacker_user_id" = ? AND "defender_user_id" = ? AND "kind" IN (\'raid\', \'rally_attack\', \'live_siege\') ORDER BY "id" DESC LIMIT 1',
        [player.id, def.user_id],
      ).execute() as unknown as { created_at: string }[]
      const elig = validateRaidEligibility({
        attackerUserId: player.id,
        attackerAge: myK.age,
        attackerPeacefulMode: Boolean(myK.peaceful_mode),
        defenderUserId: def.user_id,
        defenderAge: def.age,
        defenderPeacefulMode: Boolean(def.peaceful_mode),
        defenderNoviceShieldUntil: def.novice_shield_until,
        defenderPeaceShieldUntil: def.peace_shield_until,
        lastRaidByAttackerAt: lastPair[0]?.created_at,
        attackerGuildTag: atkMeta.guildTag,
        defenderGuildTag: defMeta.guildTag,
      })
      if (!elig.allowed) throw new RoomError(elig.reason || 'Target is currently shielded against Live Sieges.', 409)
      if (elig.dropsAttackerShield) {
        await db.unsafe('UPDATE "kingdoms" SET "peace_shield_until" = \'\', "novice_shield_until" = \'\' WHERE "id" = ?', [myK.id]).execute()
      }
      const defStock = { ...defRec.sim.exactStock }
      let shieldUntil = def.peace_shield_until
      const revengeExpires = new Date(now.getTime() + 48 * 3_600_000).toISOString()

      if (winner === 'attacker') {
        const floor = defRec.sim.vaultFloorPerGood
        for (const good of ['planks', 'stone', 'iron', 'gold'] as const) {
          const gFloor = good === 'gold' ? Math.round(floor * 0.12) : good === 'iron' ? Math.round(floor * 0.4) : floor
          const avail = Math.max(0, Math.floor(defStock[good]) - gFloor)
          const taken = Math.min(240, Math.floor(avail * 0.25))
          if (taken > 0) {
            defStock[good] = Math.max(0, defStock[good] - taken)
            const bonus = Math.round(taken * 1.2)
            const cap = storageCapForGood(srcRec.sim.storageCap, good)
            srcStock[good] = Math.min(cap, srcStock[good] + bonus)
            loot[good] = bonus
          }
        }
        srcStock.relicShards = Math.min(storageCapForGood(srcRec.sim.storageCap, 'relicShards'), srcStock.relicShards + 2)
        shieldUntil = new Date(now.getTime() + 12 * 3_600_000).toISOString()
        shieldGrantedUntil = shieldUntil
        regionToFlush = def.region_id
        await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "peace_shield_until" = ?, "honor_points" = MAX(0, "honor_points" - 8), "updated_at" = ? WHERE "id" = ?', [JSON.stringify(defStock), shieldUntil, nowIso, def.id]).execute()
        await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "raids_won" = "raids_won" + 1, "honor_points" = "honor_points" + 35, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(srcStock), nowIso, myK.id]).execute()
        if (atkMeta.guildTag) {
          const isRivalLive = areRivalGuilds(atkMeta.guildTag, defMeta.guildTag)
          addGuildWeeklyCampaignPoints(atkMeta.guildTag, isRivalLive ? 60 : 35, now)
          if (isRivalLive && defMeta.guildTag) {
            const { recordRivalGuildWarClash } = await import('./Endgame')
            void recordRivalGuildWarClash(atkMeta.guildTag, defMeta.guildTag, 60).catch(() => {})
          }
        }
        const liveRaidTotal = db.unsafe('SELECT COALESCE(SUM("raids_won"), 0) AS total FROM "kingdoms" WHERE "user_id" = ?', [player.id]).execute() as unknown as { total: number }[]
        if (Number(liveRaidTotal?.[0]?.total ?? 0) >= 25) {
          void syncPlayerDeeds(player, { 'prestige-warlord-25': nowIso }, 'empire', { trustedServer: true }).catch(() => {})
        }
      }
      else {
        await db.unsafe('UPDATE "kingdoms" SET "raids_defended" = "raids_defended" + 1, "honor_points" = "honor_points" + 25, "updated_at" = ? WHERE "id" = ?', [nowIso, def.id]).execute()
        await db.unsafe('UPDATE "kingdoms" SET "honor_points" = MAX(0, "honor_points" - 10), "updated_at" = ? WHERE "id" = ?', [nowIso, myK.id]).execute()
      }
      const summaryText = `Live Settlers III Siege of ${def.name}: ${winner === 'attacker' ? 'Commander Victory (+20% Live Spoils, 12h Peace Shield granted!)' : 'Citadel Held'} (${cleanScore.toLocaleString('en-US')} pts).`
      const rounds = [{ round: 1, phase: 'live-siege', summary: summaryText, attackerPower: cleanScore, defenderPower: def.power_score }]
      const repIns = await db.unsafe(
        `INSERT INTO "raid_reports" ("march_id", "kind", "attacker_user_id", "defender_user_id", "attacker_kingdom_id", "defender_kingdom_id", "attacker_name", "defender_name", "winner", "seed", "rounds_json", "loot_json", "honor_delta", "shield_granted_until", "revenge_expires_at", "created_at", "updated_at")
         VALUES (0, 'live_siege', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING "id"`,
        [player.id, def.user_id, myK.id, def.id, atkMeta.name, defMeta.name, winner, def.id * 4099, JSON.stringify(rounds), JSON.stringify(loot), winner === 'attacker' ? 35 : -10, shieldUntil, revengeExpires, nowIso, nowIso],
      ).execute() as unknown as { id: number }[]
      reportId = Number(repIns[0]?.id ?? 0)
      liveRaidEvent = {
        reportId,
        attackerUserId: player.id,
        defenderUserId: def.user_id,
        attackerName: atkMeta.name,
        defenderName: defMeta.name,
        winner,
        summary: summaryText,
      }
    }
  })

  if (regionToFlush > 0) await flushRegionCache(regionToFlush)
  if (liveRaidEvent) dispatch('kingdom:raid-resolved', liveRaidEvent)
  if (winner === 'attacker') {
    awardSeasonRenown(player.id, 75, 'live-siege-win')
    incrementCommunityGoal('raids_won', 1)
    incrementWeeklyDecreeStep(player.id, 'raids_or_expeditions', 1)
    await syncContractProgress(player, { kingdomRaidsCompleted: 1 }, undefined, { trustedServer: true })
    await syncPlayerDeeds(player, { 'first-raid-victory': nowIso }, 'empire', { trustedServer: true })
  }

  return { ok: true, reportId, winner, loot, shieldGrantedUntil }
}

/** Joins an active Guild Rally Horn march, recording contributor splits so surviving troops & loot return cleanly to each contributor! */
export async function joinGuildRallyMarch(
  player: { id: number, name: string },
  marchId: number,
  fields: { sourceKingdomId: number, units: unknown },
) {
  ensureKingdomTables()
  const srcK = requireOwnedKingdom(player.id, fields.sourceKingdomId)
  if (srcK.peaceful_mode) throw new RoomError('Switch off Peaceful Governor mode to join a Guild War Rally.', 422)
  const myTag = safeUserMeta(player.id).guildTag
  if (!myTag) throw new RoomError('Join a Guild [TAG] to join a Guild Rally.', 422)
  const now = new Date()
  const nowIso = now.toISOString()

  await transaction(async () => {
    const mRows = await db.unsafe('SELECT * FROM "world_marches" WHERE "id" = ? AND "kind" = \'rally_attack\' AND "status" = \'rallying\' LIMIT 1', [marchId]).execute() as unknown as Array<RawMarch & { rally_contributions_json?: string, rally_closes_at?: string }>
    const march = mRows[0]
    if (!march) throw new RoomError('Guild Rally not found or already departed.', 404)
    const rallyOwnerTag = safeUserMeta(march.user_id).guildTag
    let alliedRally = rallyOwnerTag === myTag
    if (!alliedRally && rallyOwnerTag && myTag) {
      const [ga, gb] = [myTag, rallyOwnerTag].sort()
      const dipRows = await db.unsafe(
        'SELECT "stance", "accepted_at" FROM "guild_diplomacies" WHERE "guild_a" = ? AND "guild_b" = ? LIMIT 1',
        [ga, gb],
      ).execute() as unknown as { stance?: string, accepted_at?: string }[]
      alliedRally = dipRows?.[0]?.stance === 'allied' && Boolean(dipRows[0].accepted_at)
    }
    if (!alliedRally) throw new RoomError('This rally belongs to another guild (sign an Allied Pact to join joint rallies).', 403)
    const closesAt = march.rally_closes_at ? Date.parse(march.rally_closes_at) : (Date.parse(march.departs_at) + 300_000)
    if (Date.parse(march.arrives_at) <= now.getTime() || (Number.isFinite(closesAt) && closesAt <= now.getTime())) {
      throw new RoomError('Rally horn window has already closed.', 409)
    }

    const rec = await reconcileKingdomNow(srcK.id, now)
    const garrison = parseGarrison(rec.kingdom.garrison_json)
    const rallyUnits = parseGarrison(march.units_json)
    const raw = (fields.units && typeof fields.units === 'object' ? fields.units : {}) as Partial<GarrisonComposition>
    const contributed = EMPTY_GARRISON()
    let added = 0
    for (const k of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege'] as const) {
      const n = sanitizeFiniteInt(raw[k] ?? 0, 0, 500)
      if (n > garrison[k]) throw new RoomError(`Not enough ${k} in garrison.`, 422)
      garrison[k] -= n
      rallyUnits[k] += n
      contributed[k] = n
      added += n
    }
    if (added < 1) throw new RoomError('Commit at least 1 combat soldier to the Guild Rally.', 422)

    const contribs = parseJson<Array<{ userId: number, sourceKingdomId: number, units: GarrisonComposition }>>(String(march.rally_contributions_json || '[]'), [])
    contribs.push({ userId: player.id, sourceKingdomId: srcK.id, units: contributed })

    // Drop joiner's Peace/Novice shield when joining an aggressive PvP Guild Rally
    await db.unsafe(
      'UPDATE "kingdoms" SET "garrison_json" = ?, "peace_shield_until" = \'\', "novice_shield_until" = \'\', "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(garrison), nowIso, srcK.id],
    ).execute()
    await db.unsafe(
      'UPDATE "world_marches" SET "units_json" = ?, "rally_contributions_json" = ?, "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(rallyUnits), JSON.stringify(contribs), nowIso, march.id],
    ).execute()
  })

  return getKingdomStateFor(player)
}

/** Two-way mutual Guild Diplomacy (founder/officer-gated; allied requires acceptance by BOTH guilds; notifies target guild!). */
export async function setGuildDiplomacyStance(
  player: { id: number, name: string },
  fields: { targetGuildTag: string, stance: 'allied' | 'neutral' | 'rival' },
) {
  ensureKingdomTables()
  const myTag = safeUserMeta(player.id).guildTag
  const otherTag = String(fields.targetGuildTag || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5)
  if (!myTag) throw new RoomError('Set a Guild [TAG] on your profile first.', 422)
  if (!otherTag || otherTag === myTag) throw new RoomError('Choose another guild [TAG] for diplomacy.', 422)
  // K13 + O7: Gate diplomacy to Guild Founder or Officer
  const role = getGuildMemberRole(myTag, player.id)
  if (role !== 'founder' && role !== 'officer') {
    throw new RoomError('Only a Guild Founder or Officer may declare alliances or rivalries.', 403)
  }
  const [ga, gb] = [myTag, otherTag].sort()
  const nowIso = new Date().toISOString()

  const existing = (await db.unsafe(
    'SELECT "stance", "pending_from_guild", "accepted_at" FROM "guild_diplomacies" WHERE "guild_a" = ? AND "guild_b" = ? LIMIT 1',
    [ga, gb],
  ).execute() as unknown as Array<{ stance?: string, pending_from_guild?: string, accepted_at?: string }>)[0]

  let pendingFrom = ''
  let acceptedAt = ''
  if (fields.stance === 'allied') {
    if (existing?.stance === 'allied' && (existing.accepted_at || (existing.pending_from_guild && existing.pending_from_guild !== myTag))) {
      acceptedAt = existing.accepted_at || nowIso
      pendingFrom = ''
    }
    else {
      pendingFrom = myTag
      acceptedAt = ''
    }
  }

  await db.unsafe(
    `INSERT INTO "guild_diplomacies" ("guild_a", "guild_b", "stance", "pending_from_guild", "accepted_at", "updated_by_user_id", "updated_at")
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT("guild_a", "guild_b") DO UPDATE SET
       "stance" = excluded."stance",
       "pending_from_guild" = excluded."pending_from_guild",
       "accepted_at" = excluded."accepted_at",
       "updated_by_user_id" = excluded."updated_by_user_id",
       "updated_at" = excluded."updated_at"`,
    [ga, gb, fields.stance, pendingFrom, acceptedAt, player.id, nowIso],
  ).execute()

  // K18 + O7: Notify target guild via Royal Herald inbox+push and post diplomacy banner to Guild Chat
  try {
    const targetMembers = await db.unsafe('SELECT "user_id" FROM "player_profiles" WHERE UPPER(TRIM("guild_tag")) = ? LIMIT 50', [otherTag]).execute() as unknown as { user_id: number }[]
    const title = fields.stance === 'rival'
      ? `⚔ [${myTag}] declared Rivalry against [${otherTag}]!`
      : acceptedAt
        ? `🤝 Alliance Sealed between [${myTag}] and [${otherTag}]!`
        : pendingFrom
          ? `📜 [${myTag}] proposed a Guild Alliance with [${otherTag}]`
          : `🕊 [${myTag}] set relations with [${otherTag}] to Neutral`
    const body = fields.stance === 'rival'
      ? 'Raids between rival guilds earn 2× Frontier War Points with a 6h cooldown.'
      : acceptedAt
        ? 'Your guilds now enjoy mutual raid immunity and allied reinforcement access!'
        : pendingFrom
          ? 'Open the Guild Wonder tab to accept or decline the Alliance proposal.'
          : 'Previous alliance or rivalry terms have ended.'
    postGuildSystemBanner(myTag, title)
    postGuildSystemBanner(otherTag, title)
    ensureEngagementBroadcastHub()
    for (const m of targetMembers) {
      const uid = Number(m.user_id)
      if (!uid) continue
      await useDatabase().send({
        userId: uid,
        type: 'guild.diplomacy',
        data: { title, body, url: '/kingdom?tab=wonder' },
        idempotencyKey: `guild-dip:${ga}:${gb}:${fields.stance}:${nowIso.slice(0, 16)}:${uid}`,
      })
      if (fields.stance === 'rival' || pendingFrom || acceptedAt) {
        await dispatchUserPush(uid, 'guild_rallies', { title, body, url: '/kingdom?tab=wonder', tag: `guild-dip-${ga}-${gb}` }).catch(() => {})
      }
    }
  }
  catch { /* non-blocking */ }

  return { ok: true, guildA: ga, guildB: gb, stance: fields.stance, pending: Boolean(pendingFrom), accepted: Boolean(acceptedAt) }
}

/** S9 + Q10: Update Guild Citadel MOTD and optional HTTPS Discord/Slack Rally Horn webhook (Founders & Officers only). */
export async function updateGuildCitadelSettings(
  player: { id: number, name: string },
  fields: { motd?: string, webhookUrl?: string },
) {
  ensureKingdomTables()
  const meta = safeUserMeta(player.id)
  if (!meta.guildTag) throw new RoomError('Join or create a Guild [TAG] first.', 422)
  const role = getGuildMemberRole(meta.guildTag, player.id)
  if (role !== 'founder' && role !== 'officer') {
    throw new RoomError('Only Guild Founders and Officers can update the Guild MOTD or Rally Webhook.', 403)
  }
  ensureGuildCitadel(meta.guildTag)
  const updates: string[] = []
  const params: unknown[] = []
  if (fields.motd !== undefined) {
    const cleanMotd = assertCleanUgcText(String(fields.motd ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200), 'Guild MOTD')
    updates.push('"motd" = ?')
    params.push(cleanMotd)
  }
  if (fields.webhookUrl !== undefined) {
    if (role !== 'founder') {
      throw new RoomError('Only the Guild Founder can configure the Guild Rally Horn webhook URL.', 403)
    }
    const rawUrl = String(fields.webhookUrl ?? '').trim()
    if (rawUrl && !isAllowedWebhookUrl(rawUrl)) {
      throw new RoomError('Webhook URL must be a valid HTTPS Discord or Slack webhook URL.', 422)
    }
    updates.push('"webhook_url" = ?')
    params.push(rawUrl)
  }
  if (updates.length) {
    updates.push('"updated_at" = ?')
    params.push(new Date().toISOString(), meta.guildTag)
    await db.unsafe(`UPDATE "guild_citadels" SET ${updates.join(', ')} WHERE "guild_tag" = ?`, params).execute()
  }
  return { ok: true, guildCitadel: ensureGuildCitadel(meta.guildTag) }
}

/** Demolishes a non-essential active Capital building for a 50% Lv.1 resource refund and recalculates power & slots. */
export async function demolishBuilding(player: { id: number, name: string }, kingdomId: number, buildingId: number) {
  const k = requireOwnedKingdom(player.id, kingdomId)
  const now = new Date()
  const nowIso = now.toISOString()

  await transaction(async () => {
    const rec = await reconcileKingdomNow(k.id, now)
    const target = rec.buildings.find(b => b.id === buildingId)
    if (!target) throw new RoomError('Building not found in this Capital.', 404)
    if (target.status !== 'active') throw new RoomError('Wait for construction or upgrade to finish before demolishing.', 422)
    if (target.buildingType === 'castle' || target.buildingType === 'great-wonder') {
      throw new RoomError('Your Castle and Great Wonder cannot be demolished.', 422)
    }
    if (target.buildingType === 'storage-area' && rec.buildings.filter(b => b.buildingType === 'storage-area').length <= 1) {
      throw new RoomError('You must keep at least 1 Storage Vault in your Capital.', 422)
    }
    const baseCost = buildingUpgradePlan(target.buildingType, 1, k.civilization as Race).cost
    const nextStock = { ...rec.sim.exactStock }
    for (const [gk, gv] of Object.entries(baseCost)) {
      const refund = Math.floor(Number(gv || 0) * 0.5)
      if (refund > 0 && gk in nextStock) {
        const cap = storageCapForGood(rec.sim.storageCap, gk as KingdomGood)
        nextStock[gk as KingdomGood] = Math.min(cap, nextStock[gk as KingdomGood] + refund)
      }
    }
    await db.unsafe('DELETE FROM "kingdom_buildings" WHERE "id" = ? AND "kingdom_id" = ?', [buildingId, k.id]).execute()
    const remaining = rec.buildings.filter(b => b.id !== buildingId)
    const resLv = remaining.filter(b => b.buildingType === 'residence' && b.status === 'active').reduce((s, b) => s + b.level, 0)
    const homeAscension = await getHomelandAscensionLevel(player.id, rec.kingdom.ascension_level)
    const nextSlots = (resLv >= 5 ? 3 : 2) + (homeAscension >= 2 ? 1 : 0)
    const nextPower = computeKingdomPower(remaining, parseGarrison(rec.kingdom.garrison_json), rec.techLevels, rec.kingdom.age)
    await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "builder_slots" = ?, "power_score" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextStock), nextSlots, nextPower, nowIso, k.id]).execute()
  })

  return getKingdomStateFor(player)
}

/** Relocates an active building to an empty Capital plot (422 on out-of-bounds coordinates). */
export async function relocateBuilding(
  player: { id: number, name: string },
  kingdomId: number,
  buildingId: number,
  coords: { gridX: number, gridY: number },
) {
  const k = requireOwnedKingdom(player.id, kingdomId)
  const now = new Date()
  const nowIso = now.toISOString()

  await transaction(async () => {
    const rec = await reconcileKingdomNow(k.id, now)
    const target = rec.buildings.find(b => b.id === buildingId)
    if (!target) throw new RoomError('Building not found in this Capital.', 404)
    if (target.status !== 'active') throw new RoomError('Wait for construction to finish before relocating.', 422)
    const gx = Math.floor(Number(coords.gridX))
    const gy = Math.floor(Number(coords.gridY))
    if (!Number.isFinite(gx) || !Number.isFinite(gy) || gx < 0 || gy < 0 || gx >= rec.kingdom.grid_size || gy >= rec.kingdom.grid_size) {
      throw new RoomError(`Coordinates (${coords.gridX}, ${coords.gridY}) are outside your ${rec.kingdom.grid_size}×${rec.kingdom.grid_size} Capital grid.`, 422)
    }
    const occupied = rec.buildings.some(b => b.gridX === gx && b.gridY === gy)
    if (occupied) throw new RoomError(`Plot (${gx}, ${gy}) is already occupied.`, 409)
    // Free in Age I, modest Plank/Stone relocation fee in Age II+
    if (rec.kingdom.age >= 2) {
      const fee = { planks: 10 * target.level, stone: 8 * target.level }
      const nextStock = assertAndDeductCost(rec.sim.exactStock, fee)
      await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextStock), nowIso, k.id]).execute()
    }
    await db.unsafe(
      'UPDATE "kingdom_buildings" SET "grid_x" = ?, "grid_y" = ?, "updated_at" = ? WHERE "id" = ? AND "kingdom_id" = ?',
      [gx, gy, nowIso, buildingId, k.id],
    ).execute()
  })

  return getKingdomStateFor(player)
}

/** Promotes Capital Garrison to Settlers III Veteran Rank 2 or 3 (+15% combat power/rank; requires active Barracks). */
export async function promoteCapitalVeterans(player: { id: number, name: string }, kingdomId: number) {
  const k = requireOwnedKingdom(player.id, kingdomId)
  const now = new Date()
  const nowIso = now.toISOString()

  await transaction(async () => {
    const rec = await reconcileKingdomNow(k.id, now)
    const hasBarracks = rec.buildings.some(b => b.buildingType === 'barracks' && b.status === 'active')
    if (!hasBarracks) throw new RoomError('Construct an active Barracks before promoting Capital Veterans.', 422)
    const curRank = Number((rec.kingdom as unknown as { veteran_rank?: number }).veteran_rank ?? 1)
    if (curRank >= 3) throw new RoomError('Capital garrison is already at maximum Veteran Rank 3!', 422)
    const cost = veteranPromotionCost(curRank)
    const nextStock = assertAndDeductCost(rec.sim.exactStock, { weapons: cost.weapons, manna: cost.manna, gold: cost.gold })
    await db.unsafe(
      'UPDATE "kingdoms" SET "stock_json" = ?, "veteran_rank" = ?, "updated_at" = ? WHERE "id" = ?',
      [JSON.stringify(nextStock), cost.nextRank, nowIso, k.id],
    ).execute()
  })

  return getKingdomStateFor(player)
}

/** Searches empires across the infinite spiral World Atlas by name, commander handle, or Guild [TAG]. */
export async function searchWorldEmpires(query: string, limit = 15) {
  ensureKingdomTables()
  const q = query.trim().toLowerCase()
  if (!q) return { results: [] }
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`
  let hasUsersTable = false
  try {
    const tbl = await db.unsafe(`SELECT "name" FROM sqlite_master WHERE type = 'table' AND "name" = 'users' LIMIT 1`).execute() as unknown as Array<{ name: string }>
    hasUsersTable = tbl.length > 0
  }
  catch { hasUsersTable = false }
  const rows = await db.unsafe(
    hasUsersTable
      ? `SELECT k."id", k."name", k."civilization", k."age", k."power_score", k."world_x", k."world_y",
                r."rx", r."ry", r."name" AS region_name,
                COALESCE(p."display_name", u."name", 'Commander') AS commander_name, p."handle", p."guild_tag"
         FROM "kingdoms" k
         JOIN "world_regions" r ON r."id" = k."region_id"
         LEFT JOIN "player_profiles" p ON p."user_id" = k."user_id"
         LEFT JOIN "users" u ON u."id" = k."user_id"
         WHERE LOWER(k."name") LIKE ? ESCAPE '\\' OR LOWER(COALESCE(p."handle", '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(p."display_name", '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(p."guild_tag", '')) LIKE ? ESCAPE '\\'
         ORDER BY k."power_score" DESC
         LIMIT ?`
      : `SELECT k."id", k."name", k."civilization", k."age", k."power_score", k."world_x", k."world_y",
                r."rx", r."ry", r."name" AS region_name,
                COALESCE(p."display_name", 'Commander') AS commander_name, p."handle", p."guild_tag"
         FROM "kingdoms" k
         JOIN "world_regions" r ON r."id" = k."region_id"
         LEFT JOIN "player_profiles" p ON p."user_id" = k."user_id"
         WHERE LOWER(k."name") LIKE ? ESCAPE '\\' OR LOWER(COALESCE(p."handle", '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(p."display_name", '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(p."guild_tag", '')) LIKE ? ESCAPE '\\'
         ORDER BY k."power_score" DESC
         LIMIT ?`,
    [like, like, like, like, Math.max(1, Math.min(30, limit))],
  ).execute() as unknown as Array<{
    id: number, name: string, civilization: Race, age: number, power_score: number, world_x: number, world_y: number
    rx: number, ry: number, region_name: string, commander_name: string, handle?: string, guild_tag?: string
  }>
  return {
    results: rows.map(r => ({
      kingdomId: Number(r.id),
      name: r.name,
      civilization: r.civilization,
      age: Number(r.age),
      powerScore: Number(r.power_score),
      worldX: Number(r.world_x),
      worldY: Number(r.world_y),
      rx: Number(r.rx),
      ry: Number(r.ry),
      regionName: r.region_name,
      commanderName: r.commander_name,
      handle: r.handle || '',
      guildTag: String(r.guild_tag || '').trim().toUpperCase(),
    })),
  }
}

/** Weekly Guild Frontier Leaderboard ranked by `weekly_campaign_points`, Wonder Stage, and Regional Monuments held. */
export async function listGuildLeaderboard(limit = 20) {
  ensureKingdomTables()
  const cleanLimit = Math.max(1, Math.min(50, Math.round(limit || 20)))
  const weekKey = utcIsoWeekKey()
  const rows = await db.unsafe(
    `SELECT c."guild_tag", c."wonder_name", c."wonder_stage", c."weekly_campaign_points", c."weekly_campaign_week_key", c."festival_ends_at",
            (SELECT COUNT(*) FROM "world_regions" r WHERE UPPER(r."monument_owner_guild_tag") = c."guild_tag") AS monuments_held,
            (SELECT COUNT(*) FROM "player_profiles" p WHERE UPPER(TRIM(p."guild_tag")) = c."guild_tag") AS member_count
     FROM "guild_citadels" c
     ORDER BY (CASE WHEN c."weekly_campaign_week_key" = ? THEN c."weekly_campaign_points" ELSE 0 END) DESC, c."wonder_stage" DESC
     LIMIT ?`,
    [weekKey, cleanLimit],
  ).execute() as unknown as Array<{
    guild_tag: string
    wonder_name: string
    wonder_stage: number
    weekly_campaign_points: number
    weekly_campaign_week_key: string
    festival_ends_at: string
    monuments_held: number
    member_count: number
  }>
  return rows.map((r, idx) => ({
    rank: idx + 1,
    guildTag: r.guild_tag,
    wonderName: r.wonder_name,
    wonderStage: Number(r.wonder_stage || 1),
    weeklyPoints: r.weekly_campaign_week_key === weekKey ? Number(r.weekly_campaign_points || 0) : 0,
    monumentsHeld: Number(r.monuments_held || 0),
    memberCount: Number(r.member_count || 0),
    festivalActive: Boolean(r.festival_ends_at && Date.parse(r.festival_ends_at) > Date.now()),
  }))
}

export function listEmpireLeaderboard(limit = 30) {
  ensureKingdomTables()
  const rows = db.unsafe(
    `SELECT k."id", k."user_id", k."name", k."civilization", k."age", k."ascension_level", k."power_score", k."honor_points", k."raids_won", k."raids_defended",
            COALESCE(p."display_name", u."name", 'Commander') AS commander_name, p."handle", p."guild_tag"
     FROM "kingdoms" k
     LEFT JOIN "player_profiles" p ON p."user_id" = k."user_id"
     LEFT JOIN "users" u ON u."id" = k."user_id"
     WHERE k."slot_index" = 0
     ORDER BY k."power_score" DESC, k."honor_points" DESC
     LIMIT ?`,
    [Math.max(1, Math.min(100, limit))],
  ).execute() as unknown as Array<RawKingdom & { commander_name?: string, handle?: string, guild_tag?: string }>
  return {
    empires: rows.map((r, i) => ({
      rank: i + 1,
      kingdomId: Number(r.id),
      name: r.name,
      commanderName: String(r.commander_name || 'Commander'),
      handle: r.handle ? String(r.handle) : undefined,
      guildTag: String(r.guild_tag || '').trim().toUpperCase().slice(0, 5),
      civilization: r.civilization as Race,
      age: Number(r.age),
      ascensionLevel: Number(r.ascension_level),
      powerScore: Number(r.power_score),
      honorPoints: Number(r.honor_points),
      raidsWon: Number(r.raids_won),
      raidsDefended: Number(r.raids_defended),
    })),
  }
}
