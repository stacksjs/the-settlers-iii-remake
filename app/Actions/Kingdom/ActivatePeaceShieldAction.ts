import { Action } from '@stacksjs/actions'
import { activateMannaPeaceShield } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Activate Peace Shield',
  description: 'Spend Divine Manna to raise a 12-hour Peace Shield dome over your Capital',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return activateMannaPeaceShield(player, Number(body.kingdomId ?? 0))
    })
  },
})
