import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { utcDateKey } from '../../../resources/game/daily-challenge'
import { listDailyTrialLeaderboard } from '../../Engagement/Store'
import { answer } from '../../Multiplayer/Http'

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

function clampArchiveDateKey(raw: string): string | undefined {
  if (!DATE_KEY_RE.test(raw)) return undefined
  const parsed = Date.parse(`${raw}T00:00:00Z`)
  if (!Number.isFinite(parsed)) return undefined
  if (new Date(parsed).toISOString().slice(0, 10) !== raw) return undefined
  const todayKey = utcDateKey()
  const todayMs = Date.parse(`${todayKey}T00:00:00Z`)
  if (parsed > todayMs || parsed < todayMs - 30 * 86_400_000) return todayKey
  return raw
}

export default new Action({
  name: 'Daily Trial Leaderboard',
  description: 'Return Global or Friends Daily Trial standings for today or any 7-day archive date',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const user = await tryAuthenticateRequest(request as never).catch(() => null)
      const viewerId = user && Number(user.id) > 0 ? Number(user.id) : null
      const rawDate = String(request.get('date') ?? '').trim()
      const dateKey = clampArchiveDateKey(rawDate)
      const scope = String(request.get('scope') ?? 'global') === 'friends' ? 'friends' : 'global'
      const limit = Number(request.get('limit') ?? 50)
      return listDailyTrialLeaderboard({ dateKey, scope, viewerId, limit })
    })
  },
})
