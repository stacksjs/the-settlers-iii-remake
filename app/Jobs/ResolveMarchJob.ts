import { db } from '@stacksjs/database'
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
    if (payload.expectedArrivesAt) {
      const rows = await db.unsafe('SELECT "arrives_at", "status" FROM "world_marches" WHERE "id" = ? LIMIT 1', [Number(payload.marchId)]).execute() as unknown as { arrives_at?: string, status?: string }[]
      const row = rows[0]
      if (!row || (row.status !== 'marching' && row.status !== 'returning' && row.status !== 'rallying')) return { resolved: false, stale: true }
      if (row.arrives_at && row.arrives_at !== payload.expectedArrivesAt) return { resolved: false, stale: true }
    }
    return resolveWorldMarch(Number(payload.marchId), new Date())
  },
})
