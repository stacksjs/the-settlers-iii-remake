import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { unblockUserFor } from '../../Social/Store'

export default new Action({
  name: 'Unblock Player',
  description: 'Remove a commander from your block list',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      unblockUserFor(player, Number(request.get('userId')))
      return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
