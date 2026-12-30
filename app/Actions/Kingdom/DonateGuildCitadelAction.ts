import { Action } from '@stacksjs/actions'
import { donateToGuildCitadel } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Donate To Guild Citadel',
  description: 'Contribute planks, stone, or gold to your [TAG] Guild Wonder and activate Harvest Festivals',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return donateToGuildCitadel(
        player,
        Number(body.kingdomId ?? 0),
        String(body.good ?? 'planks') as 'planks' | 'stone' | 'gold',
        Number(body.amount ?? 50),
      )
    })
  },
})
