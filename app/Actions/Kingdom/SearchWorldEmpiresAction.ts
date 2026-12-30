import { Action } from '@stacksjs/actions'
import { searchWorldEmpires } from '../../Kingdom/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Search World Empires',
  description: 'Search empires on the infinite World Atlas by commander handle, empire name, or Guild [TAG]',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      await playerOf(request)
      const q = String(request.get('q') ?? '').trim()
      return searchWorldEmpires(q)
    })
  },
})
