import { Action } from '@stacksjs/actions'
import type { JoinOptions } from '../../Multiplayer/Room'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Join Match',
  description: 'Take the free seat in a match by its code',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const options: JoinOptions = {}
      const civ = request.get('civilization')
      if (civ === 'roman' || civ === 'egyptian' || civ === 'asian' || civ === 'amazon') options.civilization = civ
      const team = request.get('team')
      if (typeof team === 'number' && Number.isInteger(team)) options.team = team
      const rulesDigest = request.get('rulesDigest')
      if (typeof rulesDigest === 'string' && rulesDigest) options.rulesDigest = rulesDigest
      const room = rooms.join(String(request.getParam('code') ?? ''), player, options)
      return { ...room.describe(), you: room.seatOf(player.id)!.player }
    })
  },
})
