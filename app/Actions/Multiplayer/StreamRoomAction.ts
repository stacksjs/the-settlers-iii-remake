import { Action } from '@stacksjs/actions'
import { createBroadcastResponse } from '@stacksjs/realtime'
import { answer, playerOf } from '../../Multiplayer/Http'
import { RoomError } from '../../Multiplayer/Room'
import { ensureRoomBroadcasts, roomChannel, rooms } from '../../Multiplayer/Rooms'

const MAX_ROOM_STREAMS_PER_USER = 4
const activeRoomStreams = new Map<number, number>()

function releaseRoomStream(userId: number): void {
  const cur = activeRoomStreams.get(userId) ?? 0
  if (cur <= 1) activeRoomStreams.delete(userId)
  else activeRoomStreams.set(userId, cur - 1)
}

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
      const curStreams = activeRoomStreams.get(player.id) ?? 0
      if (curStreams >= MAX_ROOM_STREAMS_PER_USER) {
        throw new RoomError('Too many open match streams for this account.', 429)
      }
      activeRoomStreams.set(player.id, curStreams + 1)
      let released = false
      const release = () => {
        if (released) return
        released = true
        releaseRoomStream(player.id)
      }
      request.signal?.addEventListener('abort', release, { once: true })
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
      try {
        const res = await createBroadcastResponse({
          channels,
          heartbeatMs: 4000,
          reauthorizeIntervalMs: 0,
          authorize: () => {
            try {
              const ok = rooms.get(code) === room && room.seatOf(player.id) === seat
              if (!ok) release()
              return ok
            }
            catch {
              release()
              return false
            }
          },
          signal: request.signal,
          onClose: release,
        })
        if (res.status !== 200) release()
        return res
      }
      catch (err) {
        release()
        throw err
      }
    })
  },
})
