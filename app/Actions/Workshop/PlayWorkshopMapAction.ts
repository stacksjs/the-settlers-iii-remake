import { Action } from '@stacksjs/actions'
import { recordSpotlightPlay } from '../../Engagement/Store'
import { answer } from '../../Multiplayer/Http'
import { recordWorkshopPlay } from '../../Workshop/Store'

export default new Action({
  name: 'Play Workshop Map',
  description: 'Record a launch play count when a commander starts a community workshop map',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const id = Number(request.getParam('id'))
      const result = await recordWorkshopPlay(id)
      try {
        recordSpotlightPlay(id)
      }
      catch {}
      return result
    })
  },
})
