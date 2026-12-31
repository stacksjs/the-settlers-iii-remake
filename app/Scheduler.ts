import process from 'node:process'
import { alertOnFailure } from '@stacksjs/notifications'
import { schedule } from '@stacksjs/scheduler'

let shutdownHooksRegistered = false

/**
 * **Scheduler**
 *
 * Synchronous single-chain UTC schedules powering daily engagement rollovers,
 * quiet-hours streak rescues, max-2 win-back journeys, hourly Sun/Mon weekly
 * digests (covering all UTC+6..+14 timezones), Monday Guild War settlements,
 * and Eternal Empire 5-minute march/storage reconciliation.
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

  // Run hourly on Sunday & Monday UTC so every timezone exits quiet hours and claims its weekly digest exactly once
  schedule.job('WeeklyChronicleDigestJob')
    .cron('15 * * * 0,1')
    .setTimeZone('UTC')
    .withoutOverlapping(45)
    .withErrorHandler(alertOnFailure('Weekly Chronicle Digest'))

  // Weekly Guild War bracket settlement every Monday 00:05 UTC
  schedule.job('WeeklyGuildWarSettlementJob')
    .cron('5 0 * * 1')
    .setTimeZone('UTC')
    .withoutOverlapping(30)
    .withErrorHandler(alertOnFailure('Weekly Guild War Settlement'))

  // Nightly offsite database backup at 02:30 UTC (requires DB_BACKUP_DESTINATION in production env)
  schedule.command('./buddy db:backup')
    .dailyAt('02:30')
    .setTimeZone('UTC')
    .withoutOverlapping(30)
    .withErrorHandler(alertOnFailure('Database Backup'))

  // Nightly database pruning & SQLite WAL/PRAGMA optimization at 03:15 UTC
  schedule.job('PruneExpiredRecordsJob')
    .dailyAt('03:15')
    .setTimeZone('UTC')
    .withoutOverlapping(30)
    .withErrorHandler(alertOnFailure('Prune Expired Records'))

  if (!shutdownHooksRegistered) {
    shutdownHooksRegistered = true
    const shutdown = () => {
      schedule.gracefulShutdown().then(() => process.exit(0)).catch(() => process.exit(1))
    }
    process.once('SIGINT', shutdown)
    process.once('SIGTERM', shutdown)
  }
}
