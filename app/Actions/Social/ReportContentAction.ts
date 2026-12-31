import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { createModerationReport } from '../../Security/Moderation'

export default new Action({
  name: 'Report User or Content',
  description: 'Submit a community safety / moderation report for a player, chat message, guild, or Workshop item',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return createModerationReport(player, request.all() as Record<string, unknown>)
    })
  },
})
