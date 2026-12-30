import { Action } from '@stacksjs/actions'
import { demolishBuilding } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Demolish Kingdom Building',
  description: 'Demolish a non-essential Capital building for a 50% Lv.1 resource refund to reclaim grid space',
  method: 'DELETE',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const buildingId = Number(request.getParam('id') ?? 0)
      const body = request.all() as Record<string, unknown>
      const kingdomId = Number(body.kingdomId ?? request.get('kingdomId') ?? 0)
      return demolishBuilding(player, kingdomId, buildingId)
    })
  },
})
