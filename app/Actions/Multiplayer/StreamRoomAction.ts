import { Action } from '@stacksjs/actions'
import { createBroadcastResponse } from '@stacksjs/realtime'
import { answer, playerOf } from '../../Multiplayer/Http'
import { RoomError } from '../../Multiplayer/Room'
import { ensureRoomBroadcasts, roomChannel, rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Match Stream',
  description: 'The match as a live stream of turns, over Stacks realtime',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const room = rooms.get(String(request.getParam('code') ?? ''))
      const seat = room.seatOf(player.id)
      if (!seat) throw new RoomError('You are not in this match.', 403)
      ensureRoomBroadcasts()
      const code = room.code
      const channels = [roomChannel(code)]
      // Team membership is fixed once play begins. A lobby stream must never
      // follow an old team when its player changes seats.
      if (room.status !== 'lobby') {
        channels.push(roomChannel(code, undefined, seat.player))
        if (room.chat !== 'off') channels.push(roomChannel(code, seat.team ?? seat.player))
      }
      // Send a heartbeat before the server's ten-second idle timeout, even in
      // quiet lobbies and paused games. Recheck membership on every event.
      return createBroadcastResponse({
        channels,
        heartbeatMs: 4000,
        reauthorizeIntervalMs: 0,
        authorize: () => { try { return rooms.get(code) === room && room.seatOf(player.id) === seat } catch { return false } },
        signal: request.signal,
      })
    })
  },
})
