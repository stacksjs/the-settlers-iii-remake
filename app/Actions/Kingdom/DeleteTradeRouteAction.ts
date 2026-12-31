import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { deleteStandingTradeRoute } from '../../Kingdom/Endgame'

export default new Action({
  name: 'Delete Standing Sea Trade Route',
  description: 'Cancels an automated Standing Sea Trade Route',
  method: 'DELETE',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const id = Number(request.getParam('id') ?? 0)
      return deleteStandingTradeRoute(player, id)
    })
  },
})
