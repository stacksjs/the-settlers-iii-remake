import { Action } from '@stacksjs/actions'
import { answer, playerOf } from '../../Multiplayer/Http'
import { publishWorkshopMap } from '../../Workshop/Store'

export default new Action({
  name: 'Publish Workshop Map',
  description: 'Validate and publish a custom scenario from the map editor to the Community Workshop',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      return await publishWorkshopMap(player, request.all())
    })
  },
})
