import { Action } from '@stacksjs/actions'
import { answer } from '../../Multiplayer/Http'
import { getHighscoreReplay } from '../../Highscores/Store'

export default new Action({
  name: 'Show Highscore Replay',
  description: 'Fetch the deterministic replay JSON attached to a Hall of Fame or speedrun entry',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const id = Number(request.getParam('id'))
      return getHighscoreReplay(id)
    })
  },
})
