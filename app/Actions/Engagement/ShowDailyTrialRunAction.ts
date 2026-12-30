import { Action } from '@stacksjs/actions'
import { getDailyTrialRunById } from '../../Engagement/Store'
import { answer } from '../../Multiplayer/Http'

export default new Action({
  name: 'Show Daily Trial Run',
  description: 'Return a public Daily Trial run and milestone splits for Rival Pace / Challenge-a-Friend HUD',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const id = Number(request.getParam('id') ?? 0)
      return getDailyTrialRunById(id)
    })
  },
})
