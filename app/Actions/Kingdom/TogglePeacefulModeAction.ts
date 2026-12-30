import { Action } from '@stacksjs/actions'
import { togglePeacefulGovernorMode } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Toggle Peaceful Governor Mode',
  description: 'Opt out of or back into PvP raiding (72-hour switch cooldown)',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return togglePeacefulGovernorMode(player, Number(body.kingdomId ?? 0), Boolean(body.enabled))
    })
  },
})
