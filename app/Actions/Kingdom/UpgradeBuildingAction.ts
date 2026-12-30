import { Action } from '@stacksjs/actions'
import { upgradeBuilding } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Upgrade Kingdom Building',
  description: 'Start upgrading an active building in your Eternal Capital',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return upgradeBuilding(player, Number(body.kingdomId ?? 0), Number(request.getParam('id')))
    })
  },
})
