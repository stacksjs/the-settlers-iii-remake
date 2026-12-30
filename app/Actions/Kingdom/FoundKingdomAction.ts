import { Action } from '@stacksjs/actions'
import { foundKingdomFor } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Found Kingdom',
  description: 'Found a new Homeland Capital or Ascended Overseas Colony on the infinite spiral World Map',
  method: 'POST',
  async handle(request) {
    return answer(async () => foundKingdomFor(await playerOf(request), request.all() as Record<string, unknown>))
  },
})
