import { Action } from '@stacksjs/actions'
import { relocateBuilding } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Relocate Kingdom Building',
  description: 'Relocate an active Capital building to an empty plot to optimize Settlers III adjacency synergies',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const buildingId = Number(request.getParam('id') ?? 0)
      const body = request.all() as Record<string, unknown>
      return relocateBuilding(player, Number(body.kingdomId ?? 0), buildingId, {
        gridX: Number(body.gridX ?? -1),
        gridY: Number(body.gridY ?? -1),
      })
    })
  },
})
