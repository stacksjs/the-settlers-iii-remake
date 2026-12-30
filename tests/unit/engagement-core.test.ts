import { describe, expect, test } from 'bun:test'
import { deedProgressSummary, evaluateDeedUnlocks, mergeUnlockedDeeds, ROYAL_DEEDS } from '../../resources/game/achievements'
import { computeDailyStreak, dailyChallengeConfig, dailyChallengeFor, dailyTrialMedalFor, mergeDailyStreakStates, recentArchiveDates } from '../../resources/game/daily-challenge'
import { communityGoalFor, dailyContractsFor, evaluateContractProgress, utcIsoWeekKey, weeklyDecreeFor } from '../../resources/game/daily-contracts'
import { composeHeraldDispatch, EMPIRE_STORY_ACTS, eraChapterForProgress, FOUNDING_GOVERNOR_DEEDS, storyActForAge } from '../../resources/game/empire-story'
import { guildCrownDataUrl, laurelFrameDataUrl, peaceShieldBadgeDataUrl } from '../../resources/game/rank-crests'
import { claimableTiersFor, currentSeasonFor, SEASON_TIERS, seasonTierForRenown } from '../../resources/game/seasons'

describe('Slice 1 — Engagement, Storyline, Contracts, Seasons & Synced Deeds', () => {
  test('dailyChallengeFor produces deterministic edicts, weekday blitz vs weekend grand, and 7-day archive', () => {
    // 2026-12-30 is Wednesday -> blitz; 2026-12-26 is Saturday -> grand
    const wed = dailyChallengeFor('2026-12-30')
    const wed2 = dailyChallengeFor('2026-12-30')
    const sat = dailyChallengeFor('2026-12-26')
    expect(wed).toEqual(wed2)
    expect(wed.format).toBe('blitz')
    expect(wed.size).toBe('small')
    expect(sat.format).toBe('grand')
    expect(sat.size).toBe('medium')
    expect(dailyChallengeConfig(wed).players.length).toBe(2)
    expect(dailyTrialMedalFor(wed, 'won', 400)).toBe('gold')
    expect(dailyTrialMedalFor(wed, 'won', 700)).toBe('silver')
    expect(dailyTrialMedalFor(wed, 'won', 1400)).toBe('bronze')
    expect(dailyTrialMedalFor(wed, 'attempted', 400)).toBe('none')

    const archive = recentArchiveDates('2026-12-30', 7)
    expect(archive).toEqual([
      '2026-12-29',
      '2026-12-28',
      '2026-12-27',
      '2026-12-26',
      '2026-12-25',
      '2026-12-24',
      '2026-12-23',
    ])
  })

  test('computeDailyStreak bridges 1-day misses with Streak Shields without double-counting shielded days', () => {
    // Missed 2026-12-28, shielded -> streak counts the 3 actual won days (26, 27, 29)
    const bridged = computeDailyStreak(['2026-12-26', '2026-12-27', '2026-12-29'], '2026-12-29', ['2026-12-28'])
    expect(bridged.currentStreak).toBe(3)
    expect(bridged.bestStreak).toBe(3)

    // Without shield, streak resets to 1
    const unshielded = computeDailyStreak(['2026-12-26', '2026-12-27', '2026-12-29'], '2026-12-29')
    expect(unshielded.currentStreak).toBe(1)
    expect(unshielded.bestStreak).toBe(2)

    // Guest-to-account union merge preserves all completed dates and shields
    const merged = mergeDailyStreakStates(
      { completedDates: ['2026-12-28', '2026-12-29'], bestScore: 5500 },
      { completedDates: ['2026-12-27'], shieldedDates: [], bestScore: 7100, streakShields: 2 },
      '2026-12-29',
    )
    expect(merged.completedDates).toEqual(['2026-12-27', '2026-12-28', '2026-12-29'])
    expect(merged.currentStreak).toBe(3)
    expect(merged.bestScore).toBe(7100)
    expect(merged.streakShields).toBe(2)
  })

  test('dailyContractsFor rotates deterministically, supports rerolls, and evaluates telemetry accurately', () => {
    const base = dailyContractsFor('2026-12-30')
    expect(base.length).toBe(3)
    expect(base.map(c => c.category)).toEqual(['economy', 'military_faith', 'frontier_community'])

    const rerolled = dailyContractsFor('2026-12-30', { 0: 1 })
    expect(rerolled[0]!.id).not.toBe(base[0]!.id)
    expect(rerolled[1]!.id).toBe(base[1]!.id)

    const econCheck = evaluateContractProgress(
      { id: 'econ-gold-6', slot: 0, category: 'economy', title: '', description: '', icon: '', target: 6, rewardRenown: 60, rewardHasteMinutes: 10, ctaLabel: '', ctaUrl: '' },
      { goldBars: 8 },
    )
    expect(econCheck.completed).toBe(true)
    expect(econCheck.progress).toBe(6)

    const week = utcIsoWeekKey(new Date('2026-12-30T12:00:00Z'))
    expect(week).toMatch(/^\d{4}-W\d{2}$/)
    expect(weeklyDecreeFor(week).steps.length).toBe(3)
    expect(communityGoalFor(week).targetValue).toBeGreaterThan(0)
  })

  test('Celestial Era seasons, 20-tier cosmetic track, 32 Royal Deeds, and Infinite Wager story hold', () => {
    expect(SEASON_TIERS.length).toBe(20)
    const season = currentSeasonFor(new Date('2026-12-30T12:00:00Z'))
    expect(season.daysRemaining).toBeGreaterThanOrEqual(1)
    expect(season.daysRemaining).toBeLessThanOrEqual(56)

    expect(seasonTierForRenown(0).tier).toBe(0)
    expect(seasonTierForRenown(100).tier).toBe(1)
    expect(seasonTierForRenown(5100).tier).toBe(20)
    expect(seasonTierForRenown(5100).paragonLevel).toBe(0)
    expect(seasonTierForRenown(9999).tier).toBeGreaterThan(20)
    expect(seasonTierForRenown(9999).paragonLevel).toBeGreaterThan(0)
    expect(claimableTiersFor(550, [1, 2])).toEqual([3, 4])

    expect(ROYAL_DEEDS.length).toBe(32)
    const empireDeeds = evaluateDeedUnlocks({
      buildings: 10,
      population: 40,
      goldBars: 10,
      soldiers: 12,
      maxSoldierRank: 1,
      mannaProduced: 30,
      ships: 1,
      siegeEngines: 0,
      territoryTiles: 300,
      hasSawmill: true,
      hasStonecutter: true,
      hasIronSmelter: false,
      hasTemple: true,
      dailyStreak: 7,
      empireFounded: true,
      empireRaidsWon: 2,
      empireWonderStage: 1,
      empireColonyFactions: 4,
    })
    expect(empireDeeds).toContain('daily-streak-7')
    expect(empireDeeds).toContain('founding-governor')
    expect(empireDeeds).toContain('first-raid-victory')
    expect(empireDeeds).toContain('wonder-architect')
    expect(empireDeeds).toContain('four-faction-emperor')

    const mergedDeeds = mergeUnlockedDeeds(
      { 'first-timber': '2026-12-28T10:00:00Z', 'invalid-id': '2026-12-28T10:00:00Z' },
      { 'first-timber': '2026-12-29T10:00:00Z', 'founding-governor': '2026-12-29T12:00:00Z' },
    )
    expect(mergedDeeds['first-timber']).toBe('2026-12-28T10:00:00Z')
    expect(mergedDeeds['founding-governor']).toBe('2026-12-29T12:00:00Z')
    expect(mergedDeeds['invalid-id']).toBeUndefined()
    expect(deedProgressSummary(mergedDeeds).unlockedCount).toBe(2)

    expect(EMPIRE_STORY_ACTS.length).toBe(5)
    expect(FOUNDING_GOVERNOR_DEEDS.length).toBe(12)
    expect(storyActForAge(3).age).toBe(3)
    expect(eraChapterForProgress('golden-tide', 200, 250).chapter).toBe(3)

    const urgentDispatch = composeHeraldDispatch({
      favoriteCiv: 'roman',
      streak: 5,
      incomingRaid: { attackerName: 'HorusVanguard', minutesLeft: 12 },
    })
    expect(urgentDispatch.tone).toBe('urgent')
    expect(urgentDispatch.speaker).toBe('Marcus')
    expect(urgentDispatch.ctaUrl).toBe('/kingdom?tab=war')

    expect(laurelFrameDataUrl('laurel-mythic').startsWith('data:image/svg+xml')).toBe(true)
    expect(peaceShieldBadgeDataUrl().startsWith('data:image/svg+xml')).toBe(true)
    expect(guildCrownDataUrl().startsWith('data:image/svg+xml')).toBe(true)
  })
})
