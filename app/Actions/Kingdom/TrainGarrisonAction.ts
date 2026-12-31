import { Action } from '@stacksjs/actions'
import type { GarrisonComposition } from '@stacksjs/ts-game-engine/kingdom/kingdom-sim'
import { trainGarrisonUnits } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Train Garrison Units',
  description: 'Train swordsmen, archers, spearmen, priests, siege engines, donkeys, or ships',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      const units = (body.units && typeof body.units === 'object' ? body.units : body) as Partial<GarrisonComposition>
      return trainGarrisonUnits(player, Number(body.kingdomId ?? 0), units)
    })
  },
})
