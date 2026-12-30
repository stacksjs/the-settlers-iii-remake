import { Action } from '@stacksjs/actions'
import { constructBuilding } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Construct Kingdom Building',
  description: 'Place and start construction on a Settlers III building inside your Eternal Capital grid',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return constructBuilding(player, Number(body.kingdomId ?? 0), body)
    })
  },
})
