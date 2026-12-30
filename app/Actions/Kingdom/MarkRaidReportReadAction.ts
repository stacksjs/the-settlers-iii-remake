import { Action } from '@stacksjs/actions'
import { markRaidReportRead } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Mark Raid Report Read',
  description: 'Mark a Scout Report or Battle Chronicle as read',
  method: 'POST',
  async handle(request) {
    return answer(async () => markRaidReportRead(await playerOf(request), Number(request.getParam('id'))))
  },
})
