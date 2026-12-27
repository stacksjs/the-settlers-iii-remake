import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { getUnreadSocialCounts } from '../../Social/Store'

export default new Action({
  name: 'Unread Social Counts',
  description: 'Return counts of unread friend messages, pending friend requests, and active room invites',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return Response.json(getUnreadSocialCounts(player), { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
