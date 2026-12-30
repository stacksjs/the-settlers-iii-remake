import { Action } from '@stacksjs/actions'
import { openSupplyCrate } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Open Supply Crate',
  description: 'Open an Imperial Supply Crate earned from Daily Trials, Campaigns, or Daily Contracts',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return openSupplyCrate(player, Number(body.kingdomId ?? 0), String(request.getParam('id') ?? ''))
    })
  },
})
