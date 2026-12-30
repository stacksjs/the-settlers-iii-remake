import { Action } from '@stacksjs/actions'
import { collectHarvest } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Collect Kingdom Harvest',
  description: 'Reconcile offline production chains and record harvested planks for Daily Contracts',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return collectHarvest(player, Number(body.kingdomId ?? 0))
    })
  },
})
