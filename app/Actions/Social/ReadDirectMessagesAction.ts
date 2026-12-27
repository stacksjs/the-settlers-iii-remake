import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { readDirectMessagesFor } from '../../Social/Store'

export default new Action({
  name: 'Read Direct Messages',
  description: 'Read direct chat history with an accepted friend and mark incoming messages read',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const friendId = Number(request.getParam('userId'))
      const data = readDirectMessagesFor(player, friendId)
      return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
