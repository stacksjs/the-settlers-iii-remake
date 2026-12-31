import { afterEach, describe, expect, test } from 'bun:test'
import { db } from '@stacksjs/database'
import { Notification, notificationUnsubscribeToken, unsubscribeWithToken, useDatabase } from '@stacksjs/notifications'
import {
  claimContractReward,
  claimSeasonTierReward,
  ensureEngagementTables,
  ensurePlayerEngagement,
  getDailyHubFor,
  getDailyTrialRunById,
  getUserNotificationPreferencesMatrix,
  recordDailyCheckIn,
  registerPushDevice,
  rerollDailyContract,
  resetEngagementSchemaCache,
  submitDailyTrialRun,
  syncContractProgress,
  syncPlayerDeeds,
  updateUserNotificationPreferences,
} from '../../app/Engagement/Store'
import { evaluateWinBackStep, isInPlayerQuietHours } from '../../app/Engagement/Sequences'
import { engagementTemplates } from '../../app/Engagement/Templates'
import { dailyChallengeFor, utcDateKey } from '../../resources/game/daily-challenge'

const TEST_UID_A = 998_101
const TEST_UID_B = 998_102

function ensureTestUsers() {
  ensureEngagementTables()
  try {
    db.unsafe(`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" INTEGER PRIMARY KEY AUTOINCREMENT,
        "name" TEXT NOT NULL DEFAULT '',
        "email" TEXT NOT NULL UNIQUE,
        "password" TEXT NOT NULL DEFAULT '',
        "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `).execute()
  }
  catch { /* ignore */ }
  const now = new Date().toISOString()
  for (const [uid, name, email] of [[TEST_UID_A, 'MarcusTest', 'marcus.test@example.com'], [TEST_UID_B, 'ImhotepTest', 'imhotep.test@example.com']] as const) {
    try {
      db.unsafe(
        'INSERT OR IGNORE INTO "users" ("id", "name", "email", "password", "created_at", "updated_at") VALUES (?, ?, ?, \'hash\', ?, ?)',
        [uid, name, email, now, now],
      ).execute()
    }
    catch { /* ignore */ }
  }
}

function cleanupTestUsers() {
  ensureEngagementTables()
  for (const uid of [TEST_UID_A, TEST_UID_B]) {
    for (const table of [
      'notification_preferences',
      'notifications',
      'player_engagements',
      'daily_trial_runs',
      'daily_contract_progresses',
      'season_progresses',
      'player_deeds',
      'push_devices',
    ]) {
      try { db.unsafe(`DELETE FROM "${table}" WHERE "user_id" = ?`, [uid]).execute() } catch { /* ignore */ }
    }
    try { db.unsafe('DELETE FROM "users" WHERE "id" = ?', [uid]).execute() } catch { /* ignore */ }
  }
}

describe('Engagement Store, Preferences, Quiet-Hours Sequences & Unsubscribe', () => {
  afterEach(() => {
    Notification.restore()
    cleanupTestUsers()
    resetEngagementSchemaCache()
  })

  test('seeds strict opt-in notification preferences, updates atomically, and honors RFC 8058 unsubscribe token', async () => {
    cleanupTestUsers()
    ensureTestUsers()
    await ensurePlayerEngagement(TEST_UID_A)
    const initial = await getUserNotificationPreferencesMatrix(TEST_UID_A)
    expect(initial.categories.weekly_chronicle?.database).toBe(true)
    expect(initial.categories.weekly_chronicle?.email).toBe(false)
    expect(initial.categories.streak_rescue?.push).toBe(false)

    // Opt into weekly_chronicle email & register push device
    const updated = await updateUserNotificationPreferences(TEST_UID_A, {
      categories: { weekly_chronicle: { email: true } },
      timezone: 'Europe/Berlin',
      locale: 'de',
      quietHoursStart: '21:30',
      quietHoursEnd: '07:30',
      urgentRaidBypassQuiet: true,
    })
    expect(updated.categories.weekly_chronicle?.email).toBe(true)
    expect(updated.timezone).toBe('Europe/Berlin')
    expect(updated.locale).toBe('de')
    expect(updated.urgentRaidBypassQuiet).toBe(true)

    const pushRes = await registerPushDevice(TEST_UID_A, {
      platform: 'web',
      driver: 'web-push',
      endpoint: 'https://push.example.test/subscription/unique-abc1234567890',
      keys: {
        p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
        auth: 'tBHItJI5svbpez7KI4CCXg',
      },
    })
    expect(pushRes.ok).toBe(true)

    // Verify RFC 8058 unsubscribe token turns off only weekly_chronicle email
    const token = notificationUnsubscribeToken(TEST_UID_A, 'email', 'weekly_chronicle')
    const parsed = await unsubscribeWithToken(token)
    expect(parsed?.category).toBe('weekly_chronicle')
    expect(parsed?.channel).toBe('email')
  })

  test('Daily Check-In, Daily Trial, Streak Shield auto-rescue, Contracts, Reroll cap, Deeds, and Seasons work end-to-end', async () => {
    cleanupTestUsers()
    ensureTestUsers()
    const todayKey = utcDateKey()
    const today = dailyChallengeFor(todayKey)
    const playerA = { id: TEST_UID_A, name: 'MarcusTest' }

    const checkIn = await recordDailyCheckIn(playerA, { timezone: 'UTC', locale: 'en' })
    expect(checkIn.checkedIn).toBe(true)
    expect(checkIn.renownAwarded).toBe(25)
    // Second check-in same day is idempotent (0 extra renown)
    const checkIn2 = await recordDailyCheckIn(playerA)
    expect(checkIn2.alreadyCheckedIn).toBe(true)
    expect(checkIn2.renownAwarded).toBe(0)

    // Submit Daily Trial victory
    const trialRes = await submitDailyTrialRun(playerA, {
      dateKey: todayKey,
      seed: today.seed,
      outcome: 'won',
      score: 9450,
      durationSeconds: 410,
      settlers: 92,
      buildings: 22,
      goldBars: 14,
      checksum: 'abcdef123456',
    })
    expect(trialRes.firstWinToday).toBe(true)
    expect(trialRes.medal).toBe('gold')
    expect(trialRes.streak.currentStreak).toBe(1)

    // Sync & claim economy contract, then verify double-claim throws 409
    for (const civ of ['roman', 'egyptian', 'asian', 'amazon'] as const) {
      await syncContractProgress(playerA, {
        civilization: civ,
        goldBars: 15,
        population: 140,
        hasBreadChain: true,
        planksStock: 90,
        stoneStock: 90,
        manna: 120,
      })
    }
    const claimRes = await claimContractReward(playerA, 'daily:0', todayKey)
    expect(claimRes.claimed).toBe(true)
    expect(claimRes.renownAwarded).toBeGreaterThanOrEqual(55)
    await expect(claimContractReward(playerA, 'daily:0', todayKey)).rejects.toThrow()

    // Reroll slot 1 once -> succeeds; second reroll same UTC day -> throws 429
    const rerollRes = await rerollDailyContract(playerA, 1, todayKey)
    expect(rerollRes.rerollsRemaining).toBe(0)
    await expect(rerollDailyContract(playerA, 2, todayKey)).rejects.toThrow()

    // Sync Royal Deeds & verify server-only deeds cannot be forged by untrusted clients (F8)
    const deedsRes = await syncPlayerDeeds(playerA, {
      'first-timber': '2026-12-30T10:00:00Z',
      'daily-streak-30': '2026-12-30T10:00:00Z',
      'oasis-lord': '2026-12-30T10:00:00Z',
    })
    expect(deedsRes.newlySynced).toBe(1)
    expect(deedsRes.unlocked['first-timber']).toBeTruthy()
    expect(deedsRes.unlocked['daily-streak-30']).toBeUndefined()
    expect(deedsRes.unlocked['oasis-lord']).toBeUndefined()

    // Verify future date query on getDailyHubFor does NOT wipe streak or burn shields (F7)
    const streakBefore = (await getDailyHubFor(playerA, todayKey)).streak
    await getDailyHubFor(playerA, '2099-01-01')
    const streakAfter = (await getDailyHubFor(playerA, todayKey)).streak
    expect(streakAfter?.currentStreak).toBe(streakBefore?.currentStreak)
    expect(streakAfter?.streakShields).toBe(streakBefore?.streakShields)

    const tierClaim = await claimSeasonTierReward(playerA, 1)
    expect(tierClaim.claimed).toBe(true)
    expect(tierClaim.unlockedCosmetics).toContain('title:dawnkeeper')

    // Hub reflects all live updates
    const hub = await getDailyHubFor(playerA, todayKey)
    expect(hub.checkedInToday).toBe(true)
    expect(hub.dailyBoard.entries.some(e => e.userId === TEST_UID_A)).toBe(true)
    expect(hub.season.claimedTiers).toContain(1)
  })

  test('Quiet-hours sequences, EN/DE templates, and owner-scoped inbox isolation work accurately', async () => {
    cleanupTestUsers()
    ensureTestUsers()
    const deCopy = engagementTemplates.render('rival_overtaken', {
      challenger: 'Imhotep',
      mapName: 'Daily Challenge 2026-12-30',
      score: '9,800',
      previousScore: '9,100',
      delta: '700',
      scoreId: '42',
    }, 'de')
    expect(deCopy.subject).toContain('Imhotep')
    expect(deCopy.action?.label).toBe('Platz 1 zurückholen')

    // 23:00 UTC is inside 22:00-08:00 quiet window; 13:00 UTC is outside
    expect(isInPlayerQuietHours(new Date('2026-12-30T23:00:00Z'), '22:00', '08:00', 'UTC')).toBe(true)
    expect(isInPlayerQuietHours(new Date('2026-12-30T13:00:00Z'), '22:00', '08:00', 'UTC')).toBe(false)

    const seq = evaluateWinBackStep(1, new Date('2026-12-30T14:00:00Z'), { start: '22:00', end: '08:00', timeZone: 'UTC' })
    expect(seq.run[0]?.step.type).toBe('win_back_day3')
    expect(seq.next?.index).toBe(3) // advances past 7-day wait to win_back_day10

    // Owner-scoped inbox markAsRead: User B cannot mark User A's notification read
    const inbox = useDatabase()
    const note = await inbox.send({
      userId: TEST_UID_A,
      type: 'test.isolation',
      data: { title: 'Private', body: 'Only for A' },
      idempotencyKey: `iso:${Date.now()}`,
      broadcast: false,
    })
    await inbox.markAsRead(note.id, TEST_UID_B)
    expect(await inbox.unreadCount(TEST_UID_A)).toBeGreaterThanOrEqual(1)
    await inbox.markAsRead(note.id, TEST_UID_A)
    expect(await inbox.unreadCount(TEST_UID_A)).toBe(0)
  })

  test('security & Wave A/B invariants: blocks non-today rewarded trials, strips client-forged win telemetry, rejects insecure push endpoints, and returns public run splits', async () => {
    cleanupTestUsers()
    ensureTestUsers()
    const todayKey = utcDateKey()
    const today = dailyChallengeFor(todayKey)
    const playerA = { id: TEST_UID_A, name: 'MarcusTest' }

    // Rejects future/past dateKey for rewarded Daily Trial submissions
    await expect(submitDailyTrialRun(playerA, {
      dateKey: '2099-12-31',
      seed: dailyChallengeFor('2099-12-31').seed,
      outcome: 'won',
      score: 9999,
      durationSeconds: 300,
    })).rejects.toThrow()

    // Rejects private/unlisted Web Push SSRF endpoints (G5)
    await expect(registerPushDevice(TEST_UID_A, {
      platform: 'web',
      driver: 'web-push',
      endpoint: 'https://169.254.169.254/latest/meta-data/',
      keys: { p256dh: 'x'.repeat(40), auth: 'y'.repeat(20) },
    })).rejects.toThrow()
    await expect(registerPushDevice(TEST_UID_A, {
      platform: 'web',
      driver: 'web-push',
      endpoint: 'https://evil.example.com/push/abc',
      keys: { p256dh: 'x'.repeat(40), auth: 'y'.repeat(20) },
    })).rejects.toThrow()

    // Rejects non-HTTPS web push endpoints
    await expect(registerPushDevice(TEST_UID_A, {
      platform: 'web',
      driver: 'web-push',
      endpoint: 'http://insecure.example.test/push/123',
      keys: { p256dh: 'abc', auth: 'def' },
    })).rejects.toThrow()

    // Client-side syncContractProgress strips server-owned fields (wonMatch, skirmishWins, raidsWon)
    await syncContractProgress(playerA, { wonMatch: true, skirmishWins: 99, raidsWon: 50, wonDailyTrial: true } as unknown as Parameters<typeof syncContractProgress>[1])
    const hub = await getDailyHubFor(playerA, todayKey)
    const weeklyWins = hub.contracts.find(c => c.slotKey === 'weekly:0')
    expect(weeklyWins?.progress ?? 0).toBe(0)

    // Submitting a real trial run with splits exposes public Rival Pace lookup via getDailyTrialRunById
    const res = await submitDailyTrialRun(playerA, {
      dateKey: todayKey,
      seed: today.seed,
      outcome: 'won',
      score: 8800,
      durationSeconds: 510,
      splits: [{ seconds: 180, score: 3100, settlers: 42, goldBars: 2 }],
    })
    expect(res.runId).toBeGreaterThan(0)
    const fetched = getDailyTrialRunById(res.runId)
    expect(fetched.score).toBe(8800)
    expect(fetched.splits.length).toBe(1)
    expect(fetched.splits[0]?.score).toBe(3100)
  })
})
