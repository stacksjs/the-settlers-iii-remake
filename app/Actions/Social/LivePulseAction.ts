import { Action } from '@stacksjs/actions'
import { response } from '@stacksjs/router'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Live Server Pulse',
  description: 'Public aggregate count of open multiplayer lobbies and live spectatable matches',
  method: 'GET',
  async handle() {
    const list = rooms.listPublicRooms()
    const openRooms = list.filter(r => r.status === 'lobby').length
    const activeMatches = list.filter(r => r.status === 'playing').length
    const spectatable = list.filter(r => r.status === 'playing' && r.sharing === 'map').length
    return response.json({ openRooms, activeMatches, spectatable })
  },
})
