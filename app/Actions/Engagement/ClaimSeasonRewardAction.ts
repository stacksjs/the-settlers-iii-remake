import { Action } from '@stacksjs/actions'
import { claimSeasonTierReward } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Claim Season Reward',
  description: 'Claim an unlocked cosmetic banner, title, frame, shield, or crate from the Royal Chronicle track',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return claimSeasonTierReward(player, Number(body.tier ?? 0))
    })
  },
})
