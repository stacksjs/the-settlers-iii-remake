import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { saveCampaignProgress } from '../../Campaigns/Store'

export default new Action({
  name: 'Save Campaign Progress',
  description: 'Merge and persist the signed-in commander\'s campaign progress to the cloud',
  method: 'PUT',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return await saveCampaignProgress(player.id, request.all())
    })
  },
})
