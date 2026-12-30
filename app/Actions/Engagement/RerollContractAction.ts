import { Action } from '@stacksjs/actions'
import { rerollDailyContract } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Reroll Daily Contract',
  description: 'Use the once-per-UTC-day free reroll on an unclaimed Daily Contract slot',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return rerollDailyContract(player, Number(body.slot ?? -1))
    })
  },
})
