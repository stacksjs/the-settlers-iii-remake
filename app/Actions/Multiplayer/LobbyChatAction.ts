import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Read Lobby Chat',
  description: 'Read pre-match lobby chat messages for your room',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const code = String(request.getParam('code') ?? '')
      const messages = rooms.readLobbyChat(code, player.id)
      return Response.json({ messages }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
