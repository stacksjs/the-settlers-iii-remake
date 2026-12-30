import { Action } from '@stacksjs/actions'
import { healWoundedUnits } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Heal Wounded Settlers',
  description: 'Recover wounded defending soldiers from the Healer Sanctuary back into active garrison',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return healWoundedUnits(player, Number(body.kingdomId ?? 0))
    })
  },
})
