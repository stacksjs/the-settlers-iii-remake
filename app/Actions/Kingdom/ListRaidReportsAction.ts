import { Action } from '@stacksjs/actions'
import { listRaidReportsFor } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'List Raid Battle Chronicles',
  description: 'List Scout Reports and round-by-round Battle Chronicles with Revenge Raid eligibility',
  method: 'GET',
  async handle(request) {
    return answer(async () => listRaidReportsFor(await playerOf(request)))
  },
})
