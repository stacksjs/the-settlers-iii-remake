import { Job } from '@stacksjs/queue'
import { dailyChallengeFor, previousUtcDateKey, utcDateKey } from '../../resources/game/daily-challenge'
import { postDailyRolloverWebhook } from '../Engagement/CommunityWebhooks'
import {
  archiveEndedSeasonEras,
  getCommunityGoalState,
  getDailySpotlight,
  invalidateDailyBoardCache,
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
    const spotlightRolled = rollDailySpotlight(todayKey)
    getCommunityGoalState()
    await invalidateDailyBoardCache(yesterdayKey)
    await invalidateDailyBoardCache(todayKey)
    const today = dailyChallengeFor(todayKey)
    const spotlight = getDailySpotlight(todayKey)
    await postDailyRolloverWebhook({
      dateKey: todayKey,
      edictTitle: today.edictTitle,
      seed: today.seed,
      civilization: today.civilization,
      rivalCiv: today.rivalCiv,
      spotlightTitle: spotlight?.title,
    })
    return { todayKey, yesterdayKey, settled, archivedSeasons, spotlightRolled }
  },
})
