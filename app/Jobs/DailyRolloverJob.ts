import { Job } from '@stacksjs/queue'
import { dailyChallengeFor, previousUtcDateKey, utcDateKey } from '../../resources/game/daily-challenge'
import { currentSeasonFor } from '../../resources/game/seasons'
import { postDailyRolloverWebhook } from '../Engagement/CommunityWebhooks'
import { ensureWeekendWorldBoss } from '../Kingdom/Endgame'
import { archiveAndSoftResetRankedSeason } from '../Social/RankedSeasons'
import { ensureStarterWorkshopMaps } from '../Workshop/StarterMaps'
import {
  archiveEndedSeasonEras,
  getCommunityGoalState,
  getDailySpotlight,
  invalidateDailyBoardCache,
  listDailyTrialLeaderboard,
  rollDailySpotlight,
  settleYesterdayDailyTrial,
} from '../Engagement/Store'

export default new Job({
  name: 'DailyRolloverJob',
  description: 'Settle yesterday\'s Daily Trial podium (idempotently), archive ended seasons, rotate Daily Workshop Spotlight, post webhooks, and warm caches at 00:01 UTC',
  queue: 'default',
  tries: 3,
  backoff: [30, 120, 300],
  async handle(payload?: { dateKey?: string }) {
    const todayKey = payload?.dateKey || utcDateKey()
    const yesterdayKey = previousUtcDateKey(todayKey)
    const settled = await settleYesterdayDailyTrial(yesterdayKey)
    const archivedSeasons = archiveEndedSeasonEras()
    let rankedArchived = 0
    if (archivedSeasons > 0) {
      const prevSeason = currentSeasonFor(new Date(Date.now() - 86_400_000))
      rankedArchived = await archiveAndSoftResetRankedSeason(prevSeason.seasonKey, prevSeason.name).catch(() => 0)
    }
    await ensureStarterWorkshopMaps().catch(() => {})
    const spotlightRolled = rollDailySpotlight(todayKey)
    const worldBoss = await ensureWeekendWorldBoss().catch(() => null)
    getCommunityGoalState()
    await invalidateDailyBoardCache(yesterdayKey)
    await invalidateDailyBoardCache(todayKey)
    const today = dailyChallengeFor(todayKey)
    const spotlight = getDailySpotlight(todayKey)
    let podiumSummary: string | undefined
    try {
      const board = await listDailyTrialLeaderboard({ dateKey: yesterdayKey, limit: 3 })
      if (board.entries.length > 0) {
        podiumSummary = board.entries
          .slice(0, 3)
          .map((e, i) => `#${i + 1} ${e.playerName} (${Number(e.score || 0).toLocaleString('en-US')} pts)`)
          .join(' · ')
      }
    }
    catch { /* optional summary */ }
    await postDailyRolloverWebhook({
      dateKey: todayKey,
      edictTitle: today.edictTitle,
      seed: today.seed,
      civilization: today.civilization,
      rivalCiv: today.rivalCiv,
      spotlightTitle: spotlight?.title,
      podiumSummary,
    })
    return { todayKey, yesterdayKey, settled, archivedSeasons, rankedArchived, spotlightRolled, worldBossActive: Boolean(worldBoss) }
  },
})
