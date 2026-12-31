import { afterEach, beforeAll, describe, expect, it } from 'bun:test'
import { db } from '@stacksjs/database'
import { ROYAL_DEEDS } from '../../resources/game/achievements'
import { utcDateKey } from '../../resources/game/daily-challenge'
import { dailyPuzzleConfig, dailyPuzzleFor, puzzleMedalFor } from '../../resources/game/daily-puzzle'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { checksum } from '@stacksjs/ts-game-engine/simulation'
import { decodeBlueprintCode, encodeBlueprintCode, optimizeCapitalLayout } from '@stacksjs/ts-game-engine/kingdom/kingdom-blueprints'
import { REGION_BIOME_BONUSES, ringTierBonusFor } from '@stacksjs/ts-game-engine/kingdom/kingdom-sim'
import { rankDivisionForElo, softResetElo } from '../../resources/game/social'
import FeedRssAction from '../../app/Actions/Engagement/FeedRssAction'
import OgCardAction from '../../app/Actions/Engagement/OgCardAction'
import { ensureSqliteTuned } from '../../app/Database/SqliteTuning'
import { isLiveOpsFlagActiveSync, setLiveOpsFlagOverride } from '../../app/Engagement/Flags'
import { ensureDailyPuzzleTables, listDailyPuzzleLeaderboard, submitDailyPuzzleRun } from '../../app/Engagement/Puzzles'
import { ensureEngagementTables } from '../../app/Engagement/Store'
import { ensureEndgameTables, ensureWeekendWorldBoss, getWorldBossState, strikeWorldBoss } from '../../app/Kingdom/Endgame'
import { foundKingdomFor, getKingdomStateFor } from '../../app/Kingdom/Store'
import { archiveAndSoftResetRankedSeason, ensureRankedSeasonTables, getRivalHeadToHead, listRankedSeasonArchives } from '../../app/Social/RankedSeasons'
import { ensurePlayerProfile, recordRankedMatchResult } from '../../app/Social/Store'
import { attachRoomToTournamentMatch, autoAdvanceTournamentByRoom, createCommunityTournament } from '../../app/Social/Tournaments'
import { cartographerTierFor, listWorkshopCollections } from '../../app/Workshop/Collections'

const RUN_TAG = Date.now() % 100000
const TEST_UID_A = 910_000 + RUN_TAG
const TEST_UID_B = 920_000 + RUN_TAG

beforeAll(async () => {
  await ensureSqliteTuned()
  ensureEngagementTables()
  ensureDailyPuzzleTables()
  ensureEndgameTables()
  ensureRankedSeasonTables()
})

afterEach(async () => {
  await setLiveOpsFlagOverride('liveops.double_renown_weekend', null)
  await setLiveOpsFlagOverride('liveops.ashen_armada_boss', null)
})

describe('Wave P–T End-to-End Regressions', () => {
  it('P/R: deterministic stateChecksum parity and scarce depletion skirmish config', () => {
    const baseCfg = dailyPuzzleConfig(dailyPuzzleFor('2026-06-15'))
    const s1 = createSkirmishSession({ ...baseCfg, depletion: 'scarce' })
    const s2 = createSkirmishSession({ ...baseCfg, depletion: 'scarce' })
    expect(checksum(s1.state)).toBe(checksum(s2.state))
    expect(s1.checksum()).toBe(checksum(s1.state))
  })

  it('Q/S: OG Card sets sandbox CSP, supports empire kind, and RSS feed outputs valid XML', async () => {
    const makeReq = (params: Record<string, string>) => ({
      getParam: (k: string) => params[k],
      all: () => ({}),
      header: () => undefined,
      headers: new Headers(),
    })

    const dailyOg = await OgCardAction.handle(makeReq({ kind: 'daily', id: '2026-06-15' }) as never) as Response
    expect(dailyOg.status).toBe(200)
    expect(dailyOg.headers.get('content-security-policy')).toContain('sandbox')
    expect(dailyOg.headers.get('x-content-type-options')).toBe('nosniff')
    const dailySvg = await dailyOg.text()
    expect(dailySvg).toContain('<svg')
    expect(dailySvg).toContain('2026-06-15')

    const empireOg = await OgCardAction.handle(makeReq({ kind: 'empire', id: 'nonexistent\x00<script>' }) as never) as Response
    expect(empireOg.status).toBe(200)
    expect(empireOg.headers.get('content-security-policy')).toContain('sandbox')
    const empireSvg = await empireOg.text()
    expect(empireSvg).not.toContain('<script>')
    expect(empireSvg).toContain('ETERNAL EMPIRE SHOWCASE')

    const rssRes = await FeedRssAction.handle(makeReq({ feed: 'daily.xml' }) as never) as Response
    expect(rssRes.status).toBe(200)
    const xml = await rssRes.text()
    expect(xml).toContain('<rss version="2.0">')
  })

  it('Q: Live-Ops flag overrides flip synchronously and revert cleanly', async () => {
    await setLiveOpsFlagOverride('liveops.double_renown_weekend', true)
    expect(isLiveOpsFlagActiveSync('liveops.double_renown_weekend')).toBe(true)
    await setLiveOpsFlagOverride('liveops.double_renown_weekend', false)
    expect(isLiveOpsFlagActiveSync('liveops.double_renown_weekend')).toBe(false)
  })

  it('T1/T3/T4/T5: World Boss strikes, Biome/Ring modifiers, Blueprint Optimizer, and Prestige Deeds', async () => {
    // T3: Biome & spiral ring modifiers
    expect(Object.keys(REGION_BIOME_BONUSES).length).toBeGreaterThanOrEqual(6)
    expect(ringTierBonusFor(0).oasisMultiplier).toBe(1)
    expect(ringTierBonusFor(4).oasisMultiplier).toBeGreaterThan(ringTierBonusFor(1).oasisMultiplier)
    expect(ringTierBonusFor(4).relicChanceBonusPct).toBeGreaterThan(ringTierBonusFor(0).relicChanceBonusPct)

    // T4: Blueprint optimizer & shareable code round-trip
    const sampleBuildings = [
      { id: 1, buildingType: 'castle' as const, level: 3, gridX: 2, gridY: 2, status: 'active' as const, startedAt: '', completesAt: '' },
      { id: 2, buildingType: 'woodcutter' as const, level: 2, gridX: 0, gridY: 0, status: 'active' as const, startedAt: '', completesAt: '' },
      { id: 3, buildingType: 'sawmill' as const, level: 2, gridX: 4, gridY: 4, status: 'active' as const, startedAt: '', completesAt: '' },
      { id: 4, buildingType: 'forester' as const, level: 2, gridX: 0, gridY: 4, status: 'active' as const, startedAt: '', completesAt: '' },
      { id: 5, buildingType: 'storage-area' as const, level: 2, gridX: 4, gridY: 0, status: 'active' as const, startedAt: '', completesAt: '' },
    ]
    const plan = optimizeCapitalLayout(sampleBuildings, 5)
    expect(plan.afterBonusPct).toBeGreaterThanOrEqual(plan.beforeBonusPct)
    const code = encodeBlueprintCode(sampleBuildings.map((b, i) => ({
      buildingType: b.buildingType,
      gridX: plan.placements[i]?.gridX ?? b.gridX,
      gridY: plan.placements[i]?.gridY ?? b.gridY,
    })))
    const decoded = decodeBlueprintCode(code)
    expect(decoded?.length).toBe(sampleBuildings.length)

    // T5: 10 Prestige Royal Deeds
    const prestige = ROYAL_DEEDS.filter(d => d.category === 'prestige')
    expect(prestige.length).toBeGreaterThanOrEqual(10)

    // T1: World Boss spawn & strike
    await setLiveOpsFlagOverride('liveops.ashen_armada_boss', true)
    const playerA = { id: TEST_UID_A, name: `BossSlayer_${RUN_TAG}` }
    ensurePlayerProfile(playerA, true)
    const existingState = await getKingdomStateFor(playerA)
    if (existingState.colonies.length === 0) {
      await foundKingdomFor(playerA, { name: `Citadel_${RUN_TAG}`, civilization: 'roman' })
    }
    const boss = await ensureWeekendWorldBoss()
    expect(boss).not.toBeNull()
    const stateBefore = await getWorldBossState(TEST_UID_A)
    expect(stateBefore.active).toBe(true)
    expect(stateBefore.boss).not.toBeNull()

    // Ensure commander has troops & strike boss
    const ks = await getKingdomStateFor(playerA)
    const colId = ks.colonies[0]!.id
    await db.unsafe(
      'UPDATE "kingdoms" SET "garrison_json" = ? WHERE "id" = ?',
      [JSON.stringify({ swordsmen: 25, archers: 20, spearmen: 15, priests: 4, siege: 4 }), colId],
    ).execute()
    const strike = await strikeWorldBoss(playerA, colId, { swordsmen: 10, archers: 10 })
    expect(strike.damageDealt).toBeGreaterThan(0)
    expect(strike.remainingHp).toBeLessThanOrEqual(stateBefore.boss!.maxHp)
  })

  it('T7: Daily 5-Minute Tactical Puzzle deterministic spec, medal thresholds, and idempotent reward claim', async () => {
    const today = utcDateKey()
    const p1 = dailyPuzzleFor(today)
    const p2 = dailyPuzzleFor(today)
    expect(p1.seed).toBe(p2.seed)
    expect(p1.archetype).toBe(p2.archetype)
    expect(puzzleMedalFor(240, p1)).toBe('gold')
    expect(puzzleMedalFor(360, p1)).toBe('silver')
    expect(puzzleMedalFor(600, p1)).toBe('bronze')

    const playerA = { id: TEST_UID_A, name: `Puzzler_${RUN_TAG}` }
    const first = await submitDailyPuzzleRun(playerA, { dateKey: today, durationSeconds: 265, score: 4200 })
    expect(first.ok).toBe(true)
    expect(first.medal).toBe('gold')
    expect(first.renownAwarded).toBe(40)
    expect(first.hasteAwarded).toBe(10)
    expect(first.alreadyRewarded).toBe(false)

    // Second submission same day must NOT double-award Renown or Haste
    const second = await submitDailyPuzzleRun(playerA, { dateKey: today, durationSeconds: 220, score: 4800 })
    expect(second.alreadyRewarded).toBe(true)
    expect(second.renownAwarded).toBe(0)
    expect(second.hasteAwarded).toBe(0)
    expect(second.improved).toBe(true)

    const board = await listDailyPuzzleLeaderboard({ dateKey: today, viewerId: TEST_UID_A })
    expect(board.myBest?.durationSeconds).toBe(220)
  })

  it('T9 & T10: Ranked Divisions (I–III), Soft ELO Reset, Season Archive, and Rival Head-to-Head Ledger', async () => {
    expect(rankDivisionForElo(1450, 2).provisional).toBe(true)
    expect(rankDivisionForElo(1450, 2).placementsRemaining).toBe(3)
    expect(rankDivisionForElo(1320, 10).label).toBe('Gold III')
    expect(rankDivisionForElo(1680, 12).label).toBe('Platinum I')
    expect(softResetElo(1700)).toBe(1500)
    expect(softResetElo(1200)).toBe(1200)

    const pA = { id: TEST_UID_A, name: `RivalA_${RUN_TAG}` }
    const pB = { id: TEST_UID_B, name: `RivalB_${RUN_TAG}` }
    ensurePlayerProfile(pA, true)
    ensurePlayerProfile(pB, true)
    recordRankedMatchResult([pA], [pB], 'Mirror Duel')

    const h2h = getRivalHeadToHead(TEST_UID_A, TEST_UID_B)
    expect(h2h.rankedWins).toBeGreaterThanOrEqual(1)
    expect(h2h.totalWins).toBeGreaterThanOrEqual(1)

    const archiveKey = `test-era-${RUN_TAG}`
    const archivedCount = await archiveAndSoftResetRankedSeason(archiveKey, 'Test Celestial Era')
    expect(archivedCount).toBeGreaterThanOrEqual(1)
    const archives = listRankedSeasonArchives(TEST_UID_A)
    expect(archives.some(a => a.seasonKey === archiveKey)).toBe(true)
  })

  it('T11 & T13: Workshop Cartographer Tiers, Curated Collections, and Community Cup Room Auto-Advance', async () => {
    expect(cartographerTierFor(0, 0)).toBe('Apprentice Scribe')
    expect(cartographerTierFor(12, 1)).toBe('Journeying Mapmaker')
    expect(cartographerTierFor(60, 10)).toBe('Master Cartographer')
    expect(cartographerTierFor(260, 20)).toBe('Grand Cartographer')

    const cols = listWorkshopCollections(null)
    expect(cols.length).toBeGreaterThanOrEqual(4)

    const org = { id: TEST_UID_A, name: `Org_${RUN_TAG}` }
    const cup = await createCommunityTournament(org, {
      name: `Test Cup ${RUN_TAG}`,
      entrants: ['Marcus', 'Cleopatra', 'Kenji', 'Penthesilea'],
    })
    const roomCode = `T${String(RUN_TAG).slice(-4).padStart(4, '2')}`
    const linked = await attachRoomToTournamentMatch(org, cup.code, 'R1M1', roomCode)
    expect(linked.bracket.matches.find(m => m.id === 'R1M1')?.roomCode).toBe(roomCode)

    const advanced = await autoAdvanceTournamentByRoom(roomCode, 'Marcus')
    expect(advanced).toBe(true)
  })
})
