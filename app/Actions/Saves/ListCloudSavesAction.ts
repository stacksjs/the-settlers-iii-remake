import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { getCloudSaveSlot, listCloudSaves } from '../../Saves/Store'

export default new Action({
  name: 'List Cloud Save Slots',
  description: 'List the signed-in commander\'s 8 cloud-synced settlement save slots or fetch one slot payload',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const slotParam = request.get('slot')
      if (slotParam !== undefined && slotParam !== null && slotParam !== '') {
        const record = getCloudSaveSlot(player.id, Number(slotParam))
        return { slot: record }
      }
      return { slots: listCloudSaves(player.id) }
    })
  },
})
