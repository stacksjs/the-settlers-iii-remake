import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { getWorldBossState } from '../../Kingdom/Endgame'

export default new Action({
  name: 'Show Weekend World Boss State',
  description: 'Returns the active Ashen Armada Dreadnought World Boss HP, damage leaderboards, and commander contributions',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return getWorldBossState(player.id)
    })
  },
})
