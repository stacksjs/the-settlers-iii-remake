import { describe, expect, it } from 'bun:test'
import { db } from '@stacksjs/database'
import { ENGAGEMENT_FLAG_NAMES, isEngagementFeatureActive } from '../../app/Engagement/Flags'
import {
  archiveEndedSeasonEras,
  ensureEngagementTables,
  listSeasonEraArchives,
  recordDailyCheckIn,
  submitDailyTrialRun,
} from '../../app/Engagement/Store'
import { getRetentionFunnelSummary, recordRetentionMilestone } from '../../app/Engagement/Telemetry'
import {
  applyResearchHaste,
  ensureKingdomTables,
  foundKingdomFor,
  launchPeacefulPvESiege,
  startAcademyResearch,
} from '../../app/Kingdom/Store'
import {
  blockUserFor,
  ensurePlayerProfile,
  getGuildMemberRole,
  listGuildMessages,
  sendGuildChatMessage,
  setGuildMemberRole,
  updatePlayerProfile,
} from '../../app/Social/Store'
import { advanceCommunityTournament, createCommunityTournament, listCommunityTournaments } from '../../app/Social/Tournaments'
import { CampaignProgress, createCampaignSession } from '../../resources/game/campaigns'
import { DAILY_EDICTS, dailyChallengeConfig, dailyChallengeFor, utcDateKey } from '../../resources/game/daily-challenge'
import { evaluateContractProgress } from '../../resources/game/daily-contracts'
import { buildLiveSiegeConfig, resolveSettlersRaid } from '@stacksjs/ts-game-engine/kingdom/kingdom-combat'
import { EMPTY_STOCK, simulateOfflineProduction } from '@stacksjs/ts-game-engine/kingdom/kingdom-sim'

describe('Waves K–O Regressions & Endgame Systems', () => {
  it('supports all 10 Daily Edicts, Imperator Hard Mode, and Heroic Campaigns (O9)', () => {
    expect(Object.keys(DAILY_EDICTS).length).toBe(10)
    const today = dailyChallengeFor('2026-07-15')
    const normalCfg = dailyChallengeConfig(today)
    const imperatorCfg = dailyChallengeConfig(today, { imperatorMode: true })
    expect(normalCfg.players[1]?.difficulty).toBe('normal')
    expect(imperatorCfg.players[1]?.difficulty).toBe('hard')

    const { session } = createCampaignSession('base-roman-01', { heroic: true })
    expect(session.state.players.some(p => p.controller === 'computer')).toBe(true)
    session.dispose()

    const prog = new CampaignProgress()
    prog.recordOutcome('tutorial', 'won', { heroic: true })
    const restored = CampaignProgress.restore(prog.snapshot())
    expect(restored.heroicCompleted.has('tutorial')).toBe(true)
  })

  it('credits stone harvest & enforces temple check in daily contracts (K17)', () => {
    const stoneContract = {
      id: 'econ-stone-30',
      slot: 0 as const,
      category: 'economy' as const,
      title: 'Quarry',
      description: 'Harvest stone',
      icon: 'stone',
      target: 30,
      rewardRenown: 60,
      rewardHasteMinutes: 15,
      ctaLabel: 'Open Empire',
      ctaUrl: '/kingdom',
      minValue: 1,
    }
    expect(evaluateContractProgress(stoneContract, { kingdomStoneHarvested: 25 }).progress).toBeGreaterThan(0)

    const templeContract = {
      id: 'faith-temple-devotion',
      slot: 1 as const,
      category: 'military_faith' as const,
      title: 'Temple',
      description: 'Temple devotion',
      icon: 'temple',
      target: 1,
      rewardRenown: 60,
      rewardHasteMinutes: 15,
      ctaLabel: 'Open Empire',
      ctaUrl: '/kingdom',
      minValue: 1,
    }
    expect(evaluateContractProgress(templeContract, { manna: 50, hasTemple: false }).progress).toBe(0)
    expect(evaluateContractProgress(templeContract, { manna: 50, hasTemple: true }).progress).toBe(1)
  })

  it('applies Pantheon Ascension bonuses and multi-civ Charter Auras in kingdom simulation (O2, O3)', () => {
    const buildings = [
      { id: 1, buildingType: 'castle' as const, level: 1, gridX: 4, gridY: 4, status: 'active' as const, startedAt: '', completesAt: '' },
      { id: 2, buildingType: 'woodcutter' as const, level: 2, gridX: 3, gridY: 4, status: 'active' as const, startedAt: '', completesAt: '' },
    ]
    const base = simulateOfflineProduction({ buildings, stock: EMPTY_STOCK(), elapsedSeconds: 3600, techLevels: {}, ascensionLevel: 0 })
    const ascended = simulateOfflineProduction({
      buildings,
      stock: EMPTY_STOCK(),
      elapsedSeconds: 3600,
      techLevels: {},
      ascensionLevel: 2,
      pantheonCharterCivs: ['roman', 'egyptian'],
    })
    expect(ascended.storageCap).toBeGreaterThan(base.storageCap)
    expect(ascended.ratesPerHour.logs).toBeGreaterThan(base.ratesPerHour.logs)
  })

  it('applies Settlers III combat stances and garrison-backed Live Siege configs (O8)', () => {
    const siegeCfg = buildLiveSiegeConfig({
      seed: 12345,
      attackerCiv: 'roman',
      defenderName: 'Cleo',
      defenderCiv: 'egyptian',
      defenderAge: 3,
      defenderWatchtowers: 4,
      defenderVeteranRank: 3,
      defenderGoldBars: 60,
    })
    expect(siegeCfg.players[1]?.difficulty).toBe('hard')
    expect(siegeCfg.combatRules?.elevationBonus).toBe(true)

    const phalanx = resolveSettlersRaid({
      seed: 99,
      attacker: {
        civilization: 'roman',
        units: { swordsmen: 10, archers: 10, spearmen: 20, priests: 0, siege: 0, donkeys: 2, ships: 0 },
        stance: 'phalanx',
        goldBars: 10,
      },
      defender: {
        civilization: 'roman',
        units: { swordsmen: 10, archers: 10, spearmen: 10, priests: 0, siege: 0, donkeys: 0, ships: 0 },
        watchtowerLevels: 1,
        healerTentLevel: 1,
        goldBars: 10,
      },
      defenderStock: { ...EMPTY_STOCK(), planks: 300 },
      defenderVaultFloor: 100,
      attackerAge: 2,
      defenderAge: 2,
    })
    expect(phalanx.rounds.length).toBeGreaterThan(0)
    expect(phalanx.attackerKampfkraftPct).toBeGreaterThanOrEqual(80)
  })

  it('enforces Live-Ops feature flags, retention telemetry, and season era archives (O9, O10, O13)', async () => {
    expect(ENGAGEMENT_FLAG_NAMES).toContain('liveops.double_renown_weekend')
    expect(ENGAGEMENT_FLAG_NAMES).toContain('liveops.ashen_armada_boss')
    const active = await isEngagementFeatureActive('engagement.daily_hub', 996001)
    expect(active).toBe(true)

    await recordRetentionMilestone(996001, 'first_daily', { test: true })
    const summary = await getRetentionFunnelSummary()
    expect(summary.milestones.first_daily).toBeGreaterThanOrEqual(1)

    ensureEngagementTables()
    db.unsafe(
      'INSERT OR REPLACE INTO "season_progresses" ("user_id", "season_key", "renown", "tier", "claimed_tiers_json", "unlocked_cosmetics_json", "guild_tag_snapshot", "weekly_guild_renown", "weekly_guild_week_key") VALUES (?, ?, ?, ?, \'[]\', \'[]\', \'\', 0, \'\')',
      [996001, 'legacy-era-0', 4200, 14],
    ).execute()
    archiveEndedSeasonEras()
    const archives = listSeasonEraArchives(996001)
    expect(archives.some(a => a.seasonId === 'legacy-era-0' && a.finalTier === 14)).toBe(true)
  })

  it('blocks guest streak forgery, short <30s daily wins, and directional unblock exploits (K16, L2, L5)', async () => {
    const todayKey = utcDateKey()
    const checkIn = await recordDailyCheckIn(
      { id: 996101, name: 'GuestMigrator' },
      { localStreak: { completedDates: [todayKey, '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'] } },
    )
    expect(checkIn.streak.currentStreak).toBeLessThanOrEqual(3)

    const today = dailyChallengeFor(todayKey)
    let shortRejected = false
    try {
      await submitDailyTrialRun(
        { id: 996101, name: 'GuestMigrator' },
        { dateKey: todayKey, seed: today.seed, outcome: 'won', score: 9999, durationSeconds: 10, settlers: 20, buildings: 5, goldBars: 2, checksum: 'abc' },
      )
    }
    catch {
      shortRejected = true
    }
    expect(shortRejected).toBe(true)

    const victim = { id: 996201, name: 'Victim' }
    const attacker = { id: 996202, name: 'Attacker' }
    ensurePlayerProfile(victim)
    ensurePlayerProfile(attacker)
    blockUserFor(victim, attacker.id)
    // Attacker calling blockUserFor(victim) must NOT delete victim's block row
    blockUserFor(attacker, victim.id)
    const rows = db.unsafe(
      'SELECT "requester_id", "addressee_id", "status" FROM "friendships" WHERE "requester_id" = ? AND "addressee_id" = ? AND "status" = \'blocked\'',
      [victim.id, attacker.id],
    ).execute() as unknown as Array<{ status: string }>
    expect(rows.length).toBe(1)
  })

  it('supports guild officer governance, live guild chat, peaceful PvE siege, research haste, and persisted cups (O4, O5, O7, O14)', async () => {
    const founder = { id: 996301, name: 'Founder' }
    const member = { id: 996302, name: 'Member' }
    ensureKingdomTables()
    ensurePlayerProfile(founder)
    // Reset test rows so repeated runs stay 100% deterministic (tables may not exist yet on a fresh CI DB)
    for (const [sql, params] of [
      ['DELETE FROM "guild_memberships" WHERE "guild_tag" = \'KO99\'', []],
      ['DELETE FROM "guild_messages" WHERE "guild_tag" = \'KO99\'', []],
      ['DELETE FROM "kingdom_researches" WHERE "user_id" = ?', [founder.id]],
      ['DELETE FROM "kingdom_buildings" WHERE "user_id" = ?', [founder.id]],
      ['DELETE FROM "kingdoms" WHERE "user_id" = ?', [founder.id]],
      ['DELETE FROM "player_profiles" WHERE "user_id" IN (?, ?)', [founder.id, member.id]],
    ] as const) {
      try { db.unsafe(sql, [...params]).execute() } catch { /* table created on demand below */ }
    }
    ensurePlayerProfile(founder)
    ensurePlayerProfile(member)
    updatePlayerProfile(founder, { guildTag: 'KO99' })
    updatePlayerProfile(member, { guildTag: 'KO99' })
    expect(getGuildMemberRole('KO99', founder.id)).toBe('founder')
    expect(getGuildMemberRole('KO99', member.id)).toBe('member')

    setGuildMemberRole(founder, member.id, 'officer')
    expect(getGuildMemberRole('KO99', member.id)).toBe('officer')

    const msg = await sendGuildChatMessage(founder, 'Rally at dawn!')
    expect(msg.guildTag).toBe('KO99')
    const chat = listGuildMessages(member, 10)
    expect(chat.messages.some(m => m.body === 'Rally at dawn!')).toBe(true)

    const st = await foundKingdomFor(founder, { name: 'Ascendia', civilization: 'roman', slotIndex: 0 })
    const capId = st.colonies[0]!.id
    // Grant resources to start research and test Research Haste
    db.unsafe('UPDATE "kingdoms" SET "stock_json" = ?, "haste_minutes_bank" = 60 WHERE "id" = ?', [
      JSON.stringify({ ...EMPTY_STOCK, planks: 500, stone: 500, gold: 50, manna: 50, bread: 200, weapons: 50 }),
      capId,
    ]).execute()
    await startAcademyResearch(founder, capId, 'vault-masonry')
    const hasted = await applyResearchHaste(founder, 15)
    expect(hasted.empireHasteMinutes).toBeLessThan(60)

    const pve = await launchPeacefulPvESiege(founder, capId)
    expect(pve.reportId).toBeGreaterThan(0)

    const cup = await createCommunityTournament(founder, { name: 'Wave O Cup', entrants: ['Marcus', 'Cleo', 'Hiro', 'Penthesilea'] })
    expect(cup.code.startsWith('CUP-')).toBe(true)
    const advanced = await advanceCommunityTournament(founder, cup.code, 'R1M1', 'Marcus')
    expect(advanced.bracket.matches.find(m => m.id === 'R1M1')?.winner).toBe('Marcus')
    expect((await listCommunityTournaments(10)).some(t => t.code === cup.code)).toBe(true)
  })
})
