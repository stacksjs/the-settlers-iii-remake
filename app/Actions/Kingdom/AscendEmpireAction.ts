import { Action } from '@stacksjs/actions'
import { ascendEmpireFor } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Pantheon Ascension',
  description: 'Enact non-destructive Pantheon Ascension from the Homeland Capital for a permanent Pantheon Star',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return ascendEmpireFor(player, Number(body.kingdomId ?? 0))
    })
  },
})
