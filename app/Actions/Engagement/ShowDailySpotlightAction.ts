import { Action } from '@stacksjs/actions'
import { getDailySpotlight } from '../../Engagement/Store'
import { answer } from '../../Multiplayer/Http'

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

export default new Action({
  name: 'Show Daily Workshop Spotlight',
  description: 'Return today\'s featured Community Workshop map',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const rawDate = String(request.get('date') ?? '').trim()
      const dateKey = DATE_KEY_RE.test(rawDate) ? rawDate : undefined
      return { spotlight: getDailySpotlight(dateKey) }
    })
  },
})
