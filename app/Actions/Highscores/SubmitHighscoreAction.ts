import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { recordHighscore } from '../../Highscores/Store'
import { onClassicHighscoreRecorded } from '../../Engagement/Store'

export default new Action({
  name: 'Submit Highscore',
  description: 'Record a verified settlement victory or milestone score to the Hall of Fame',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const fields = request.all()
      const result = await recordHighscore(player, fields)
      if (!result.duplicate) {
        onClassicHighscoreRecorded(player, {
          id: result.entry.id,
          mode: result.entry.mode,
          mapName: result.entry.mapName,
          outcome: result.entry.outcome,
          score: result.entry.score,
          durationSeconds: result.entry.durationSeconds,
          campaignSlot: result.entry.campaignSlot,
        })
      }
      return result
    })
  },
})
