import { Action } from '@stacksjs/actions'
import { dispatchWorldMarch } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Dispatch World March',
  description: 'Dispatch a Scout, PvP Raid, Revenge Raid, Ally Reinforcement, Caravan, Landmark Assault, or Naval Voyage',
  method: 'POST',
  async handle(request) {
    return answer(async () => dispatchWorldMarch(await playerOf(request), request.all() as Record<string, unknown>))
  },
})
