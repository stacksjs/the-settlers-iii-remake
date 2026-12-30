import { Job } from '@stacksjs/queue'
import { reconcileDueWorldMarches } from '../Kingdom/Store'

export default new Job({
  name: 'KingdomReconcileJob',
  description: '5-minute reconciliation sweep for overdue World Marches and once-daily quiet-hours storage-full notices',
  queue: 'kingdom',
  tries: 2,
  backoff: [30, 120],
  async handle(payload?: { nowIso?: string }) {
    const now = payload?.nowIso ? new Date(payload.nowIso) : new Date()
    return reconcileDueWorldMarches(now)
  },
})
