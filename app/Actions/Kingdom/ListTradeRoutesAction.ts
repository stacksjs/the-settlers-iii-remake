import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { listStandingTradeRoutes } from '../../Kingdom/Endgame'

export default new Action({
  name: 'List Standing Sea Trade Routes',
  description: 'Lists recurring inter-colony and allied Standing Sea Trade Routes for the signed-in commander',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return { routes: await listStandingTradeRoutes(player.id) }
    })
  },
})
