import { Action } from '@stacksjs/actions'
import { buildLiveSiegeForTarget } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Start Live Settlers Siege',
  description: 'Generate a deterministic Settlers III SkirmishConfig to play a live Siege battle in /play',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return await buildLiveSiegeForTarget(player, Number(body.targetKingdomId ?? 0), Number(body.targetLandmarkId ?? 0))
    })
  },
})
