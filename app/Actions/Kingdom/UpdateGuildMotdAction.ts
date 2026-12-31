import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { updateGuildCitadelSettings } from '../../Kingdom/Store'

export default new Action({
  name: 'Update Guild Citadel MOTD & Webhook',
  description: 'Allows Guild Founders and Officers to update the Guild MOTD banner (and Founders to configure a Discord/Slack Rally Horn webhook)',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return updateGuildCitadelSettings(player, {
        motd: body.motd !== undefined ? String(body.motd) : undefined,
        webhookUrl: body.webhookUrl !== undefined ? String(body.webhookUrl) : undefined,
      })
    })
  },
})
