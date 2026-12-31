import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { sendGuildChatMessage } from '../../Social/Store'

export default new Action({
  name: 'Send Guild Chat Message',
  description: 'Post a message to the player guild live chat channel',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const data = await sendGuildChatMessage(player, request.get('body'))
      return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
