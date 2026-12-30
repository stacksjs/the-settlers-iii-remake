import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { answer } from '../../Multiplayer/Http'
import { getPublicProfile } from '../../Social/Store'

export default new Action({
  name: 'Show Public Profile',
  description: 'Fetch a public commander profile, badges, stats, and Hall of Fame history',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const user = await tryAuthenticateRequest(request as never).catch(() => null)
      const handle = String(request.getParam('handle') ?? '')
      const profile = getPublicProfile(handle, user ? Number(user.id) : null)
      return { profile }
    })
  },
})
