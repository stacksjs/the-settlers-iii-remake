import { Action } from '@stacksjs/actions'
import { answer } from '../../Multiplayer/Http'
import { listCommunityTournaments } from '../../Social/Tournaments'

export default new Action({
  name: 'List Community Cup Tournaments',
  description: 'Lists active and completed SQLite-persisted Settlers III Community Cup brackets',
  method: 'GET',
  async handle() {
    return answer(async () => ({ tournaments: await listCommunityTournaments(20) }))
  },
})
