import { Action } from '@stacksjs/actions'
import { getKingdomStateFor } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Show Kingdom State',
  description: 'Return the signed-in commander\'s Eternal Empire colonies, buildings, rates, marches, research, and Guild Citadel',
  method: 'GET',
  async handle(request) {
    return answer(async () => getKingdomStateFor(await playerOf(request)))
  },
})
