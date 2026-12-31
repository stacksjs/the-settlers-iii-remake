import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { addWorkshopComment } from '../../Workshop/Store'

export default new Action({
  name: 'Create Workshop Comment',
  description: 'Post a comment or strategy note on a community workshop map',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const id = Number(request.getParam('id'))
      const body = request.all() as Record<string, unknown>
      const comment = await addWorkshopComment(id, player, typeof body.body === 'string' ? body.body : '')
      return { comment }
    })
  },
})
