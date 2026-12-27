import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { getMyProfile } from '../../Social/Store'

export default new Action({
  name: 'My Profile',
  description: 'Read the signed-in commander profile',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return Response.json({ profile: getMyProfile(player) }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
