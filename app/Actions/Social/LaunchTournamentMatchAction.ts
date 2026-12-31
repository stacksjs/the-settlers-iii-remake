import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'
import { attachRoomToTournamentMatch } from '../../Social/Tournaments'

export default new Action({
  name: 'Launch Community Cup Match Room',
  description: 'Spawn a spectatable 1v1 lobby directly from a Community Cup bracket match and link it for auto-advancement',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const actor = await playerOf(request)
      const code = String(request.getParam('code') ?? '')
      const matchId = String(request.getParam('matchId') ?? '')
      const room = rooms.create(actor, undefined, {
        isPublic: true,
        maxPlayers: 2,
        sharing: 'map',
      })
      const tournament = await attachRoomToTournamentMatch(actor, code, matchId, room.code)
      return {
        ok: true,
        roomCode: room.code,
        joinUrl: `/multiplayer?join=${encodeURIComponent(room.code)}`,
        watchUrl: `/watch?room=${encodeURIComponent(room.code)}`,
        tournament,
      }
    })
  },
})
