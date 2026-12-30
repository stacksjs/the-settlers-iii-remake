import { Action } from '@stacksjs/actions'
import { getVapidConfig } from '../../Engagement/PushDispatcher'
import { answer } from '../../Multiplayer/Http'

export default new Action({
  name: 'VAPID Public Key',
  description: 'Return public VAPID key for opt-in browser Web Push registration',
  method: 'GET',
  async handle() {
    return answer(() => {
      const cfg = getVapidConfig()
      return cfg ? { enabled: true, publicKey: cfg.publicKey } : { enabled: false, publicKey: '' }
    })
  },
})
