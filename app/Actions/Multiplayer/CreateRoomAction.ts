import { Action } from '@stacksjs/actions'
import type { RoomOptions } from '../../Multiplayer/Room'
import { answer, playerOf } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Create Match',
  description: 'Host an online match and take the first seat',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const seed = typeof request.get('seed') === 'number' ? Number(request.get('seed')) : undefined
      const options: RoomOptions = {}
      const maxPlayers = request.get('maxPlayers')
      if (maxPlayers === 2 || maxPlayers === 3 || maxPlayers === 4) options.maxPlayers = maxPlayers
      const template = request.get('template')
      if (template === 'continent' || template === 'archipelago' || template === 'riverlands' || template === 'highlands') options.template = template
      const size = request.get('size')
      if (size === 'small' || size === 'medium' || size === 'large') options.size = size
      const resources = request.get('resources')
      if (resources === 'low' || resources === 'medium' || resources === 'high') options.resources = resources
      const victory = request.get('victory')
      if (victory === 'elimination' || victory === 'economic-gold' || victory === 'territory') options.victory = victory
      const civ = request.get('civilization')
      if (civ === 'roman' || civ === 'egyptian' || civ === 'asian' || civ === 'amazon') options.civilization = civ
      const team = request.get('team')
      if (typeof team === 'number' && Number.isInteger(team)) options.team = team
      const rulesDigest = request.get('rulesDigest')
      if (typeof rulesDigest === 'string' && rulesDigest) options.rulesDigest = rulesDigest
      const room = rooms.create(player, seed, options)
      return { ...room.describe(), you: room.seatOf(player.id)!.player }
    })
  },
})
