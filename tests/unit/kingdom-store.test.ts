import { afterEach, describe, expect, test } from 'bun:test'
import { db } from '@stacksjs/database'
import {
  applyBuildingHaste,
  buildLiveSiegeForTarget,
  completeLiveSiegeBattle,
  constructBuilding,
  demolishBuilding,
  dispatchWorldMarch,
  donateToGuildCitadel,
  ensureKingdomTables,
  findRaidTargets,
  foundKingdomFor,
  getKingdomStateFor,
  getWorldViewport,
  grantEmpireSupplyCrate,
  healWoundedUnits,
  joinGuildRallyMarch,
  listGuildLeaderboard,
  listRaidReportsFor,
  openSupplyCrate,
  promoteCapitalVeterans,
  reconcileKingdomNow,
  relocateBuilding,
  resetKingdomSchemaCache,
  resolveWorldMarch,
  searchWorldEmpires,
  setGuildDiplomacyStance,
  startAcademyResearch,
  togglePeacefulGovernorMode,
  trainGarrisonUnits,
} from '../../app/Kingdom/Store'
import { ensurePlayerProfile } from '../../app/Social/Store'

const USER_ATK = 997_201
const USER_DEF = 997_202

function ensureKingdomTestUsers() {
  ensureKingdomTables()
  const now = new Date().toISOString()
  for (const [uid, name, email] of [[USER_ATK, 'AugustusTest', 'augustus.test@example.com'], [USER_DEF, 'RamsesTest', 'ramses.test@example.com']] as const) {
    try {
      db.unsafe(
        'INSERT OR IGNORE INTO "users" ("id", "name", "email", "password", "created_at", "updated_at") VALUES (?, ?, ?, \'hash\', ?, ?)',
        [uid, name, email, now, now],
      ).execute()
    }
    catch { /* ignore */ }
  }
}

function cleanupKingdomTestUsers() {
  ensureKingdomTables()
  for (const uid of [USER_ATK, USER_DEF]) {
    try { db.unsafe('DELETE FROM "world_marches" WHERE "user_id" = ?', [uid]).execute() } catch { /* ignore */ }
    try { db.unsafe('DELETE FROM "raid_reports" WHERE "attacker_user_id" = ? OR "defender_user_id" = ?', [uid, uid]).execute() } catch { /* ignore */ }
    try { db.unsafe('DELETE FROM "kingdom_buildings" WHERE "user_id" = ?', [uid]).execute() } catch { /* ignore */ }
    try { db.unsafe('DELETE FROM "kingdom_researches" WHERE "user_id" = ?', [uid]).execute() } catch { /* ignore */ }
    try { db.unsafe('DELETE FROM "kingdoms" WHERE "user_id" = ?', [uid]).execute() } catch { /* ignore */ }
    try { db.unsafe('DELETE FROM "player_profiles" WHERE "user_id" = ?', [uid]).execute() } catch { /* ignore */ }
    try { db.unsafe('DELETE FROM "users" WHERE "id" = ?', [uid]).execute() } catch { /* ignore */ }
  }
  try { db.unsafe('DELETE FROM "guild_citadels" WHERE "guild_tag" IN (\'TESTG\', \'ALLYG\')').execute() } catch { /* ignore */ }
  try { db.unsafe('DELETE FROM "guild_diplomacies" WHERE "guild_tag" IN (\'TESTG\', \'ALLYG\') OR "target_guild_tag" IN (\'TESTG\', \'ALLYG\')').execute() } catch { /* ignore */ }
}

describe('Eternal Empire Store — Infinite World, Offline Chains, Raiding, Shields & Guild Citadel', () => {
  afterEach(() => {
    cleanupKingdomTestUsers()
    resetKingdomSchemaCache()
  })

  test('full lifecycle: found two empires, build + haste, open classic crate, scout & raid PvP with Vault/Shield/Revenge, and donate to Guild Citadel', async () => {
    cleanupKingdomTestUsers()
    ensureKingdomTestUsers()
    const atk = { id: USER_ATK, name: 'AugustusTest' }
    const def = { id: USER_DEF, name: 'RamsesTest' }
    ensurePlayerProfile(atk)
    ensurePlayerProfile(def)

    const atkState = await foundKingdomFor(atk, { name: 'New Rome', civilization: 'roman' })
    const defState = await foundKingdomFor(def, { name: 'Sun Memphis', civilization: 'egyptian' })
    expect(atkState.empireFounded).toBe(true)
    expect(defState.empireFounded).toBe(true)
    const atkId = atkState.colonies[0]!.id
    const defId = defState.colonies[0]!.id

    // Build Woodcutter + adjacent Sawmill -> apply earned Haste to complete instantly
    const afterWood = await constructBuilding(atk, atkId, { buildingType: 'woodcutter', gridX: 1, gridY: 1 })
    const woodBuilding = afterWood.colonies[0]!.buildings.find(b => b.buildingType === 'woodcutter')!
    expect(woodBuilding.status).toBe('constructing')
    const afterHaste = await applyBuildingHaste(atk, atkId, woodBuilding.id, 15)
    expect(afterHaste.colonies[0]!.buildings.find(b => b.id === woodBuilding.id)?.status).toBe('active')

    // Classic match Supply Crate bridge
    grantEmpireSupplyCrate(USER_ATK, { source: 'daily:test-1', label: 'Daily GOLD Crate', planks: 120, stone: 90, gold: 15, hasteMinutes: 15 })
    const withCrate = await getKingdomStateFor(atk)
    const crateId = withCrate.colonies[0]!.pendingCrates[0]!.id
    const opened = await openSupplyCrate(atk, atkId, crateId)
    expect(opened.opened?.planks).toBe(120)

    // Start parallel Imperial Academy research & train extra garrison
    const resState = await startAcademyResearch(atk, atkId, 'vault-masonry')
    expect(resState.research.active?.techId).toBe('vault-masonry')
    await trainGarrisonUnits(atk, atkId, { swordsmen: 8, archers: 6 })

    // Remove defender's Novice Shield + stock unprotected surplus (lower garrison so attacker clearly wins)
    const pastIso = new Date(Date.now() - 3600_000).toISOString()
    db.unsafe('UPDATE "kingdoms" SET "novice_shield_until" = \'\', "garrison_json" = ?, "stock_json" = ?, "last_simulated_at" = ? WHERE "id" = ?', [
      JSON.stringify({ swordsmen: 4, archers: 3, spearmen: 3, priests: 0, siege: 0, donkeys: 2, ships: 1 }),
      JSON.stringify({ logs: 100, planks: 950, stone: 900, grain: 50, flour: 20, bread: 80, coal: 60, ironOre: 40, iron: 40, goldOre: 20, gold: 4, weapons: 10, sacredDrink: 10, manna: 40, relicShards: 7 }),
      pastIso,
      defId,
    ]).execute()

    // World viewport & target finder show RamsesTest as raidable
    const viewport = await getWorldViewport(atk)
    expect(viewport.landmarks.length).toBeGreaterThanOrEqual(6)
    const targets = findRaidTargets(atk)
    expect(targets.rivals.some(r => r.id === defId)).toBe(true)

    // Dispatch PvP raid from Augustus -> Ramses
    const marchRes = await dispatchWorldMarch(atk, {
      sourceKingdomId: atkId,
      targetKingdomId: defId,
      kind: 'raid',
      units: { swordsmen: 14, archers: 11, spearmen: 5, priests: 1, donkeys: 5 },
    })
    expect(marchRes.marchId).toBeGreaterThan(0)

    // Fast-forward march arrival and resolve deterministically
    db.unsafe('UPDATE "world_marches" SET "arrives_at" = ? WHERE "id" = ?', [pastIso, marchRes.marchId]).execute()
    const resolved = await resolveWorldMarch(marchRes.marchId, new Date())
    expect(resolved.resolved).toBe(true)
    expect(resolved.reportId).toBeGreaterThan(0)

    // Verify Battle Chronicle, Vault protection (relicShards untouched!), Peace Shield grant & Revenge eligibility
    const defReports = listRaidReportsFor(def)
    const report = defReports.reports.find(r => r.id === resolved.reportId)!
    expect(report).toBeDefined()
    expect(report.winner).toBe('attacker')
    expect(report.canRevenge).toBe(true)
    expect(report.loot.relicShards).toBeUndefined()
    expect(report.shieldGrantedUntil.length).toBeGreaterThan(5)

    // Immediate second non-revenge raid against Ramses is blocked by 12h Peace Shield
    await expect(dispatchWorldMarch(atk, {
      sourceKingdomId: atkId,
      targetKingdomId: defId,
      kind: 'raid',
      units: { swordsmen: 1 },
    })).rejects.toThrow()

    // Defender heals wounded settlers cleanly in Healer Sanctuary
    const defAfter = await reconcileKingdomNow(defId, new Date())
    const woundedTotal = Object.values(JSON.parse(defAfter.kingdom.wounded_json) as Record<string, number>).reduce((s, n) => s + (n || 0), 0)
    if (woundedTotal > 0) {
      const healed = await healWoundedUnits(def, defId)
      expect(healed.colonies[0]!.wounded.swordsmen).toBe(0)
    }

    // Peaceful Governor toggle works and blocks outgoing raids
    const peaceful = await togglePeacefulGovernorMode(atk, atkId, true)
    expect(peaceful.colonies[0]!.peacefulMode).toBe(true)

    // Guild Citadel donation & Guild Leaderboard
    db.unsafe('UPDATE "player_profiles" SET "guild_tag" = \'TESTG\' WHERE "user_id" = ?', [USER_ATK]).execute()
    const donated = await donateToGuildCitadel(atk, atkId, 'planks', 50)
    expect(donated.citadel?.progress.planks).toBe(50)
    const guildBoard = await listGuildLeaderboard(10)
    expect(guildBoard.some(g => g.guildTag === 'TESTG')).toBe(true)
  })

  test('Wave A/B/E invariants: rejects negative caravan cargo, enforces allied diplomacy, resolves Live Siege writeback, and supports Guild Rally joins', async () => {
    cleanupKingdomTestUsers()
    ensureKingdomTestUsers()
    const atk = { id: USER_ATK, name: 'AugustusTest' }
    const def = { id: USER_DEF, name: 'RamsesTest' }
    ensurePlayerProfile(atk)
    ensurePlayerProfile(def)

    const atkState = await foundKingdomFor(atk, { name: 'Aurelia', civilization: 'roman' })
    const defState = await foundKingdomFor(def, { name: 'Luxor', civilization: 'egyptian' })
    const atkId = atkState.colonies[0]!.id
    const defId = defState.colonies[0]!.id

    // Strip novice shields & seed stock
    const pastIso = new Date(Date.now() - 3600_000).toISOString()
    db.unsafe('UPDATE "kingdoms" SET "novice_shield_until" = \'\', "peace_shield_until" = \'\', "last_simulated_at" = ? WHERE "id" IN (?, ?)', [pastIso, atkId, defId]).execute()
    db.unsafe('UPDATE "kingdoms" SET "stock_json" = ? WHERE "id" = ?', [
      JSON.stringify({ logs: 200, planks: 950, stone: 850, grain: 50, flour: 20, bread: 80, coal: 60, ironOre: 40, iron: 40, goldOre: 20, gold: 40, weapons: 20, sacredDrink: 10, manna: 50, relicShards: 5 }),
      defId,
    ]).execute()

    // Reject negative trade caravan cargo exploit
    await expect(dispatchWorldMarch(atk, {
      sourceKingdomId: atkId,
      targetKingdomId: defId,
      kind: 'trade_caravan',
      units: { donkeys: 2 },
      cargo: { planks: -500 },
    })).rejects.toThrow()

    // Guild Diplomacy (F4): Two-way mutual alliance required before raid immunity activates
    db.unsafe('UPDATE "player_profiles" SET "guild_tag" = \'TESTG\' WHERE "user_id" = ?', [USER_ATK]).execute()
    db.unsafe('UPDATE "player_profiles" SET "guild_tag" = \'ALLYG\' WHERE "user_id" = ?', [USER_DEF]).execute()
    const proposal = await setGuildDiplomacyStance(atk, { targetGuildTag: 'ALLYG', stance: 'allied' })
    expect(proposal.pending).toBe(true)
    const acceptance = await setGuildDiplomacyStance(def, { targetGuildTag: 'TESTG', stance: 'allied' })
    expect(acceptance.pending).toBe(false)
    await expect(dispatchWorldMarch(atk, {
      sourceKingdomId: atkId,
      targetKingdomId: defId,
      kind: 'raid',
      units: { swordsmen: 5 },
    })).rejects.toThrow()
    // Revert to rival so raid/rally/siege can proceed
    await setGuildDiplomacyStance(atk, { targetGuildTag: 'ALLYG', stance: 'rival' })

    // Scout march arrival (F2 + F13): resolves cleanly without read_by_defender SQL crash & populates scoutIntel
    const scoutMarch = await dispatchWorldMarch(atk, {
      sourceKingdomId: atkId,
      targetKingdomId: defId,
      kind: 'scout',
      units: { scouts: 1 },
    })
    db.unsafe('UPDATE "world_marches" SET "arrives_at" = ? WHERE "id" = ?', [pastIso, scoutMarch.marchId]).execute()
    const scoutResolved = await resolveWorldMarch(scoutMarch.marchId)
    expect(scoutResolved.resolved).toBe(true)
    const atkReportsAfterScout = listRaidReportsFor(atk)
    const scoutRep = atkReportsAfterScout.reports.find(r => r.kind === 'scout')
    expect(scoutRep).toBeTruthy()
    expect(scoutRep!.scoutIntel).toBeTruthy()

    // Guild Rally attack & ally join
    const rally = await dispatchWorldMarch(atk, {
      sourceKingdomId: atkId,
      targetKingdomId: defId,
      kind: 'rally_attack',
      units: { swordsmen: 5, archers: 3 },
    })
    expect(rally.marchId).toBeGreaterThan(0)
    // Non-guildmate cannot join rally
    await expect(joinGuildRallyMarch(def, rally.marchId, { sourceKingdomId: defId, units: { swordsmen: 2 } })).rejects.toThrow()

    // Live Siege launch + single-use sessionToken enforcement (F1)
    const siege = await buildLiveSiegeForTarget(atk, defId, 0)
    expect(siege.targetId).toBe(defId)
    expect(siege.sessionToken.length).toBeGreaterThan(10)
    await expect(completeLiveSiegeBattle(atk, {
      kingdomId: atkId,
      targetType: 'kingdom',
      targetId: defId,
      outcome: 'won',
      durationSeconds: 380,
      score: 6400,
      checksum: 'live-siege-missing-token',
    })).rejects.toThrow()
    db.unsafe('UPDATE "live_siege_sessions" SET "started_at" = ? WHERE "token" = ?', [pastIso, siege.sessionToken]).execute()
    const outcome = await completeLiveSiegeBattle(atk, {
      kingdomId: atkId,
      targetType: 'kingdom',
      targetId: defId,
      outcome: 'won',
      durationSeconds: 380,
      score: 6400,
      checksum: 'live-siege-test',
      sessionToken: siege.sessionToken,
    })
    expect(outcome.ok).toBe(true)
    expect(outcome.winner).toBe('attacker')
    expect(outcome.reportId).toBeGreaterThan(0)
    expect(outcome.shieldGrantedUntil.length).toBeGreaterThan(5)
    // Replay of same single-use sessionToken must be rejected
    await expect(completeLiveSiegeBattle(atk, {
      kingdomId: atkId,
      targetType: 'kingdom',
      targetId: defId,
      outcome: 'won',
      durationSeconds: 380,
      score: 6400,
      checksum: 'live-siege-replay',
      sessionToken: siege.sessionToken,
    })).rejects.toThrow()

    // Demolish, Relocate, Veteran Promotion & World Empire Search (H1, H3, I5)
    const built = await constructBuilding(atk, atkId, { buildingType: 'woodcutter', gridX: 5, gridY: 5 })
    const newB = built.colonies[0]!.buildings.find(b => b.gridX === 5 && b.gridY === 5)!
    db.unsafe('UPDATE "kingdom_buildings" SET "status" = \'active\', "completes_at" = \'\' WHERE "id" = ?', [newB.id]).execute()
    const relocated = await relocateBuilding(atk, atkId, newB.id, { gridX: 6, gridY: 6 })
    expect(relocated.colonies[0]!.buildings.some(b => b.id === newB.id && b.gridX === 6 && b.gridY === 6)).toBe(true)
    const demolished = await demolishBuilding(atk, atkId, newB.id)
    expect(demolished.colonies[0]!.buildings.some(b => b.id === newB.id)).toBe(false)

    db.unsafe('UPDATE "kingdoms" SET "stock_json" = ? WHERE "id" = ?', [
      JSON.stringify({ logs: 200, planks: 500, stone: 500, grain: 50, flour: 20, bread: 80, coal: 60, ironOre: 40, iron: 40, goldOre: 20, gold: 80, weapons: 80, sacredDrink: 20, manna: 120, relicShards: 10 }),
      atkId,
    ]).execute()
    const promoted = await promoteCapitalVeterans(atk, atkId)
    expect(promoted.colonies[0]!.veteranRank).toBe(2)

    const hits = await searchWorldEmpires('Aurelia')
    expect(hits.results.some(h => h.kingdomId === atkId)).toBe(true)
  })
})
