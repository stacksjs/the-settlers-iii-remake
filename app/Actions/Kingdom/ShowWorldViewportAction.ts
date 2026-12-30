import { Action } from '@stacksjs/actions'
import { getWorldViewport } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Show World Viewport',
  description: 'Load a region of the shared infinite spiral World Atlas with neighbor empires, landmarks, and marches',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const rawRx = request.get('rx')
      const rawRy = request.get('ry')
      const rx = rawRx !== undefined && rawRx !== '' ? Number(rawRx) : undefined
      const ry = rawRy !== undefined && rawRy !== '' ? Number(rawRy) : undefined
      return getWorldViewport(player, rx, ry)
    })
  },
})
