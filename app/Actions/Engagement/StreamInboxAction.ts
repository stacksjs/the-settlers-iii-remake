import { Action } from '@stacksjs/actions'
import { Auth, requestToken } from '@stacksjs/auth'
import { notificationChannel } from '@stacksjs/notifications'
import { createBroadcastResponse } from '@stacksjs/realtime'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { answer, playerOf } from '../../Multiplayer/Http'
import { RoomError } from '../../Multiplayer/Room'

const MAX_STREAMS_PER_USER = 3
const activeStreams = new Map<number, number>()

function releaseStreamSlot(userId: number): void {
  const cur = activeStreams.get(userId) ?? 0
  if (cur <= 1) activeStreams.delete(userId)
  else activeStreams.set(userId, cur - 1)
}

export default new Action({
  name: 'Stream Royal Herald SSE',
  description: 'Live authenticated HTTP/SSE stream with fresh session re-validation & per-user connection cap',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      ensureEngagementBroadcastHub()
      const player = await playerOf(request)
      const currentCount = activeStreams.get(player.id) ?? 0
      if (currentCount >= MAX_STREAMS_PER_USER) {
        throw new RoomError('Too many open Herald streams for this account.', 429)
      }
      activeStreams.set(player.id, currentCount + 1)

      const rawSignal = (request as unknown as { signal?: AbortSignal, nativeRequest?: { signal?: AbortSignal } }).signal
        ?? (request as unknown as { nativeRequest?: { signal?: AbortSignal } }).nativeRequest?.signal
      const controller = new AbortController()
      let released = false
      const release = () => {
        if (released) return
        released = true
        releaseStreamSlot(player.id)
      }
      const activeSignal = rawSignal ?? controller.signal
      activeSignal.addEventListener('abort', release, { once: true })

      // Re-validate bearer/cookie token fresh on every heartbeat/broadcast so revoked sessions close immediately
      const rawReq = (request as unknown as { nativeRequest?: Request }).nativeRequest
      const token = requestToken(request) ?? (rawReq ? requestToken(rawReq as never) : null)
      const recheckAuth = async (): Promise<boolean> => {
        if (!token) {
          release()
          return false
        }
        try {
          const freshUser = await Auth.getUserFromToken(token)
          if (!freshUser || Number(freshUser.id) !== player.id) {
            release()
            return false
          }
          return true
        }
        catch {
          release()
          return false
        }
      }

      try {
        const res = await createBroadcastResponse({
          channels: [notificationChannel(player.id)],
          heartbeatMs: 4000,
          authorize: recheckAuth,
          signal: activeSignal,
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
