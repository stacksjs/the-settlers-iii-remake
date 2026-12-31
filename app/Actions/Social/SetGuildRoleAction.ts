import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { setGuildMemberRole } from '../../Social/Store'

export default new Action({
  name: 'Set Guild Member Role',
  description: 'Promote or demote a guild member between officer and member (founder only)',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      const targetUserId = Number(body.targetUserId ?? 0)
      const nextRole = body.role === 'officer' ? 'officer' : 'member'
      const data = setGuildMemberRole(player, targetUserId, nextRole)
      return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
    })
  },
})
