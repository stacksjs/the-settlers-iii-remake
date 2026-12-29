import { Action } from '@stacksjs/actions'
import { rooms } from '../../Multiplayer/Rooms'

export default new Action({
  name: 'Live Server Pulse',
  description: 'Public aggregate count of open multiplayer lobbies and live spectatable matches',
  method: 'GET',
  async handle() {
    const list = rooms.listPublicRooms()
    const openRooms = list.filter(r => r.status === 'lobby').length
    const activeMatches = list.filter(r => r.status === 'running').length
    const spectatable = list.filter(r => r.status === 'running' && r.sharing).length
    return new Response(JSON.stringify({
      openRooms,
      activeMatches,
      spectatable,
      totalRooms: rooms.size,
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })
  },
})
