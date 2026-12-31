import { Action } from '@stacksjs/actions'
import { applyResearchHaste } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Apply Research Haste',
  description: 'Spend earned Builder Haste minutes to accelerate the active Imperial Academy research',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return applyResearchHaste(player, Number(body.minutes ?? 15))
    })
  },
})
