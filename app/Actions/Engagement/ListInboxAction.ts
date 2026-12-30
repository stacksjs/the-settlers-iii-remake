import { Action } from '@stacksjs/actions'
import { listUserInboxItems } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'List Royal Herald Inbox',
  description: 'List the signed-in commander\'s latest 40 durable in-app Royal Herald notifications',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return listUserInboxItems(player.id, 40)
    })
  },
})
