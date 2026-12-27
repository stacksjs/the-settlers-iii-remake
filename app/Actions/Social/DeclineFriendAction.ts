import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { declineOrRemoveFriendship } from '../../Social/Store'

export default new Action({
  name: 'Decline or Remove Friendship',
  description: 'Decline a pending request, cancel an outgoing request, or unfriend a commander',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      declineOrRemoveFriendship(player, Number(request.getParam('id')))
      return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
