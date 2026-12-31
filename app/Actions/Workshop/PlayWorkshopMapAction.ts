import { Action } from '@stacksjs/actions'
import { tryAuthenticateRequest } from '@stacksjs/auth'
import { recordSpotlightPlay, syncContractProgress } from '../../Engagement/Store'
import { answer } from '../../Multiplayer/Http'
import { recordWorkshopPlay } from '../../Workshop/Store'

export default new Action({
  name: 'Play Workshop Map',
  description: 'Record a launch play count when a commander starts a community workshop map',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const id = Number(request.getParam('id'))
      const user = await tryAuthenticateRequest(request as never).catch(() => null)
      const clientIp = String(request.header?.('x-forwarded-for') ?? request.header?.('x-real-ip') ?? '').split(',')[0]?.trim() || 'anon'
      const result = await recordWorkshopPlay(id, { userId: user ? Number(user.id) : null, clientIp })
      let spotlightCredited = false
      try {
        spotlightCredited = recordSpotlightPlay(id, undefined, user ? Number(user.id) : undefined)
        if (spotlightCredited && user) {
          await syncContractProgress(
            { id: Number(user.id), name: String((user as { name?: unknown }).name ?? 'Commander') },
            { isSpotlight: true },
            undefined,
            { trustedServer: true },
          )
        }
      }
      catch {}
      return { ...result, spotlightCredited }
    })
  },
})
