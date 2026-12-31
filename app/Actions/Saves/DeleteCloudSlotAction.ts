import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { deleteCloudSaveSlot } from '../../Saves/Store'

export default new Action({
  name: 'Delete Cloud Settlement Slot',
  description: 'Delete one of the signed-in commander\'s 8 cross-device cloud settlement save slots',
  method: 'DELETE',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const slot = Number(request.getParam('slot') ?? request.get('slot'))
      const deleted = await deleteCloudSaveSlot(player.id, slot)
      return { deleted, slot }
    })
  },
})
