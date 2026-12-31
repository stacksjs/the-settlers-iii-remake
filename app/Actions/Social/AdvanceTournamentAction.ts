import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { advanceCommunityTournament } from '../../Social/Tournaments'

export default new Action({
  name: 'Advance Community Cup Match',
  description: 'Records a match winner in a persisted Community Cup bracket',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const code = String(request.getParam('code') ?? '')
      const body = request.all() as Record<string, unknown>
      return advanceCommunityTournament(player, code, String(body.matchId ?? ''), String(body.winner ?? ''))
    })
  },
})
