import { Action } from '@stacksjs/actions'
import { answer } from '../../Multiplayer/Http'
import { rooms } from '../../Multiplayer/Rooms'

/**
 * Public read-only server browser endpoint for native iOS/macOS clients and signed-out visitors.
 * Returns only rooms explicitly marked public (display names, map summaries, seat counts — zero PII).
 */
export default new Action({
  name: 'List Public Multiplayer Rooms',
  description: 'Lists open public lobbies and live matches without requiring an authenticated session',
  method: 'GET',
  async handle() {
    return answer(() => ({ rooms: rooms.listPublicRooms() }))
  },
})
