import { Action } from '@stacksjs/actions'
import { activateTempleBlessing } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Activate Temple Blessing',
  description: 'Invoke a Divine Temple Blessing using Manna for capital defense or raid strength',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return activateTempleBlessing(player, Number(body.kingdomId ?? 0), String(body.blessingId ?? ''))
    })
  },
})
