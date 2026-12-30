import { Job } from '@stacksjs/queue'
import { resolveWorldMarch } from '../Kingdom/Store'

export default new Job({
  name: 'ResolveMarchJob',
  description: 'Delayed exact-time resolution for Eternal Empire scouts, raids, guild rallies, expeditions, and return convoys',
  queue: 'kingdom',
  tries: 3,
  backoff: [10, 30, 120],
  async handle(payload: { marchId: number, expectedArrivesAt?: string }) {
    if (!payload?.marchId) return { resolved: false }
    return resolveWorldMarch(Number(payload.marchId), new Date())
  },
})
