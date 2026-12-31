import { Action } from '@stacksjs/actions'
import { Gate } from '@stacksjs/auth'
import { answer, playerOf } from '../../Multiplayer/Http'
import { deleteWorkshopComment } from '../../Workshop/Store'

export default new Action({
  name: 'Delete Workshop Comment',
  description: 'Allow the comment author or a verified moderator to delete a Workshop comment',
  method: 'DELETE',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const user = await request.user()
      const isMod = Boolean(await Gate.allows('access-admin', user as never))
      const id = Number(request.getParam('id') ?? 0)
      return deleteWorkshopComment(id, player.id, isMod)
    })
  },
})
