import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { recordHighscore } from '../../Highscores/Store'

export default new Action({
  name: 'Submit Highscore',
  description: 'Record a verified settlement victory or milestone score to the Hall of Fame',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const fields = request.all()
      return recordHighscore(player, fields)
    })
  },
})
