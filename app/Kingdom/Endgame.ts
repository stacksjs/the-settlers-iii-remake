import { db, mutationCount } from '@stacksjs/database'
import { transaction } from '@stacksjs/orm'
import { utcDateKey } from '../../resources/game/daily-challenge'
import { utcIsoWeekKey } from '../../resources/game/daily-contracts'
import { EMPTY_GARRISON, storageCapForGood, type GarrisonComposition, type KingdomGood, type KingdomStock } from '@stacksjs/ts-game-engine/kingdom/kingdom-sim'
import { postWorldBossVictoryWebhook } from '../Engagement/CommunityWebhooks'
import { isLiveOpsFlagActiveSync } from '../Engagement/Flags'
import { awardSeasonRenown, grantOrBankEmpireCrate, syncPlayerDeeds } from '../Engagement/Store'
import { RoomError } from '../Multiplayer/Room'
import { postGuildSystemBanner } from '../Social/Store'
import { ensureKingdomTables, getKingdomStateFor, reconcileKingdomNow } from './Store'

let endgameSchemaReady = false

export function resetEndgameSchemaCache(): void {
  endgameSchemaReady = false
}

export function ensureEndgameTables(): void {
  if (endgameSchemaReady) return
  ensureKingdomTables()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "world_bosses" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "boss_key" TEXT NOT NULL UNIQUE,
      "name" TEXT NOT NULL,
      "max_hp" INTEGER NOT NULL,
      "current_hp" INTEGER NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'active',
      "milestones_paid_json" TEXT NOT NULL DEFAULT '[]',
      "spawned_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "ends_at" TEXT NOT NULL,
      "defeated_at" TEXT NOT NULL DEFAULT ''
    )
  `).execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "world_boss_contributions" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "boss_id" INTEGER NOT NULL,
      "user_id" INTEGER NOT NULL,
      "player_name" TEXT NOT NULL DEFAULT 'Commander',
      "guild_tag" TEXT NOT NULL DEFAULT '',
      "damage_dealt" INTEGER NOT NULL DEFAULT 0,
      "strikes_count" INTEGER NOT NULL DEFAULT 0,
      "last_strike_at" TEXT NOT NULL DEFAULT '',
      UNIQUE("boss_id", "user_id")
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_wb_contrib_boss_dmg" ON "world_boss_contributions" ("boss_id", "damage_dealt" DESC)').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "standing_trade_routes" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "user_id" INTEGER NOT NULL,
      "source_kingdom_id" INTEGER NOT NULL,
      "target_kingdom_id" INTEGER NOT NULL,
      "good" TEXT NOT NULL,
      "amount" INTEGER NOT NULL DEFAULT 50,
      "min_reserve" INTEGER NOT NULL DEFAULT 100,
      "interval_minutes" INTEGER NOT NULL DEFAULT 60,
      "active" INTEGER NOT NULL DEFAULT 1,
      "last_dispatched_at" TEXT NOT NULL DEFAULT '',
      "last_skip_reason" TEXT NOT NULL DEFAULT '',
      "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).execute()
  db.unsafe('CREATE INDEX IF NOT EXISTS "idx_trade_routes_user_active" ON "standing_trade_routes" ("user_id", "active")').execute()

  db.unsafe(`
    CREATE TABLE IF NOT EXISTS "rival_guild_wars" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT,
      "week_key" TEXT NOT NULL,
      "guild_a" TEXT NOT NULL,
      "guild_b" TEXT NOT NULL,
      "points_a" INTEGER NOT NULL DEFAULT 0,
      "points_b" INTEGER NOT NULL DEFAULT 0,
      "settled" INTEGER NOT NULL DEFAULT 0,
      "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE("week_key", "guild_a", "guild_b")
    )
  `).execute()

  endgameSchemaReady = true
}

const BOSS_NAMES = [
  'Ashen Armada Dreadnought "Sovereign of Cinders"',
  'Ashen Armada Leviathan "Iron Maelstrom"',
  'Ashen Armada Flagship "Eclipse of the Three Gods"',
  'Ashen Armada Colossus "Tempest Breaker"',
] as const

/** T1: Ensures the weekend Ashen Armada Dreadnought World Boss is spawned when `liveops.ashen_armada_boss` is active. */
export async function ensureWeekendWorldBoss(now: Date = new Date()) {
  ensureEndgameTables()
  if (!isLiveOpsFlagActiveSync('liveops.ashen_armada_boss', now)) return null
  const weekKey = utcIsoWeekKey(now)
  const bossKey = `armada:${weekKey}`
  const existing = await db.unsafe('SELECT * FROM "world_bosses" WHERE "boss_key" = ? LIMIT 1', [bossKey]).execute() as unknown as Array<Record<string, unknown>>
  if (existing?.[0]) return existing[0]

  const hash = weekKey.split('').reduce((a, c) => a + c.charCodeAt(0), 0)
  const name = BOSS_NAMES[hash % BOSS_NAMES.length]!
  // V8: Scale World Boss HP dynamically from active 7-day kingdoms (60k floor, 2.5M cap)
  let activeCount = 50
  try {
    const cutoff = new Date(now.getTime() - 7 * 86_400_000).toISOString()
    const cntRows = await db.unsafe('SELECT COUNT(*) AS cnt FROM "kingdoms" WHERE "slot_index" = 0 AND "updated_at" >= ?', [cutoff]).execute() as unknown as { cnt: number }[]
    activeCount = Math.max(12, Number(cntRows?.[0]?.cnt ?? 12))
  }
  catch { /* fallback to default */ }
  const maxHp = Math.max(60_000, Math.min(2_500_000, activeCount * 5_000))
  const endsAt = new Date(now.getTime() + 72 * 3_600_000).toISOString()
  await db.unsafe(
    `INSERT OR IGNORE INTO "world_bosses" ("boss_key", "name", "max_hp", "current_hp", "status", "milestones_paid_json", "spawned_at", "ends_at")
     VALUES (?, ?, ?, ?, 'active', '[]', ?, ?)`,
    [bossKey, name, maxHp, maxHp, now.toISOString(), endsAt],
  ).execute()
  const created = await db.unsafe('SELECT * FROM "world_bosses" WHERE "boss_key" = ? LIMIT 1', [bossKey]).execute() as unknown as Array<Record<string, unknown>>
  return created?.[0] ?? null
}

export async function getWorldBossState(userId?: number | null, now: Date = new Date()) {
  ensureEndgameTables()
  const boss = await ensureWeekendWorldBoss(now)
  if (!boss) {
    return { active: false, boss: null, leaderboard: [], guildLeaderboard: [], myContribution: null }
  }
  const bossId = Number(boss.id)
  const lbRows = await db.unsafe(
    'SELECT "user_id", "player_name", "guild_tag", "damage_dealt", "strikes_count" FROM "world_boss_contributions" WHERE "boss_id" = ? ORDER BY "damage_dealt" DESC LIMIT 15',
    [bossId],
  ).execute() as unknown as Array<{ user_id: number, player_name: string, guild_tag: string, damage_dealt: number, strikes_count: number }>
  const guildRows = await db.unsafe(
    'SELECT "guild_tag", SUM("damage_dealt") AS total_damage, COUNT(*) AS strikers FROM "world_boss_contributions" WHERE "boss_id" = ? AND "guild_tag" != \'\' GROUP BY "guild_tag" ORDER BY total_damage DESC LIMIT 10',
    [bossId],
  ).execute() as unknown as Array<{ guild_tag: string, total_damage: number, strikers: number }>

  let myContribution: { damageDealt: number, strikesCount: number, lastStrikeAt: string } | null = null
  if (userId && userId > 0) {
    const mine = await db.unsafe(
      'SELECT "damage_dealt", "strikes_count", "last_strike_at" FROM "world_boss_contributions" WHERE "boss_id" = ? AND "user_id" = ? LIMIT 1',
      [bossId, userId],
    ).execute() as unknown as Array<{ damage_dealt: number, strikes_count: number, last_strike_at: string }>
    if (mine?.[0]) {
      myContribution = {
        damageDealt: Number(mine[0].damage_dealt || 0),
        strikesCount: Number(mine[0].strikes_count || 0),
        lastStrikeAt: String(mine[0].last_strike_at || ''),
      }
    }
  }

  const maxHp = Math.max(1, Number(boss.max_hp || 250_000))
  const currentHp = Math.max(0, Number(boss.current_hp || 0))
  return {
    active: true,
    boss: {
      id: bossId,
      bossKey: String(boss.boss_key),
      name: String(boss.name),
      maxHp,
      currentHp,
      hpPct: Math.round((currentHp / maxHp) * 100),
      status: String(boss.status),
      endsAt: String(boss.ends_at),
      defeatedAt: String(boss.defeated_at || '') || null,
    },
    leaderboard: (lbRows ?? []).map((r, i) => ({
      rank: i + 1,
      userId: Number(r.user_id),
      playerName: String(r.player_name),
      guildTag: String(r.guild_tag || ''),
      damageDealt: Number(r.damage_dealt || 0),
      strikesCount: Number(r.strikes_count || 0),
    })),
    guildLeaderboard: (guildRows ?? []).map((r, i) => ({
      rank: i + 1,
      guildTag: String(r.guild_tag),
      totalDamage: Number(r.total_damage || 0),
      strikers: Number(r.strikers || 0),
    })),
    myContribution,
  }
}

/** T1: Strikes the active Weekend World Boss with a Capital garrison sortie (30-min cooldown, zero permanent troop deaths). */
export async function strikeWorldBoss(
  player: { id: number, name: string },
  kingdomId: number,
  rawUnits: Partial<GarrisonComposition>,
  now: Date = new Date(),
) {
  ensureEndgameTables()
  const boss = await ensureWeekendWorldBoss(now)
  if (!boss) throw new RoomError('The Ashen Armada Dreadnought only sails Fri–Sun UTC (or during Live-Ops events).', 422)
  if (String(boss.status) !== 'active' || Number(boss.current_hp) <= 0) {
    throw new RoomError('The Ashen Armada Dreadnought has already been vanquished this weekend!', 409)
  }

  const bossId = Number(boss.id)
  const bossKey = String(boss.boss_key)
  const bossName = String(boss.name)
  const maxHp = Math.max(1, Number(boss.max_hp || 250_000))
  const nowIso = now.toISOString()

  let damageDealt = 0
  let remainingHp = Number(boss.current_hp)
  let newlyDefeated = false
  const milestonesAwarded: number[] = []

  await transaction(async () => {
    const kRows = await db.unsafe('SELECT * FROM "kingdoms" WHERE "id" = ? AND "user_id" = ? LIMIT 1', [kingdomId, player.id]).execute() as unknown as Array<Record<string, unknown>>
    if (!kRows?.[0]) throw new RoomError('Kingdom not found.', 404)
    const rec = await reconcileKingdomNow(kingdomId, now)
    const garrison: GarrisonComposition = { ...EMPTY_GARRISON(), ...(JSON.parse(rec.kingdom.garrison_json || '{}') as Partial<GarrisonComposition>) }

    // 15-minute sortie cooldown per commander
    const prevRows = await db.unsafe(
      'SELECT "last_strike_at" FROM "world_boss_contributions" WHERE "boss_id" = ? AND "user_id" = ? LIMIT 1',
      [bossId, player.id],
    ).execute() as unknown as { last_strike_at?: string }[]
    const lastMs = prevRows?.[0]?.last_strike_at ? Date.parse(prevRows[0].last_strike_at) : 0
    if (lastMs && now.getTime() - lastMs < 15 * 60_000) {
      const waitMin = Math.max(1, Math.ceil((15 * 60_000 - (now.getTime() - lastMs)) / 60_000))
      throw new RoomError(`Your assault fleet is regrouping. Next World Boss strike ready in ${waitMin}m.`, 429)
    }

    const units: GarrisonComposition = EMPTY_GARRISON()
    for (const k of ['swordsmen', 'archers', 'spearmen', 'priests', 'siege'] as const) {
      const req = Math.max(0, Math.min(garrison[k], Math.floor(Number(rawUnits[k] ?? garrison[k]) || 0)))
      units[k] = req
    }
    const totalCommitted = units.swordsmen + units.archers + units.spearmen + units.priests + units.siege
    if (totalCommitted < 1) throw new RoomError('Train at least 1 combat soldier to strike the World Boss.', 422)

    // Deterministic Kampfkraft-scaled strike damage (gold bars + steel tech + siege bonus)
    const goldBonus = 1 + Math.min(0.6, Math.floor(rec.sim.nextStock.gold / 5) * 0.05)
    const techBonus = 1 + (rec.techLevels['tempered-steel'] ?? 0) * 0.06
    const rawPower = units.swordsmen * 45 + units.archers * 42 + units.spearmen * 38 + units.priests * 90 + units.siege * 260
    damageDealt = Math.max(50, Math.round(rawPower * goldBonus * techBonus))

    const freshBossRows = await db.unsafe('SELECT "current_hp", "status", "milestones_paid_json" FROM "world_bosses" WHERE "id" = ? LIMIT 1', [bossId]).execute() as unknown as Array<{ current_hp: number, status: string, milestones_paid_json: string }>
    const freshBoss = freshBossRows?.[0]
    if (!freshBoss || freshBoss.status !== 'active' || freshBoss.current_hp <= 0) {
      throw new RoomError('The World Boss was just vanquished!', 409)
    }

    const prevHp = Number(freshBoss.current_hp)
    remainingHp = Math.max(0, prevHp - damageDealt)
    newlyDefeated = remainingHp === 0
    const paid = JSON.parse(freshBoss.milestones_paid_json || '[]') as number[]
    const nextPaid = [...paid]
    const dmgPctAfter = Math.floor(((maxHp - remainingHp) / maxHp) * 100)
    for (const threshold of [25, 50, 75, 100]) {
      if (dmgPctAfter >= threshold && !nextPaid.includes(threshold)) {
        nextPaid.push(threshold)
        milestonesAwarded.push(threshold)
      }
    }

    await db.unsafe(
      'UPDATE "world_bosses" SET "current_hp" = ?, "status" = ?, "milestones_paid_json" = ?, "defeated_at" = ? WHERE "id" = ?',
      [remainingHp, newlyDefeated ? 'defeated' : 'active', JSON.stringify(nextPaid), newlyDefeated ? nowIso : '', bossId],
    ).execute()

    const profRows = await db.unsafe('SELECT "display_name", "guild_tag" FROM "player_profiles" WHERE "user_id" = ? LIMIT 1', [player.id]).execute() as unknown as { display_name?: string, guild_tag?: string }[]
    const displayName = String(profRows?.[0]?.display_name || player.name || 'Commander').slice(0, 64)
    const guildTag = String(profRows?.[0]?.guild_tag || '').trim().toUpperCase().slice(0, 5)

    await db.unsafe(
      `INSERT INTO "world_boss_contributions" ("boss_id", "user_id", "player_name", "guild_tag", "damage_dealt", "strikes_count", "last_strike_at")
       VALUES (?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT("boss_id", "user_id") DO UPDATE SET
         "player_name" = excluded."player_name",
         "guild_tag" = excluded."guild_tag",
         "damage_dealt" = "damage_dealt" + excluded."damage_dealt",
         "strikes_count" = "strikes_count" + 1,
         "last_strike_at" = excluded."last_strike_at"`,
      [bossId, player.id, displayName, guildTag, damageDealt, nowIso],
    ).execute()
  })

  // Reward striker immediately with Season Renown & a Strike Spoils Crate (V8: capped at 6 crates/day)
  awardSeasonRenown(player.id, newlyDefeated ? 150 : 35, `world-boss-strike:${bossKey}`)
  const strikeCountRows = await db.unsafe(
    'SELECT "strikes_count" FROM "world_boss_contributions" WHERE "boss_id" = ? AND "user_id" = ? LIMIT 1',
    [bossId, player.id],
  ).execute() as unknown as { strikes_count?: number }[]
  const strikesSoFar = Number(strikeCountRows?.[0]?.strikes_count ?? 1)
  if (strikesSoFar <= 18) {
    grantOrBankEmpireCrate(player.id, {
      source: `boss-strike:${bossKey}:${player.id}:${utcDateKey(now)}:${Math.min(6, strikesSoFar)}`,
      label: `Armada Strike Spoils (${damageDealt.toLocaleString('en-US')} dmg)`,
      planks: 65,
      stone: 50,
      gold: 12,
      relicShards: 1,
      hasteMinutes: 10,
    })
  }

  // Award Realm Milestone Crates & Prestige Deed on thresholds/defeat (V8: no LIMIT 500 cutoff, min 250 dmg floor)
  if (milestonesAwarded.length > 0) {
    const participants = await db.unsafe(
      'SELECT "user_id", "player_name", "damage_dealt" FROM "world_boss_contributions" WHERE "boss_id" = ? AND "damage_dealt" >= 250 ORDER BY "damage_dealt" DESC',
      [bossId],
    ).execute() as unknown as Array<{ user_id: number, player_name: string, damage_dealt: number }>
    for (const threshold of milestonesAwarded) {
      for (const p of participants ?? []) {
        const uid = Number(p.user_id)
        grantOrBankEmpireCrate(uid, {
          source: `boss-milestone:${bossKey}:${threshold}:${uid}`,
          label: threshold === 100 ? `Armada Vanquisher Chest (${bossName})` : `World Boss ${threshold}% Milestone Crate`,
          planks: threshold === 100 ? 220 : 90,
          stone: threshold === 100 ? 180 : 75,
          gold: threshold === 100 ? 35 : 14,
          relicShards: threshold === 100 ? 5 : 2,
          hasteMinutes: threshold === 100 ? 30 : 10,
        })
        if (threshold === 100) {
          void syncPlayerDeeds({ id: uid, name: String(p.player_name) }, { 'prestige-armada-slayer': nowIso }, 'boss', { trustedServer: true }).catch(() => {})
        }
      }
    }
    if (newlyDefeated && participants?.length) {
      const totalDmg = participants.reduce((s, p) => s + Number(p.damage_dealt || 0), 0)
      void postWorldBossVictoryWebhook({
        bossName,
        totalDamage: totalDmg,
        participants: participants.length,
        topCommander: String(participants[0]?.player_name || player.name),
      }).catch(() => {})
    }
  }

  return {
    ok: true,
    damageDealt,
    remainingHp,
    defeated: newlyDefeated,
    milestonesAwarded,
    bossState: await getWorldBossState(player.id, now),
    state: await getKingdomStateFor(player),
  }
}

/** T2: Lists a commander's Standing Sea Trade Routes. */
export async function listStandingTradeRoutes(userId: number) {
  ensureEndgameTables()
  const rows = await db.unsafe(
    `SELECT r.*, s."name" AS source_name, t."name" AS target_name
     FROM "standing_trade_routes" r
     LEFT JOIN "kingdoms" s ON s."id" = r."source_kingdom_id"
     LEFT JOIN "kingdoms" t ON t."id" = r."target_kingdom_id"
     WHERE r."user_id" = ?
     ORDER BY r."id" ASC`,
    [userId],
  ).execute() as unknown as Array<Record<string, unknown>>
  return (rows ?? []).map(r => ({
    id: Number(r.id),
    sourceKingdomId: Number(r.source_kingdom_id),
    targetKingdomId: Number(r.target_kingdom_id),
    sourceName: String(r.source_name || `Colony #${r.source_kingdom_id}`),
    targetName: String(r.target_name || `Colony #${r.target_kingdom_id}`),
    good: String(r.good) as KingdomGood,
    amount: Number(r.amount || 50),
    minReserve: Number(r.min_reserve || 100),
    intervalMinutes: Number(r.interval_minutes || 60),
    active: Boolean(r.active),
    lastDispatchedAt: String(r.last_dispatched_at || '') || null,
    lastSkipReason: String(r.last_skip_reason || '') || null,
  }))
}

const TRADEABLE_ROUTE_GOODS = new Set<KingdomGood>(['logs', 'planks', 'stone', 'grain', 'flour', 'bread', 'coal', 'ironOre', 'iron', 'goldOre', 'gold', 'weapons', 'sacredDrink'])

/** T2: Creates a recurring Standing Sea Trade Route (up to Harbor level, max 5). */
export async function createStandingTradeRoute(
  player: { id: number, name: string },
  fields: { sourceKingdomId: number, targetKingdomId: number, good: string, amount?: number, minReserve?: number, intervalMinutes?: number },
) {
  ensureEndgameTables()
  const srcId = Math.floor(Number(fields.sourceKingdomId || 0))
  const tgtId = Math.floor(Number(fields.targetKingdomId || 0))
  if (!srcId || !tgtId || srcId === tgtId) throw new RoomError('Choose two distinct Capitals for a Standing Trade Route.', 422)
  const good = String(fields.good || '') as KingdomGood
  if (!TRADEABLE_ROUTE_GOODS.has(good)) throw new RoomError(`Resource "${good}" cannot be scheduled on a Standing Trade Route.`, 422)

  const srcRows = await db.unsafe('SELECT "id", "user_id" FROM "kingdoms" WHERE "id" = ? AND "user_id" = ? LIMIT 1', [srcId, player.id]).execute() as unknown as { id: number }[]
  if (!srcRows?.[0]) throw new RoomError('Source Capital not found.', 404)
  const tgtRows = await db.unsafe('SELECT "id", "user_id" FROM "kingdoms" WHERE "id" = ? LIMIT 1', [tgtId]).execute() as unknown as { id: number, user_id: number }[]
  if (!tgtRows?.[0]) throw new RoomError('Destination Capital not found.', 404)
  // V4: Prevent multi-account alt-feeding by restricting Standing Sea Trade Routes to same-owner colonies
  if (Number(tgtRows[0].user_id) !== player.id) {
    throw new RoomError('Standing Sea Trade Routes can only connect your own Capitals and Colonies.', 403)
  }

  // Verify harbor level & cap
  const harborRows = await db.unsafe(
    'SELECT "level" FROM "kingdom_buildings" WHERE "kingdom_id" = ? AND "building_type" = \'harbor\' AND "status" = \'active\' LIMIT 1',
    [srcId],
  ).execute() as unknown as { level: number }[]
  const harborLv = Number(harborRows?.[0]?.level ?? 0)
  if (harborLv < 1) throw new RoomError('Construct an active Imperial Harbor before opening Standing Sea Trade Routes.', 422)
  const maxRoutes = Math.min(5, harborLv)
  const curCnt = await db.unsafe('SELECT COUNT(*) AS cnt FROM "standing_trade_routes" WHERE "user_id" = ? AND "active" = 1', [player.id]).execute() as unknown as { cnt: number }[]
  if (Number(curCnt?.[0]?.cnt ?? 0) >= maxRoutes) {
    throw new RoomError(`Standing Trade Route limit reached (${maxRoutes} routes at Harbor Lv.${harborLv}).`, 422)
  }

  const amount = Math.max(10, Math.min(400, Math.floor(Number(fields.amount ?? 60) || 60)))
  const minReserve = Math.max(0, Math.min(50_000, Math.floor(Number(fields.minReserve ?? 100) || 100)))
  const intervalMinutes = Math.max(30, Math.min(720, Math.floor(Number(fields.intervalMinutes ?? 60) || 60)))
  const nowIso = new Date().toISOString()

  await db.unsafe(
    `INSERT INTO "standing_trade_routes" ("user_id", "source_kingdom_id", "target_kingdom_id", "good", "amount", "min_reserve", "interval_minutes", "active", "created_at", "updated_at")
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    [player.id, srcId, tgtId, good, amount, minReserve, intervalMinutes, nowIso, nowIso],
  ).execute()

  return { ok: true, routes: await listStandingTradeRoutes(player.id) }
}

export async function deleteStandingTradeRoute(player: { id: number, name: string }, routeId: number) {
  ensureEndgameTables()
  await db.unsafe('DELETE FROM "standing_trade_routes" WHERE "id" = ? AND "user_id" = ?', [routeId, player.id]).execute()
  return { ok: true, routes: await listStandingTradeRoutes(player.id) }
}

/** T2: Processes due Standing Sea Trade Routes inside KingdomReconcileJob with source reserve & destination cap protection. */
export async function processDueStandingTradeRoutes(now: Date = new Date()): Promise<{ dispatched: number, skipped: number }> {
  ensureEndgameTables()
  const nowIso = now.toISOString()
  const routes = await db.unsafe('SELECT * FROM "standing_trade_routes" WHERE "active" = 1 ORDER BY COALESCE("last_dispatched_at", \'\') ASC LIMIT 250').execute() as unknown as Array<Record<string, unknown>>
  let dispatched = 0
  let skipped = 0

  for (const r of routes ?? []) {
    const id = Number(r.id)
    const intervalMs = Math.max(30, Number(r.interval_minutes || 60)) * 60_000
    const lastMs = r.last_dispatched_at ? Date.parse(String(r.last_dispatched_at)) : 0
    if (lastMs && now.getTime() - lastMs < intervalMs) continue

    const srcId = Number(r.source_kingdom_id)
    const tgtId = Number(r.target_kingdom_id)
    const good = String(r.good) as KingdomGood
    const amount = Number(r.amount || 50)
    const minReserve = Number(r.min_reserve || 100)

    try {
      await transaction(async () => {
        const ordered = [srcId, tgtId].sort((a, b) => a - b)
        const map = new Map<number, Awaited<ReturnType<typeof reconcileKingdomNow>>>()
        for (const kid of ordered) map.set(kid, await reconcileKingdomNow(kid, now))
        const src = map.get(srcId)!
        const tgt = map.get(tgtId)!

        const avail = Math.floor(src.sim.exactStock[good] ?? 0)
        if (avail - amount < minReserve) {
          await db.unsafe('UPDATE "standing_trade_routes" SET "last_skip_reason" = ?, "updated_at" = ? WHERE "id" = ?', [`Source below reserve (${avail}/${minReserve + amount})`, nowIso, id]).execute()
          skipped++
          return
        }
        const tgtCap = storageCapForGood(tgt.sim.storageCap, good)
        const tgtCur = Math.floor(tgt.sim.exactStock[good] ?? 0)
        const actualSend = Math.min(amount, Math.max(0, tgtCap - tgtCur))
        if (actualSend < 5) {
          await db.unsafe('UPDATE "standing_trade_routes" SET "last_skip_reason" = ?, "updated_at" = ? WHERE "id" = ?', ['Destination warehouse full', nowIso, id]).execute()
          skipped++
          return
        }

        const nextSrcStock: KingdomStock = { ...src.sim.exactStock, [good]: src.sim.exactStock[good] - actualSend }
        const nextTgtStock: KingdomStock = { ...tgt.sim.exactStock, [good]: tgt.sim.exactStock[good] + actualSend }
        await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextSrcStock), nowIso, srcId]).execute()
        await db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "updated_at" = ? WHERE "id" = ?', [JSON.stringify(nextTgtStock), nowIso, tgtId]).execute()
        await db.unsafe(
          'UPDATE "standing_trade_routes" SET "last_dispatched_at" = ?, "last_skip_reason" = \'\', "updated_at" = ? WHERE "id" = ?',
          [nowIso, nowIso, id],
        ).execute()
        dispatched++
      })
    }
    catch {
      skipped++
    }
  }
  return { dispatched, skipped }
}

/** T4: Atomically applies an optimized or shared City Blueprint layout across a Capital's active buildings. */
export async function applyCapitalBlueprint(
  player: { id: number, name: string },
  kingdomId: number,
  placements: Array<{ buildingId: number, gridX: number, gridY: number }>,
) {
  ensureEndgameTables()
  if (!Array.isArray(placements) || placements.length === 0 || placements.length > 64) {
    throw new RoomError('Provide a valid list of building blueprint coordinates.', 422)
  }
  const now = new Date()
  const nowIso = now.toISOString()

  await transaction(async () => {
    const kRows = await db.unsafe('SELECT "id", "grid_size" FROM "kingdoms" WHERE "id" = ? AND "user_id" = ? LIMIT 1', [kingdomId, player.id]).execute() as unknown as { id: number, grid_size: number }[]
    const k = kRows?.[0]
    if (!k) throw new RoomError('Kingdom not found.', 404)
    const rec = await reconcileKingdomNow(kingdomId, now)
    const size = Math.max(4, Number(rec.kingdom.grid_size || 8))
    const byId = new Map(rec.buildings.map(b => [b.id, b]))
    const lockedCoords = new Set(rec.buildings.filter(b => b.status !== 'active').map(b => `${b.gridX},${b.gridY}`))
    const usedCoords = new Set<string>(lockedCoords)

    for (const p of placements) {
      const b = byId.get(Number(p.buildingId))
      if (!b || b.status !== 'active') throw new RoomError(`Building #${p.buildingId} is unavailable for rearrangement.`, 422)
      const gx = Math.floor(Number(p.gridX))
      const gy = Math.floor(Number(p.gridY))
      if (!Number.isFinite(gx) || !Number.isFinite(gy) || gx < 0 || gy < 0 || gx >= size || gy >= size) {
        throw new RoomError(`Coordinate (${gx},${gy}) is outside your ${size}×${size} Capital grid.`, 422)
      }
      const key = `${gx},${gy}`
      if (usedCoords.has(key)) throw new RoomError(`Duplicate coordinate (${gx},${gy}) in blueprint.`, 409)
      usedCoords.add(key)
    }

    for (const p of placements) {
      await db.unsafe(
        'UPDATE "kingdom_buildings" SET "grid_x" = ?, "grid_y" = ?, "updated_at" = ? WHERE "id" = ? AND "kingdom_id" = ?',
        [Math.floor(Number(p.gridX)), Math.floor(Number(p.gridY)), nowIso, Number(p.buildingId), kingdomId],
      ).execute()
    }
    await reconcileKingdomNow(kingdomId, now)
  })

  return getKingdomStateFor(player)
}

/** T6: Records 7-day Rival Guild War scoreboard points when two rival guilds clash. */
export async function recordRivalGuildWarClash(winnerGuildRaw: string, loserGuildRaw: string, points = 25): Promise<void> {
  ensureEndgameTables()
  const wTag = winnerGuildRaw.trim().toUpperCase().slice(0, 5)
  const lTag = loserGuildRaw.trim().toUpperCase().slice(0, 5)
  if (!wTag || !lTag || wTag === lTag) return
  const [ga, gb] = [wTag, lTag].sort() as [string, string]
  const dip = await db.unsafe('SELECT "stance" FROM "guild_diplomacies" WHERE "guild_a" = ? AND "guild_b" = ? LIMIT 1', [ga, gb]).execute() as unknown as { stance?: string }[]
  if (dip?.[0]?.stance !== 'rival') return

  const weekKey = utcIsoWeekKey()
  const nowIso = new Date().toISOString()
  await db.unsafe(
    'INSERT OR IGNORE INTO "rival_guild_wars" ("week_key", "guild_a", "guild_b", "points_a", "points_b", "settled", "updated_at") VALUES (?, ?, ?, 0, 0, 0, ?)',
    [weekKey, ga, gb, nowIso],
  ).execute()
  const col = wTag === ga ? 'points_a' : 'points_b'
  await db.unsafe(
    `UPDATE "rival_guild_wars" SET "${col}" = "${col}" + ?, "updated_at" = ? WHERE "week_key" = ? AND "guild_a" = ? AND "guild_b" = ?`,
    [Math.max(1, Math.round(points)), nowIso, weekKey, ga, gb],
  ).execute()
}

export async function listActiveRivalWarsForGuild(guildTagRaw: string) {
  ensureEndgameTables()
  const tag = guildTagRaw.trim().toUpperCase().slice(0, 5)
  if (!tag) return []
  const weekKey = utcIsoWeekKey()
  const rows = await db.unsafe(
    'SELECT * FROM "rival_guild_wars" WHERE "week_key" = ? AND ("guild_a" = ? OR "guild_b" = ?) ORDER BY "updated_at" DESC LIMIT 10',
    [weekKey, tag, tag],
  ).execute() as unknown as Array<{ guild_a: string, guild_b: string, points_a: number, points_b: number, settled: number }>
  return (rows ?? []).map(r => {
    const isA = r.guild_a === tag
    return {
      weekKey,
      opponentGuild: isA ? r.guild_b : r.guild_a,
      ourPoints: Number(isA ? r.points_a : r.points_b),
      theirPoints: Number(isA ? r.points_b : r.points_a),
      settled: Boolean(r.settled),
    }
  })
}

/** Settles last week's Rival Guild Wars, awarding +500 Weekly Frontier Points & Guild Chat victory banner to winners. */
export async function settleEndedRivalGuildWars(prevWeekKey: string): Promise<number> {
  ensureEndgameTables()
  const rows = await db.unsafe(
    'SELECT * FROM "rival_guild_wars" WHERE "week_key" = ? AND "settled" = 0',
    [prevWeekKey],
  ).execute() as unknown as Array<{ id: number, guild_a: string, guild_b: string, points_a: number, points_b: number }>
  let settledCount = 0
  const nowIso = new Date().toISOString()
  for (const r of rows ?? []) {
    const claim = await db.unsafe('UPDATE "rival_guild_wars" SET "settled" = 1, "updated_at" = ? WHERE "id" = ? AND "settled" = 0', [nowIso, r.id]).execute()
    if (mutationCount(claim) <= 0) continue
    if (r.points_a === r.points_b) continue
    const winner = r.points_a > r.points_b ? r.guild_a : r.guild_b
    const loser = r.points_a > r.points_b ? r.guild_b : r.guild_a
    const wPts = Math.max(r.points_a, r.points_b)
    const lPts = Math.min(r.points_a, r.points_b)
    await db.unsafe(
      'UPDATE "guild_citadels" SET "weekly_campaign_points" = "weekly_campaign_points" + 500, "updated_at" = ? WHERE "guild_tag" = ?',
      [nowIso, winner],
    ).execute()
    postGuildSystemBanner(winner, `Rival War Victory! [${winner}] defeated [${loser}] (${wPts}–${lPts}) and claimed +500 Frontier Points!`)
    postGuildSystemBanner(loser, `Rival War Ended: [${winner}] edged out [${loser}] (${wPts}–${lPts}). Rally for the rematch!`)
    settledCount++
  }
  return settledCount
}
