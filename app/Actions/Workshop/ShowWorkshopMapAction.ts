import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { answer } from '../../Multiplayer/Http'
import { getWorkshopMap } from '../../Workshop/Store'

export default new Action({
  name: 'Show Workshop Map',
  description: 'Fetch a community workshop map including its validated playable scenario JSON',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const user = await tryAuthenticateRequest(request as never).catch(() => null)
      const id = Number(request.getParam('id'))
      return getWorkshopMap(id, user ? Number(user.id) : null)
    })
  },
})
