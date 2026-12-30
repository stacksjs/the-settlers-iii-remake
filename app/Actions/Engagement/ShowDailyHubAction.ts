import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { getDailyHubFor } from '../../Engagement/Store'
import { answer } from '../../Multiplayer/Http'

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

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
      const dateKey = DATE_KEY_RE.test(rawDate) ? rawDate : undefined
      return getDailyHubFor(viewer, dateKey)
    })
  },
})
