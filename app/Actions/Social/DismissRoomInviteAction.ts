import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { dismissRoomInviteFor } from '../../Social/Store'

export default new Action({
  name: 'Dismiss Room Invite',
  description: 'Dismiss a multiplayer room invite',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      dismissRoomInviteFor(player, Number(request.getParam('id')))
      return Response.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
