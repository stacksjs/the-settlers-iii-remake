import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { blockUserFor } from '../../Social/Store'

export default new Action({
  name: 'Block Player',
  description: 'Block a commander from friend requests, invites, and direct chat',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      blockUserFor(player, Number(request.get('userId')))
      return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
