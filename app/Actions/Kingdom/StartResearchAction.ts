import { Action } from '@stacksjs/actions'
import { startAcademyResearch } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Start Academy Research',
  description: 'Begin researching a permanent technology in the Imperial Academy',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return startAcademyResearch(player, Number(body.kingdomId ?? 0), String(body.techId ?? ''))
    })
  },
})
