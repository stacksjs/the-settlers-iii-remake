import type { CampaignProgress } from './campaigns'
import type { Session } from '@stacksjs/ts-game-engine/simulation'
import type { LocalGame } from './local-game'
import type { SaveCopy } from './saved-games'
import { clockTime } from './controller-diagnostics'
import { t, type SupportedLocale } from './i18n'
import { createSaveCopy } from './saved-games'

export type QuickLandscape = 'generated' | 'tutorial' | 'rival' | 'amazons' | 'egyptians' | 'asians'

/** Builds the human-readable metadata detail line stored inside a named SaveCopy. */
export function buildSaveCopyDetail(
  localGame: LocalGame,
  session: Session,
  fallbackMapName: string,
  seed: number | null,
): string {
  const time = clockTime(Math.floor(session.state.tick / session.rules.tickRate))
  return [
    localGame.briefing?.mapName.slice(0, 64) ?? fallbackMapName,
    session.state.players[0]!.civilization,
    seed !== null ? `Seed ${seed}` : '',
    time,
  ].filter(Boolean).join(' · ')
}

/** Packages a named single-player settlement snapshot and campaign progress into a SaveCopy. */
export function packageLocalSaveCopy(
  name: string,
  localGame: LocalGame,
  session: Session,
  fallbackMapName: string,
  seed: number | null,
  progress: CampaignProgress,
): SaveCopy {
  const detail = buildSaveCopyDetail(localGame, session, fallbackMapName, seed)
  return createSaveCopy(name, detail, localGame.save(), progress)
}

/** Formats user-facing feedback after an atomic checkpoint save attempt. */
export function formatCheckpointSaveResult(
  result: { ok: true, restartOmitted?: boolean } | { ok: false, message: string },
  locale: SupportedLocale,
): string {
  if (result.ok) return t(result.restartOmitted ? 'restart.omitted' : 'play.save', locale)
  return t('saves.failed', locale, { why: result.message })
}

/** Formats user-facing feedback when restoring a checkpoint fails. */
export function formatCheckpointLoadError(error: unknown, locale: SupportedLocale = 'en'): string {
  return `${error instanceof Error ? error.message : t('saves.noRestore', locale)} ${t('saves.protected', locale)}`
}

/** Returns the opening herald dispatch text for quick-launch single-player landscapes. */
export function describeRestartLandscape(landscape: QuickLandscape, locale: SupportedLocale = 'en'): string {
  return t('opening.' + landscape, locale)
}
