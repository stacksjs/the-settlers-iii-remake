import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { sendDirectMessageFor } from '../../Social/Store'

export default new Action({
  name: 'Send Direct Message',
  description: 'Send a direct whisper or match code message to an accepted friend',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const friendId = Number(request.getParam('userId'))
      const data = await sendDirectMessageFor(player, friendId, request.get('body'), request.get('roomCode'))
      return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
