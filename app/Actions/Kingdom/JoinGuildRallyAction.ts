import { Action } from '@stacksjs/actions'
import { joinGuildRallyMarch } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Join Guild Rally',
  description: 'Add your legion to an active guild rally horn marching against a frontier target',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const marchId = Number(request.getParam('id') ?? 0)
      const body = request.all() as Record<string, unknown>
      return joinGuildRallyMarch(player, marchId, {
        sourceKingdomId: Number(body.sourceKingdomId ?? 0),
        units: body.units,
      })
    })
  },
})
