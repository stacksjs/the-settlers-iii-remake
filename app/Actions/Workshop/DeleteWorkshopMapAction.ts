import { Action } from '@stacksjs/actions'
import { Gate } from '@stacksjs/auth'
import { answer, playerOf } from '../../Multiplayer/Http'
import { deleteWorkshopMap } from '../../Workshop/Store'

export default new Action({
  name: 'Delete Workshop Map',
  description: 'Allow the map author or a verified moderator to remove a Workshop map',
  method: 'DELETE',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const user = await request.user()
      const isMod = Boolean(await Gate.allows('access-admin', user as never))
      const id = Number(request.getParam('id') ?? 0)
      return deleteWorkshopMap(id, player.id, isMod)
    })
  },
})
