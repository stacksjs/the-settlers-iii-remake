import { Action } from '@stacksjs/actions'
import { launchPeacefulPvESiege } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Launch Peaceful PvE Siege',
  description: 'Launch an opt-in daily Ashen Corsair PvE Siege test against your own Capital walls with zero plunder risk',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return launchPeacefulPvESiege(player, Number(body.kingdomId ?? 0))
    })
  },
})
