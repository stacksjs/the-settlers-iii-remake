import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { getCampaignProgress } from '../../Campaigns/Store'

export default new Action({
  name: 'Show Campaign Progress',
  description: 'Fetch the signed-in commander\'s cloud-synced campaign completion ledger',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return getCampaignProgress(player.id)
    })
  },
})
