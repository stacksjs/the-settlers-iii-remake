import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { kickGuildMember } from '../../Social/Store'

export default new Action({
  name: 'Kick Guild Member',
  description: 'Allow a Guild Founder or Officer to remove a member from the guild',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const actor = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      const targetUserId = Number(body.targetUserId ?? 0)
      return kickGuildMember(actor, targetUserId)
    })
  },
})
