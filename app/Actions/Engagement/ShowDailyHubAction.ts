import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { utcDateKey } from '../../../resources/game/daily-challenge'
import { getDailyHubFor } from '../../Engagement/Store'
import { answer } from '../../Multiplayer/Http'

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

function clampArchiveDateKey(raw: string): string | undefined {
  if (!DATE_KEY_RE.test(raw)) return undefined
  const parsed = Date.parse(`${raw}T00:00:00Z`)
  if (!Number.isFinite(parsed)) return undefined
  const roundTrip = new Date(parsed).toISOString().slice(0, 10)
  if (roundTrip !== raw) return undefined
  const todayKey = utcDateKey()
  const todayMs = Date.parse(`${todayKey}T00:00:00Z`)
  if (parsed > todayMs || parsed < todayMs - 30 * 86_400_000) return todayKey
  return raw
}

export default new Action({
  name: 'Show Daily Hub',
  description: 'Return today\'s Daily Trial, Herald Dispatch, Contracts, Weekly Decree, Spotlight, Community Goal, and Season state',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const user = await tryAuthenticateRequest(request as never).catch(() => null)
      const viewer = user && Number(user.id) > 0
        ? { id: Number(user.id), name: String((user as { name?: unknown }).name || 'Commander') }
        : null
      const rawDate = String(request.get('date') ?? '').trim()
      const dateKey = clampArchiveDateKey(rawDate)
      return getDailyHubFor(viewer, dateKey)
    })
  },
})
