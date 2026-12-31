import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { applyCapitalBlueprint } from '../../Kingdom/Endgame'

export default new Action({
  name: 'Apply Eternal Empire City Blueprint',
  description: 'Atomically rearranges active Capital buildings to match an adjacency-optimized City Blueprint',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return applyCapitalBlueprint(
        player,
        Number(body.kingdomId ?? 0),
        Array.isArray(body.placements) ? (body.placements as Array<{ buildingId: number, gridX: number, gridY: number }>) : [],
      )
    })
  },
})
