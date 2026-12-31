import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { upsertCloudSaveSlot } from '../../Saves/Store'

export default new Action({
  name: 'Save Cloud Settlement Slot',
  description: 'Upsert one of the signed-in commander\'s 8 cross-device cloud settlement save slots',
  method: 'PUT',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const slot = Number(request.getParam('slot') ?? request.get('slot'))
      const saved = await upsertCloudSaveSlot(player.id, {
        slot,
        label: typeof request.get('label') === 'string' ? String(request.get('label')) : undefined,
        mapName: typeof request.get('mapName') === 'string' ? String(request.get('mapName')) : undefined,
        civilization: typeof request.get('civilization') === 'string' ? String(request.get('civilization')) : undefined,
        tick: Number(request.get('tick') ?? 0),
        payload: String(request.get('payload') ?? ''),
      })
      return { saved }
    })
  },
})
