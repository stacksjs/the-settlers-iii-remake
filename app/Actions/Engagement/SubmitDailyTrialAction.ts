import { Action } from '@stacksjs/actions'
import { submitDailyTrialRun } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Submit Daily Trial Run',
  description: 'Record a verified Daily Trial run, update cloud streak & shields, and trigger rival overtakes',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return submitDailyTrialRun(player, request.all() as Record<string, unknown>)
    })
  },
})
