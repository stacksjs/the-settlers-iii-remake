import { Action } from '@stacksjs/actions'
import { listEmpireLeaderboard } from '../../Kingdom/Store'
import { answer } from '../../Multiplayer/Http'

export default new Action({
  name: 'Empire Leaderboard',
  description: 'Public leaderboard of the strongest Eternal Empires by Empire Power and Imperial Honor',
  method: 'GET',
  async handle(request) {
    return answer(() => listEmpireLeaderboard(Number(request.get('limit') ?? 30)))
  },
})
