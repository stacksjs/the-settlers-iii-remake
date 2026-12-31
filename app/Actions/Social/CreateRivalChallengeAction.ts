import { Action } from '@stacksjs/actions'
import { dispatchUserPush } from '../../Engagement/PushDispatcher'
import { answer, playerOf } from '../../Multiplayer/Http'
import { RoomError } from '../../Multiplayer/Room'
import { rooms } from '../../Multiplayer/Rooms'
import { createRoomInviteFor } from '../../Social/Store'

export default new Action({
  name: 'Create Rival Rematch Challenge',
  description: 'Spawn a private 1v1 rematch lobby and send a direct Royal Herald invite to a rival commander',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      const targetUserId = Number(body.targetUserId ?? 0)
      if (!Number.isInteger(targetUserId) || targetUserId <= 0 || targetUserId === player.id) {
        throw new RoomError('Choose a valid rival commander to challenge.', 422)
      }
      const note = String(body.note ?? `${player.name} challenged you to a 1v1 Ranked Rematch!`).trim().slice(0, 140)
      const room = rooms.create(player, undefined, {
        isPublic: false,
        maxPlayers: 2,
        sharing: 'map',
      })
      try {
        await createRoomInviteFor(player, targetUserId, room.code, note)
      }
      catch { /* non-friends may still receive a Royal Herald duel notice */ }
      void dispatchUserPush(targetUserId, 'rival_overtake', {
        title: `⚔️ 1v1 Rematch Challenge from ${player.name}`,
        body: `${note} Room code: ${room.code}`,
        url: `/multiplayer?join=${encodeURIComponent(room.code)}`,
        tag: `rematch-${room.code}`,
      }).catch(() => {})
      return {
        ok: true,
        code: room.code,
        joinUrl: `/multiplayer?join=${encodeURIComponent(room.code)}`,
        watchUrl: `/watch?room=${encodeURIComponent(room.code)}`,
      }
    })
  },
})
