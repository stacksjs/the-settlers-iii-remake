import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { acceptFriendRequestFor } from '../../Social/Store'

export default new Action({
  name: 'Accept Friend Request',
  description: 'Accept an incoming friend request',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      acceptFriendRequestFor(player, Number(request.getParam('id')))
      return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
