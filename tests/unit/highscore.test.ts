import { afterAll, describe, expect, it } from 'bun:test'
import { db } from '@stacksjs/database'
import { getHighscoreReplay, listHighscores, recordHighscore } from '../../app/Highscores/Store'
import { CAMPAIGN_MISSIONS } from '../../resources/game/campaigns'
import { newSession } from '../../resources/game/controller'
import {
  computeSettlementScore,
  formatScoreDuration,
  readLocalHighscores,
  saveLocalHighscore,
} from '../../resources/game/highscore'

const TEST_USER_A = 990_001
const TEST_USER_B = 990_002

function cleanupTestScores(): void {
  try {
    db.unsafe('DELETE FROM "highscores" WHERE "user_id" IN (?, ?)', [TEST_USER_A, TEST_USER_B]).execute()
  }
  catch {
    // Table may not exist if test failed before creation
  }
}

describe('settlement highscores', () => {
  afterAll(() => {
    cleanupTestScores()
  })

  it('computes a deterministic score breakdown and adds victory + speed bonuses on win', () => {
    const session = newSession(42, 'roman')
    const base = computeSettlementScore(session, 1, false)
    const repeat = computeSettlementScore(session, 1, false)
    const won = computeSettlementScore(session, 1, true)

    expect(base).toEqual(repeat)
    expect(base.population).toBeGreaterThan(0)
    expect(base.activeBuildings).toBeGreaterThanOrEqual(1)
    expect(base.ownedTiles).toBeGreaterThan(0)
    expect(base.settlers).toBeGreaterThan(0)
    expect(base.buildings).toBeGreaterThan(0)
    expect(base.victoryBonus).toBe(0)
    expect(base.total).toBe(base.settlers + base.buildings + base.economy + base.territory)

    expect(won.victoryBonus).toBeGreaterThanOrEqual(2500)
    expect(won.total).toBe(base.total + won.victoryBonus)
    session.dispose()
  })

  it('formats durations cleanly across seconds, minutes, and hours', () => {
    expect(formatScoreDuration(0)).toBe('0:00')
    expect(formatScoreDuration(65)).toBe('1:05')
    expect(formatScoreDuration(3665)).toBe('1h 01m')
  })

  it('stores, ranks, and caps local personal bests in storage', () => {
    const bag = new Map<string, string>()
    const storage = {
      getItem: (key: string) => bag.get(key) ?? null,
      setItem: (key: string, value: string) => { bag.set(key, value) },
    }

    saveLocalHighscore({
      playerName: 'Julius',
      civilization: 'roman',
      mode: 'skirmish',
      mapName: 'Continent',
      outcome: 'won',
      score: 4200,
      settlers: 60,
      buildings: 12,
      territory: 420,
      goldBars: 3,
      durationSeconds: 700,
    }, storage)

    saveLocalHighscore({
      playerName: 'Cleopatra',
      civilization: 'egyptian',
      mode: 'campaign',
      mapName: 'Nile Crossing',
      outcome: 'won',
      score: 6850,
      settlers: 92,
      buildings: 19,
      territory: 640,
      goldBars: 8,
      durationSeconds: 510,
    }, storage)

    const ranked = readLocalHighscores(storage)
    expect(ranked.length).toBe(2)
    expect(ranked[0]?.playerName).toBe('Cleopatra')
    expect(ranked[0]?.rank).toBe(1)
    expect(ranked[1]?.playerName).toBe('Julius')
    expect(ranked[1]?.rank).toBe(2)
  })

  it('records, ranks, filters, and deduplicates scores in SQLite', async () => {
    cleanupTestScores()

    const first = await recordHighscore({ id: TEST_USER_A, name: 'Marcus' }, {
      civilization: 'roman',
      mode: 'campaign',
      mapName: 'Roman I: Shore of Hope',
      outcome: 'won',
      score: 5400,
      settlers: 74,
      buildings: 16,
      territory: 510,
      goldBars: 4,
      durationSeconds: 612,
      checksum: 'abcdef0123456789',
    })
    expect(first.duplicate).toBe(false)
    expect(first.entry.civilization).toBe('roman')
    expect(first.entry.score).toBe(5400)

    const dup = await recordHighscore({ id: TEST_USER_A, name: 'Marcus' }, {
      civilization: 'roman',
      mode: 'campaign',
      mapName: 'Roman I: Shore of Hope',
      outcome: 'won',
      score: 5400,
      settlers: 74,
      buildings: 16,
      territory: 510,
      goldBars: 4,
      durationSeconds: 612,
      checksum: 'abcdef0123456789',
    })
    expect(dup.duplicate).toBe(true)
    expect(dup.entry.id).toBe(first.entry.id)

    const higher = await recordHighscore({ id: TEST_USER_B, name: 'Penthesilea' }, {
      civilization: 'amazon',
      mode: 'skirmish',
      mapName: 'Highlands',
      outcome: 'won',
      score: 8120,
      settlers: 110,
      buildings: 24,
      territory: 880,
      goldBars: 12,
      durationSeconds: 495,
      checksum: '9988776655443322',
    })
    expect(higher.duplicate).toBe(false)
    expect(higher.rank).toBe(1)

    const amazonOnly = listHighscores({ civilization: 'amazon', limit: 10 })
    expect(amazonOnly.entries.some(e => e.playerName === 'Penthesilea' && e.score === 8120)).toBe(true)
    expect(amazonOnly.entries.every(e => e.civilization === 'amazon')).toBe(true)

    const personalA = listHighscores({ userId: TEST_USER_A })
    expect(personalA.personal.some(e => e.id === first.entry.id)).toBe(true)

    await expect(recordHighscore({ id: TEST_USER_A, name: 'Marcus' }, {
      civilization: 'martian',
      mode: 'skirmish',
      mapName: 'Bad Civ',
      score: 1000,
    })).rejects.toThrow()

    await expect(recordHighscore({ id: TEST_USER_A, name: 'Marcus' }, {
      civilization: 'roman',
      mode: 'skirmish',
      mapName: 'Zero Score',
      score: 0,
    })).rejects.toThrow()
  })

  it('tracks campaign chapter speedruns and stores/fetches attached replay JSON', async () => {
    cleanupTestScores()

    const slot = CAMPAIGN_MISSIONS[0]!.slot
    const replayPayload = JSON.stringify({ version: 1, seed: 42, commands: [{ tick: 10, type: 'place-building' }] })

    const slower = await recordHighscore({ id: TEST_USER_A, name: 'Marcus' }, {
      civilization: 'roman',
      mode: 'campaign',
      campaignSlot: slot,
      mapName: CAMPAIGN_MISSIONS[0]!.title,
      outcome: 'won',
      score: 6400,
      settlers: 80,
      buildings: 18,
      territory: 540,
      goldBars: 5,
      durationSeconds: 720,
      checksum: 'aaa111222333',
      replayJson: replayPayload,
    })

    const faster = await recordHighscore({ id: TEST_USER_B, name: 'Livia' }, {
      civilization: 'roman',
      mode: 'campaign',
      campaignSlot: slot,
      mapName: CAMPAIGN_MISSIONS[0]!.title,
      outcome: 'won',
      score: 5900,
      settlers: 64,
      buildings: 14,
      territory: 410,
      goldBars: 3,
      durationSeconds: 415,
      checksum: 'bbb444555666',
    })

    const speedruns = listHighscores({ mode: 'campaign', campaignSlot: slot, sort: 'speedrun' })
    const relevant = speedruns.entries.filter(e => e.id === slower.entry.id || e.id === faster.entry.id)
    expect(relevant.length).toBe(2)
    expect(relevant[0]?.id).toBe(faster.entry.id)
    expect(relevant[0]?.hasReplay).toBe(false)
    expect(relevant[1]?.id).toBe(slower.entry.id)
    expect(relevant[1]?.hasReplay).toBe(true)

    const fetchedReplay = getHighscoreReplay(slower.entry.id)
    expect(fetchedReplay.replayJson).toBe(replayPayload)
    expect(fetchedReplay.campaignSlot).toBe(slot)

    expect(() => getHighscoreReplay(faster.entry.id)).toThrow()
  })
})
