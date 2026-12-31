import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { createStandingTradeRoute } from '../../Kingdom/Endgame'

export default new Action({
  name: 'Create Standing Sea Trade Route',
  description: 'Creates an automated recurring Harbor sea trade lane with reserve protection',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return createStandingTradeRoute(player, {
        sourceKingdomId: Number(body.sourceKingdomId ?? 0),
        targetKingdomId: Number(body.targetKingdomId ?? 0),
        good: String(body.good ?? ''),
        amount: body.amount !== undefined ? Number(body.amount) : undefined,
        minReserve: body.minReserve !== undefined ? Number(body.minReserve) : undefined,
        intervalMinutes: body.intervalMinutes !== undefined ? Number(body.intervalMinutes) : undefined,
      })
    })
  },
})
