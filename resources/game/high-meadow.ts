import type { LocalGame } from './local-game'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { createSession } from '@stacksjs/ts-game-engine/simulation/runtime'
import { publishedProfile } from '@stacksjs/ts-game-engine/simulation/catalog'
import { createLocalGame } from './local-game'
import { HIGH_MEADOW_START } from './high-meadow-start'
import { buildSkirmishMission, generateSkirmishMap, RESOURCE_PRESETS, STARTING_PATROL } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { skirmishPlayers } from '@stacksjs/ts-game-engine/generation/skirmish-setup'

export const HIGH_MEADOW = HIGH_MEADOW_START.id
export const PATROL_TICK = HIGH_MEADOW_START.tick
export const WOUNDED_PIKEMAN = 58

interface OpeningOptions {
  signal?: AbortSignal
  progress?: (percent: number) => void
  record?: boolean
}

// The original recording starts with implicit war. Keep its exact setup
// and published rules so the same orders reach the same handoff.
function openingGame(): LocalGame {
  const players = skirmishPlayers('1v1', 'roman', [{ civilization: 'egyptian', difficulty: 'normal' }])
  const config: SkirmishConfig = { players, seed: 12047, size: 'small', template: 'continent', resources: 'high', victory: 'elimination' }
  const rules = publishedProfile('gold-engineering', '0.12.0')
  const { map, starts } = generateSkirmishMap(rules, config)
  const { goods, settlers } = RESOURCE_PRESETS.high
  const session = createSession({
    content: { id: HIGH_MEADOW, digest: `seed:${config.seed}` },
    map, rules, seed: config.seed, mission: buildSkirmishMission(config),
    players: players.map((p, i) => ({
      ...p, start: starts[i]!, goods: { ...goods }, settlers: { ...settlers, ...STARTING_PATROL },
    })),
  })
  return createLocalGame(session, players)
}

/** Rebuild the battle locally. Only a completed, verified opening changes hands. */
export async function prepareHighMeadow({ signal, progress, record }: OpeningOptions = {}): Promise<LocalGame | null> {
  if (signal?.aborted) return null
  const opening = openingGame()
  const { session, troops } = opening
  let ready = false
  const interactive = !!(signal || progress)
  let last = -1
  function order(type: string, fields: Record<string, unknown>): void {
    const error = opening.send(type, fields)
    if (error) throw new Error(`High Meadow at tick ${session.state.tick}: ${error}`)
  }
  async function advanceTo(tick: number): Promise<boolean> {
    while (session.state.tick < tick) {
      const percent = Math.floor(session.state.tick * 100 / PATROL_TICK)
      if (progress && percent !== last) {
        last = percent
        progress(percent)
      }
      if (interactive) await new Promise(resolve => setTimeout(resolve, 0))
      if (signal?.aborted) return false
      const end = performance.now() + 16
      do {
        opening.advance(Math.min(4, tick - session.state.tick))
      } while (session.state.tick < tick && (!interactive || performance.now() < end))
    }
    return !signal?.aborted
  }

  try {
    if (record) opening.startRecording()
    order('build', { building: 'woodcutter', x: 28, y: 17 })
    order('build', { building: 'sawmill', x: 31, y: 11 })
    order('build', { building: 'stonecutter', x: 11, y: 21 })
    order('build', { building: 'forester', x: 36, y: 23 })
    order('build', { building: 'healers-hut', x: 18, y: 33 })
    order('work-area', { building: 196, x: 28, y: 17 })
    if (!await advanceTo(1756)) return null
    order('move-soldiers', { soldiers: [WOUNDED_PIKEMAN, 59], x: 51, y: 55 })
    if (!await advanceTo(2047)) return null
    order('move-soldiers', { soldiers: [59], x: 21, y: 27, mode: 'forced' })
    order('move-soldiers', { soldiers: [55, 56, 57, 60], x: 35, y: 37 })
    if (session.checksum() !== HIGH_MEADOW_START.checksum) throw new Error('High Meadow could not reproduce the patrol. Your settlement is unchanged.')

    // The patrol, its relief and the entire field force are private groups.
    troops.field('pikeman')
    troops.key(1, { alt: true })
    troops.band([55, 56, 57, 60])
    troops.key(2, { alt: true })
    troops.field()
    troops.key(3, { alt: true })
    troops.clear()
    ready = true
    return opening
  }
  finally {
    if (!ready) session.dispose()
  }
}
