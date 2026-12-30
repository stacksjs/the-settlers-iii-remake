import { describe, expect, test } from 'bun:test'
import {
  buildLiveSiegeConfig,
  resolveSettlersRaid,
  validateRaidEligibility,
} from '../../resources/game/kingdom-combat'
import {
  buildingAdjacencyMultiplier,
  buildingUpgradePlan,
  computeKingdomPower,
  computeStorageProfile,
  EMPTY_STOCK,
  marchTravelSeconds,
  simulateOfflineProduction,
  spiralRegionCoords,
  STARTER_GARRISON,
  type KingdomBuildingInstance,
} from '../../resources/game/kingdom-sim'

describe('Slice 1 — Eternal Empire Simulation, Spiral World & Deterministic Raid Resolver', () => {
  test('spiralRegionCoords generates unique, infinitely expanding outward rings', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 80; i++) {
      const c = spiralRegionCoords(i)
      const key = `${c.rx},${c.ry}`
      expect(seen.has(key)).toBe(false)
      seen.add(key)
      if (i === 0) expect(c).toEqual({ rx: 0, ry: 0, ring: 0 })
      else expect(c.ring).toBe(Math.max(Math.abs(c.rx), Math.abs(c.ry)))
    }
    expect(marchTravelSeconds(10, 'scout', 0)).toBeLessThan(marchTravelSeconds(10, 'raid', 0))
    expect(marchTravelSeconds(20, 'raid', 5)).toBeLessThan(marchTravelSeconds(20, 'raid', 0))
  })

  test('offline production respects adjacency synergies, bread mine bonuses, input conservation, and Vault caps', () => {
    const buildings: KingdomBuildingInstance[] = [
      { id: 1, buildingType: 'woodcutter', level: 1, gridX: 2, gridY: 2, status: 'active', startedAt: '', completesAt: '' },
      { id: 2, buildingType: 'sawmill', level: 1, gridX: 3, gridY: 2, status: 'active', startedAt: '', completesAt: '' },
      { id: 3, buildingType: 'storage-area', level: 1, gridX: 4, gridY: 2, status: 'active', startedAt: '', completesAt: '' },
      { id: 4, buildingType: 'coal-mine', level: 1, gridX: 2, gridY: 4, status: 'active', startedAt: '', completesAt: '' },
    ]
    const adj = buildingAdjacencyMultiplier(buildings[1]!, buildings)
    expect(adj.multiplier).toBeCloseTo(1.15, 5)
    expect(adj.matchedNeighborIds).toEqual([1])

    const sim = simulateOfflineProduction({
      stock: { ...EMPTY_STOCK(), logs: 20, bread: 50 },
      buildings,
      elapsedSeconds: 3600,
    })
    expect(sim.nextStock.planks).toBeGreaterThan(45) // 44 * 1.15 = 50.6
    expect(sim.nextStock.coal).toBeGreaterThan(40) // 32 * 1.4 bread bonus = 44.8
    expect(sim.nextStock.bread).toBeLessThan(50) // bread consumed by coal mine

    // 72h offline never exceeds storageCap and never goes negative
    const longSim = simulateOfflineProduction({
      stock: EMPTY_STOCK(),
      buildings,
      elapsedSeconds: 72 * 3600,
    })
    const profile = computeStorageProfile(buildings, { 'vault-masonry': 2 })
    expect(longSim.nextStock.planks).toBeLessThanOrEqual(longSim.storageCap)
    expect(profile.vaultProtectedRatio).toBeGreaterThanOrEqual(0.56)
    expect(buildingUpgradePlan('sawmill', 1).durationSeconds).toBe(30)
    expect(computeKingdomPower(buildings, STARTER_GARRISON(), {}, 1)).toBeGreaterThan(200)
  })

  test('validateRaidEligibility enforces anti-griefing rules and Revenge exemptions', () => {
    const now = new Date('2026-12-30T12:00:00Z')
    expect(validateRaidEligibility({
      attackerUserId: 1,
      attackerAge: 5,
      attackerPeacefulMode: false,
      defenderUserId: 2,
      defenderAge: 1,
      defenderPeacefulMode: false,
      now,
    }).allowed).toBe(false)

    expect(validateRaidEligibility({
      attackerUserId: 1,
      attackerAge: 2,
      attackerPeacefulMode: false,
      defenderUserId: 2,
      defenderAge: 2,
      defenderPeacefulMode: false,
      defenderPeaceShieldUntil: '2026-12-30T20:00:00Z',
      now,
    }).allowed).toBe(false)

    // Revenge Raid bypasses Peace Shield & age bracket
    expect(validateRaidEligibility({
      attackerUserId: 1,
      attackerAge: 2,
      attackerPeacefulMode: false,
      defenderUserId: 2,
      defenderAge: 5,
      defenderPeacefulMode: false,
      defenderPeaceShieldUntil: '2026-12-30T20:00:00Z',
      isRevengeRaid: true,
      now,
    }).allowed).toBe(true)

    // Same guild cannot raid each other
    expect(validateRaidEligibility({
      attackerUserId: 1,
      attackerAge: 2,
      attackerPeacefulMode: false,
      defenderUserId: 2,
      defenderAge: 2,
      defenderPeacefulMode: false,
      attackerGuildTag: 'ROMA',
      defenderGuildTag: 'ROMA',
      now,
    }).allowed).toBe(false)

    // Peaceful Governor cannot raid or be raided
    expect(validateRaidEligibility({
      attackerUserId: 1,
      attackerAge: 2,
      attackerPeacefulMode: false,
      defenderUserId: 2,
      defenderAge: 2,
      defenderPeacefulMode: true,
      now,
    }).allowed).toBe(false)
  })

  test('resolveSettlersRaid respects Vault floors, Healer wounded recovery, and Peace Shield grants', () => {
    const stock = { ...EMPTY_STOCK(), planks: 800, gold: 40, stone: 700, relicShards: 12 }
    const result = resolveSettlersRaid({
      seed: 4242,
      attacker: {
        units: { swordsmen: 25, archers: 15, spearmen: 10, priests: 2, siege: 2, donkeys: 8, ships: 0 },
        goldBars: 20,
        steelTechLevel: 3,
      },
      defender: {
        units: { swordsmen: 6, archers: 4, spearmen: 4, priests: 0, siege: 0, donkeys: 2, ships: 0 },
        goldBars: 5,
        watchtowerLevels: 1,
        healerTechLevel: 2,
      },
      defenderStock: stock,
      defenderVaultFloor: 500,
      attackerAge: 2,
      defenderAge: 2,
    })

    expect(result.winner).toBe('attacker')
    expect(result.rounds.length).toBe(4)
    expect(result.grantPeaceShieldHours).toBe(12)
    // Plunder must never touch relicShards or exceed 28% of (800 - 500) = 84 planks
    expect(result.loot.relicShards).toBeUndefined()
    expect(result.loot.planks ?? 0).toBeLessThanOrEqual(84)
    expect(result.loot.gold).toBeUndefined() // 40 <= 500 Vault floor -> 100% protected!
    // Defender wounded recovery saves majority of fallen defenders
    const totalWounded = result.defenderWounded.swordsmen + result.defenderWounded.archers + result.defenderWounded.spearmen
    const totalDead = result.defenderLosses.swordsmen + result.defenderLosses.archers + result.defenderLosses.spearmen
    expect(totalWounded).toBeGreaterThanOrEqual(totalDead)

    const liveCfg = buildLiveSiegeConfig({ seed: 9001, attackerCiv: 'roman', defenderCiv: 'egyptian', defenderName: 'Imhotep', defenderAge: 3 })
    expect(liveCfg.players.length).toBe(2)
    expect(liveCfg.size).toBe('medium')
  })
})
