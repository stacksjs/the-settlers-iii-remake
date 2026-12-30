import { Action } from '@stacksjs/actions'
import { recallWorldMarch } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Recall World March',
  description: 'Recall an outgoing march or stationed guild reinforcement back to your Capital',
  method: 'POST',
  async handle(request) {
    return answer(async () => recallWorldMarch(await playerOf(request), Number(request.getParam('id'))))
  },
})
