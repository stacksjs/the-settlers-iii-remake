import { defineCommand } from '@stacksjs/cli'
import DailyRolloverJob from '../Jobs/DailyRolloverJob'
import KingdomReconcileJob from '../Jobs/KingdomReconcileJob'
import StreakRescueJob from '../Jobs/StreakRescueJob'
import WeeklyChronicleDigestJob from '../Jobs/WeeklyChronicleDigestJob'
import WeeklyGuildWarSettlementJob from '../Jobs/WeeklyGuildWarSettlementJob'
import WinBackSequenceJob from '../Jobs/WinBackSequenceJob'

const JOB_MAP = {
  'rollover': DailyRolloverJob,
  'reconcile': KingdomReconcileJob,
  'streak-rescue': StreakRescueJob,
  'win-back': WinBackSequenceJob,
  'weekly-digest': WeeklyChronicleDigestJob,
  'guild-war': WeeklyGuildWarSettlementJob,
} as const

type JobName = keyof typeof JOB_MAP

export default defineCommand({
  name: 'engagement:run',
  description: 'Run an engagement or Eternal Empire maintenance job on demand',
  options: {
    '--job, -j': { description: 'Job name: rollover | reconcile | streak-rescue | win-back | weekly-digest | guild-war', default: 'reconcile' },
    '--dry-run': { description: 'Print which job would run without mutating state', default: false },
  },
  async handle(options) {
    const jobKey = String(options.job ?? 'reconcile').trim().toLowerCase() as JobName
    const target = JOB_MAP[jobKey]
    if (!target) {
      console.error(`Unknown job "${jobKey}". Valid options: ${Object.keys(JOB_MAP).join(', ')}`)
      process.exitCode = 1
      return
    }
    if (options.dryRun) {
      console.log(`[dry-run] Would execute engagement job "${jobKey}" (${target.name})`)
      return
    }
    const started = Date.now()
    const handler = target.handle
    const result = typeof handler === 'function' ? await handler(undefined as never) : null
    const elapsedMs = Date.now() - started
    console.log(`[engagement:run] Completed "${jobKey}" in ${elapsedMs}ms:`, JSON.stringify(result ?? { ok: true }))
  },
})
