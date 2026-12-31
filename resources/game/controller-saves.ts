import type { CampaignProgress } from './campaigns'
import type { Session } from '@stacksjs/ts-game-engine/simulation'
import type { SupportedLocale } from './i18n'
import type { LocalGame } from './local-game'
import type { SaveCopy } from './saved-games'
import { SAVE_PROTECTED } from '@stacksjs/ts-game-engine/persistence/checkpoint'
import { clockTime } from './controller-diagnostics'
import { t } from './i18n'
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
  return `Save failed. ${result.message} Your settlement is still running.`
}

/** Formats user-facing feedback when restoring a checkpoint fails. */
export function formatCheckpointLoadError(error: unknown): string {
  return `${error instanceof Error ? error.message : 'Could not restore the settlement.'} ${SAVE_PROTECTED}`
}

/** Returns the opening herald dispatch text for quick-launch single-player landscapes. */
export function describeRestartLandscape(landscape: QuickLandscape): string {
  if (landscape === 'amazons') return 'The Amazons settle a generated island with Q\'nqüra interventions, apiaries, mead breweries, gold mines and war gongs.'
  if (landscape === 'egyptians') return 'Egypt settles a generated landscape with Horus interventions, breweries, gem mines and ballistas.'
  if (landscape === 'asians') return 'Asia settles a generated landscape with Ch\'ih-Yu interventions, swamp rice, gunpowder and cannons.'
  if (landscape === 'tutorial') return 'The original tutorial map. Your Roman settlers and their tower are ready.'
  if (landscape === 'rival') return 'A computer settlement grows to the east, building and fighting by the same rules. It scouts, raises an army and attacks the towers it finds. You only see it where your settlers can.'
  return 'A new landscape. Your settlers have arrived.'
}
