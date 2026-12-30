import { advanceSequence, isQuietTime, nextSendableTime, type QuietHours, type SequenceStepLike } from '@stacksjs/notifications/sequences'

export interface WinBackStep extends SequenceStepLike {
  type: 'wait' | 'win_back_day3' | 'win_back_day10'
  minutes?: number
}

/**
 * Respectful 2-step win-back sequence:
 * - Waits 72h after last activity -> Day-3 gentle return invitation
 * - Waits 7 more days -> Day-10 Era chronicle invitation -> stops permanently
 * Any player login, check-in, or match resets winBackStage = 0.
 */
export const WIN_BACK_STEPS: readonly WinBackStep[] = Object.freeze([
  { type: 'wait', minutes: 72 * 60 },
  { type: 'win_back_day3' },
  { type: 'wait', minutes: 7 * 24 * 60 },
  { type: 'win_back_day10' },
])

export function buildQuietHours(start: string, end: string, timeZone: string): QuietHours {
  const validTime = (val: string, fallback: string) => (/^\d{2}:\d{2}$/.test(val) ? val : fallback)
  return {
    start: validTime(start, '22:00'),
    end: validTime(end, '08:00'),
    timeZone: timeZone?.trim() || 'UTC',
  }
}

export function isInPlayerQuietHours(now: Date, start: string, end: string, timeZone: string): boolean {
  try {
    return isQuietTime(now, buildQuietHours(start, end, timeZone))
  }
  catch {
    return isQuietTime(now, buildQuietHours(start, end, 'UTC'))
  }
}

export function nextPlayerSendableTime(now: Date, start: string, end: string, timeZone: string): Date {
  try {
    return nextSendableTime(now, buildQuietHours(start, end, timeZone))
  }
  catch {
    return nextSendableTime(now, buildQuietHours(start, end, 'UTC'))
  }
}

export function evaluateWinBackStep(
  stage: number,
  now: Date,
  quiet: { start: string, end: string, timeZone: string },
) {
  const safeQuiet = buildQuietHours(quiet.start, quiet.end, quiet.timeZone)
  return advanceSequence(WIN_BACK_STEPS, Math.max(0, stage), now, {
    quietHours: safeQuiet,
    respectsQuietHours: step => step.type !== 'wait',
  })
}
