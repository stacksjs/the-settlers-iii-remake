import { Action } from '@stacksjs/actions'
import { completeLiveSiegeBattle } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Complete Live Siege',
  description: 'Write back the verified outcome of a live Settlers III siege battle into Eternal Empire (loot, capture, report & Peace Shield)',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return completeLiveSiegeBattle(player, {
        sessionToken: typeof body.sessionToken === 'string' ? body.sessionToken : undefined,
        kingdomId: Number(body.kingdomId ?? 0),
        targetType: body.targetType === 'landmark' ? 'landmark' : 'kingdom',
        targetId: Number(body.targetId ?? 0),
        outcome: body.outcome === 'won' ? 'won' : 'lost',
        durationSeconds: Number(body.durationSeconds ?? 0),
        score: Number(body.score ?? 0),
        checksum: String(body.checksum ?? ''),
      })
    })
  },
})
