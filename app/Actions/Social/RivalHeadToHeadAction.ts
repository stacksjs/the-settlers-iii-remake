import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { RoomError } from '../../Multiplayer/Room'
import { getRivalHeadToHead } from '../../Social/RankedSeasons'

export default new Action({
  name: 'Rival Head-to-Head Summary',
  description: 'Return persistent cross-mode rivalry W-L record between the signed-in commander and a target commander',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const viewer = await playerOf(request)
      const targetUserId = Number(request.getParam('userId') ?? 0)
      if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
        throw new RoomError('Invalid target commander ID.', 422)
      }
      return getRivalHeadToHead(viewer.id, targetUserId)
    })
  },
})
