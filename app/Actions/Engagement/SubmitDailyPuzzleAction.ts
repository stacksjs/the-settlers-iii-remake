import { Action } from '@stacksjs/actions'
import { submitDailyPuzzleRun } from '../../Engagement/Puzzles'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Submit Daily Tactical Puzzle Run',
  description: 'Record a completed Daily 5-Minute Tactical Puzzle run and claim daily Renown & Haste rewards',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return submitDailyPuzzleRun(player, request.all() as Record<string, unknown>)
    })
  },
})
