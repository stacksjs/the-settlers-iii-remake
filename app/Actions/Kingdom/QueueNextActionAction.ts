import { Action } from '@stacksjs/actions'
import { queueNextEmpireAction } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Queue Next Empire Action',
  description: 'Queue one next building upgrade or Imperial Academy research to auto-start overnight',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      const kind = body.kind === 'upgrade' ? 'upgrade' : body.kind === 'research' ? 'research' : 'clear'
      return queueNextEmpireAction(player, Number(body.kingdomId ?? 0), {
        kind,
        buildingId: body.buildingId !== undefined ? Number(body.buildingId) : undefined,
        techId: body.techId !== undefined ? String(body.techId) : undefined,
      })
    })
  },
})
