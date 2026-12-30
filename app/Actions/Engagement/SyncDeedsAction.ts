import { Action } from '@stacksjs/actions'
import { syncPlayerDeeds } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Sync Royal Deeds',
  description: 'Losslessly merge local device Royal Deeds into cloud storage',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      const unlocked = (body.unlocked && typeof body.unlocked === 'object' ? body.unlocked : {}) as Record<string, string>
      const sourceMode = typeof body.sourceMode === 'string' ? body.sourceMode : 'skirmish'
      return syncPlayerDeeds(player, unlocked, sourceMode)
    })
  },
})
