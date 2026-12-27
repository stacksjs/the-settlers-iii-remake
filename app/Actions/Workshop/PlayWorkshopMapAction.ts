import { Action } from '@stacksjs/actions'
import { answer } from '../../Multiplayer/Http'
import { recordWorkshopPlay } from '../../Workshop/Store'

export default new Action({
  name: 'Play Workshop Map',
  description: 'Record a launch play count when a commander starts a community workshop map',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const id = Number(request.getParam('id'))
      return recordWorkshopPlay(id)
    })
  },
})
