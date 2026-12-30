import { Action } from '@stacksjs/actions'
import { applyBuildingHaste } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Apply Earned Builder Haste',
  description: 'Spend Builder Haste minutes earned from classic matches to speed up a Capital upgrade',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return applyBuildingHaste(player, Number(body.kingdomId ?? 0), Number(request.getParam('id')), Number(body.minutes ?? 15))
    })
  },
})
