import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { createRoomInviteFor } from '../../Social/Store'

export default new Action({
  name: 'Create Room Invite',
  description: 'Invite an accepted friend directly into an active multiplayer room',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const invite = await createRoomInviteFor(player, Number(request.get('recipientId')), request.get('roomCode'), request.get('note'))
      return Response.json({ invite }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
