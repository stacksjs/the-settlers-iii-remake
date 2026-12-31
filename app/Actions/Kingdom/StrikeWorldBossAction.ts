import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { strikeWorldBoss } from '../../Kingdom/Endgame'

export default new Action({
  name: 'Strike Weekend World Boss',
  description: 'Launches a garrison sortie against the active Ashen Armada Dreadnought World Boss',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return strikeWorldBoss(player, Number(body.kingdomId ?? 0), (body.units ?? {}) as Record<string, number>)
    })
  },
})
