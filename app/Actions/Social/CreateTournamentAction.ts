import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { createCommunityTournament } from '../../Social/Tournaments'

export default new Action({
  name: 'Create Community Cup Tournament',
  description: 'Creates a persisted 4- or 8-player Community Cup bracket',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return createCommunityTournament(player, { name: body.name, entrants: body.entrants })
    })
  },
})
