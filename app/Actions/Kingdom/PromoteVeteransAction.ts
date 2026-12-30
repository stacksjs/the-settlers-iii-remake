import { Action } from '@stacksjs/actions'
import { promoteCapitalVeterans } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Promote Capital Veterans',
  description: 'Spend Weapons, Divine Manna, and Gold to promote Capital garrison to Settlers III Veteran Rank 2 or 3 (+15% combat power/rank)',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return promoteCapitalVeterans(player, Number(body.kingdomId ?? 0))
    })
  },
})
