import { Action } from '@stacksjs/actions'
import { claimContractReward } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Claim Contract Reward',
  description: 'Idempotently claim Season Renown and Empire Haste from a completed Daily Contract or Weekly Decree',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      const slotKey = String(body.slotKey ?? '').trim()
      const periodKey = typeof body.periodKey === 'string' ? body.periodKey.trim() : undefined
      return claimContractReward(player, slotKey, periodKey)
    })
  },
})
