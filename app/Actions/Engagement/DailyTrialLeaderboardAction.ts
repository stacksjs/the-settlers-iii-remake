import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { listDailyTrialLeaderboard } from '../../Engagement/Store'
import { answer } from '../../Multiplayer/Http'

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

export default new Action({
  name: 'Daily Trial Leaderboard',
  description: 'Return Global or Friends Daily Trial standings for today or any 7-day archive date',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const user = await tryAuthenticateRequest(request as never).catch(() => null)
      const viewerId = user && Number(user.id) > 0 ? Number(user.id) : null
      const rawDate = String(request.get('date') ?? '').trim()
      const dateKey = DATE_KEY_RE.test(rawDate) ? rawDate : undefined
      const scope = String(request.get('scope') ?? 'global') === 'friends' ? 'friends' : 'global'
      const limit = Number(request.get('limit') ?? 50)
      return listDailyTrialLeaderboard({ dateKey, scope, viewerId, limit })
    })
  },
})
