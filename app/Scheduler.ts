import process from 'node:process'
import { alertOnFailure } from '@stacksjs/notifications'
import { schedule } from '@stacksjs/scheduler'

/**
 * **Scheduler**
 *
 * Synchronous single-chain UTC schedules powering daily engagement rollovers,
 * quiet-hours streak rescues, max-2 win-back journeys, weekly digests, and
 * Eternal Empire 5-minute march/storage reconciliation.
 */
export default function (): void {
  schedule.job('DailyRolloverJob')
    .dailyAt('00:01')
    .setTimeZone('UTC')
    .withoutOverlapping(15)
    .withErrorHandler(alertOnFailure('Daily Rollover'))

  schedule.job('KingdomReconcileJob')
    .everyFiveMinutes()
    .setTimeZone('UTC')
    .withoutOverlapping(5)
    .withErrorHandler(alertOnFailure('Kingdom Reconcile'))

  schedule.job('StreakRescueJob')
    .hourly()
    .setTimeZone('UTC')
    .withoutOverlapping(30)
    .withErrorHandler(alertOnFailure('Streak Rescue'))

  schedule.job('WinBackSequenceJob')
    .hourly()
    .setTimeZone('UTC')
    .withoutOverlapping(30)
    .withErrorHandler(alertOnFailure('Win-Back Sequence'))

  schedule.job('WeeklyChronicleDigestJob')
    .cron('0 16 * * 0')
    .setTimeZone('UTC')
    .withoutOverlapping(45)
    .withErrorHandler(alertOnFailure('Weekly Chronicle Digest'))
}

process.on('SIGINT', () => {
  schedule.gracefulShutdown().then(() => process.exit(0))
})
