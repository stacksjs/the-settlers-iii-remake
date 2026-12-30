import { Action } from '@stacksjs/actions'
import { setGuildDiplomacyStance } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Manage Guild Diplomacy',
  description: 'Set alliance stance (allied, neutral, or rival) between two Guild Citadels',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return setGuildDiplomacyStance(player, {
        targetGuildTag: String(body.targetGuildTag ?? ''),
        stance: body.stance === 'allied' ? 'allied' : body.stance === 'rival' ? 'rival' : 'neutral',
      })
    })
  },
})
