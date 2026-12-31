import { Action } from '@stacksjs/actions'
import { listDailyPuzzleLeaderboard } from '../../Engagement/Puzzles'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Show Daily Tactical Puzzle',
  description: 'Return today\'s 5-minute tactical puzzle specification and speed leaderboard',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const viewer = await playerOf(request).catch(() => null)
      const dateKey = String(request.getParam('date') ?? '').trim() || undefined
      const limit = Number(request.getParam('limit') ?? 20)
      return listDailyPuzzleLeaderboard({
        dateKey,
        viewerId: viewer?.id ?? null,
        limit: Number.isFinite(limit) ? limit : 20,
      })
    })
  },
})
