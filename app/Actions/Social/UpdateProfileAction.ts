import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { updatePlayerProfile } from '../../Social/Store'

export default new Action({
  name: 'Update Profile',
  description: 'Update the signed-in commander handle, motto, bio, banner, favorite civilization, or privacy settings',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const profile = updatePlayerProfile(player, request.all())
      return Response.json({ profile }, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
