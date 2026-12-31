import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { upvoteWorkshopMap } from '../../Workshop/Store'

export default new Action({
  name: 'Upvote Workshop Map',
  description: 'Toggle an upvote on a community workshop map for the signed-in commander',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const id = Number(request.getParam('id'))
      return await upvoteWorkshopMap(id, player.id)
    })
  },
})
