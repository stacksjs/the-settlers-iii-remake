import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Send Lobby Chat',
  description: 'Send a pre-match chat message in a multiplayer lobby',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const code = String(request.getParam('code') ?? '')
      const messages = rooms.postLobbyChat(code, player.id, request.get('text'))
      return Response.json({ messages }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
