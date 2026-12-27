import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { getFriendsOverview } from '../../Social/Store'

export default new Action({
  name: 'Friends Overview',
  description: 'List accepted friends, pending requests, blocked players, and active room invites',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return Response.json(getFriendsOverview(player), { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
