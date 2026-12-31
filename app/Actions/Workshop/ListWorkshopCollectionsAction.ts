import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { listWorkshopCollections } from '../../Workshop/Collections'

export default new Action({
  name: 'List Curated Workshop Collections',
  description: 'Return server-backed curated Workshop map collections',
  method: 'GET',
  async handle(request) {
    return answer(async () => {
      const viewer = await playerOf(request).catch(() => null)
      const collections = listWorkshopCollections(viewer?.id ?? null)
      return { collections }
    })
  },
})
