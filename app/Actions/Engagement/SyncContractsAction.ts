import { Action } from '@stacksjs/actions'
import type { ContractTelemetryInput } from '../../../resources/game/daily-contracts'
import { syncContractProgress } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Sync Daily Contracts',
  description: 'Persist monotonic progress across today\'s 3 Daily Contracts from match or kingdom telemetry',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      const telemetry = (body.telemetry && typeof body.telemetry === 'object' ? body.telemetry : body) as ContractTelemetryInput
      return syncContractProgress(player, telemetry)
    })
  },
})
