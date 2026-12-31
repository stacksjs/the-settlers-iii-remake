import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { exportGameAccountData } from '../../Security/AccountErasure'

export default new Action({
  name: 'Export My Game Data',
  description: 'Download a portable GDPR Art. 15/20 JSON export of the signed-in commander\'s game data',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const payload = await exportGameAccountData(player.id)
      return new Response(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="settlers-iii-account-export.json"',
          'Cache-Control': 'private, no-store',
        },
      })
    })
  },
})
