import { Action } from '@stacksjs/actions'
import { answer } from '../../Multiplayer/Http'
import { listWorkshopComments } from '../../Workshop/Store'

export default new Action({
  name: 'List Workshop Comments',
  description: 'List strategy notes and comments for a community workshop map',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const id = Number(request.getParam('id'))
      return { comments: listWorkshopComments(id) }
    })
  },
})
