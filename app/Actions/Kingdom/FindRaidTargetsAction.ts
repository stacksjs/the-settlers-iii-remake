import { Action } from '@stacksjs/actions'
import { findRaidTargets } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Find Raid Targets',
  description: 'Discover fair-bracket raidable rival empires and nearby Ashen Camps / Oases',
  method: 'GET',
  async handle(request) {
    return answer(async () => findRaidTargets(await playerOf(request)))
  },
})
