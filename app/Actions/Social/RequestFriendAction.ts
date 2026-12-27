import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { sendFriendRequestFor } from '../../Social/Store'

export default new Action({
  name: 'Send Friend Request',
  description: 'Send a friend request by handle or user id (auto-accepts mutual requests)',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const result = sendFriendRequestFor(player, { userId: request.get('userId'), handle: request.get('handle') })
      return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
