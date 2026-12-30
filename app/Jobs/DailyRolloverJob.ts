import { Job } from '@stacksjs/queue'
import { previousUtcDateKey, utcDateKey } from '../../resources/game/daily-challenge'
import {
  getCommunityGoalState,
  invalidateDailyBoardCache,
  rollDailySpotlight,
  settleYesterdayDailyTrial,
} from '../Engagement/Store'

export default new Job({
  name: 'DailyRolloverJob',
  description: 'Settle yesterday\'s Daily Trial podium (idempotently), rotate Daily Workshop Spotlight, and warm caches at 00:01 UTC',
  queue: 'default',
  tries: 3,
  backoff: [30, 120, 300],
  async handle(payload?: { dateKey?: string }) {
    const todayKey = payload?.dateKey || utcDateKey()
    const yesterdayKey = previousUtcDateKey(todayKey)
    const settled = await settleYesterdayDailyTrial(yesterdayKey)
    const spotlightRolled = rollDailySpotlight(todayKey)
    getCommunityGoalState()
    await invalidateDailyBoardCache(yesterdayKey)
    await invalidateDailyBoardCache(todayKey)
    return { todayKey, yesterdayKey, settled, spotlightRolled }
  },
})
