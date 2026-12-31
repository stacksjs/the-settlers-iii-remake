import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { newSession } from '../../resources/game/controller'
import { effectiveSettlerSpriteKey } from '@stacksjs/ts-game-engine/rendering/renderer'
import { sampleWorkshopAmbience, workshopAmbienceAt } from '@stacksjs/ts-game-engine/audio/audio-scheduler'

const ROOT = join(import.meta.dir, '../..')

describe('Wave 9 Settlers III Gold realism and spatial village soundscape', () => {
  test('effectiveSettlerSpriteKey maps empty-handed specialists to original 72-frame tool sprites across civilizations', () => {
    expect(effectiveSettlerSpriteKey('worker', 'builder')).toBe('carry:hammer')
    expect(effectiveSettlerSpriteKey('worker', 'digger')).toBe('carry:shovel')
    expect(effectiveSettlerSpriteKey('worker', 'pioneer')).toBe('carry:shovel')
    expect(effectiveSettlerSpriteKey('worker', 'woodcutter')).toBe('carry:axe')
    expect(effectiveSettlerSpriteKey('worker', 'sawyer')).toBe('carry:saw')
    expect(effectiveSettlerSpriteKey('worker', 'stonecutter')).toBe('carry:pickaxe')
    expect(effectiveSettlerSpriteKey('worker', 'farmer')).toBe('carry:scythe')
    expect(effectiveSettlerSpriteKey('worker', 'fisherman')).toBe('carry:fishingrod')
    expect(effectiveSettlerSpriteKey('egyptian/worker', 'builder')).toBe('egyptian/carry:hammer')
    expect(effectiveSettlerSpriteKey('asian/worker', 'woodcutter')).toBe('asian/carry:axe')
    expect(effectiveSettlerSpriteKey('worker', 'carrier')).toBe('worker')
    expect(effectiveSettlerSpriteKey('carry:plank', 'builder')).toBe('carry:plank')
  })

  test('sampleWorkshopAmbience detects active nearby workshops with isometric stereo pan and distance', () => {
    const session = newSession(42, 'roman')
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    // Place a synthetic active sawmill east of the camera center to verify spatial stereo panning.
    const nextId = session.state.nextId++
    session.state.buildings.set(nextId, {
      id: nextId,
      owner: 1,
      type: 'sawmill',
      x: castle.x + 5,
      y: castle.y,
      phase: 'active',
      workRemaining: 0,
      worker: 0,
      workers: [],
      cycle: 12,
      order: 0,
    } as never)
    const cue = sampleWorkshopAmbience(session, 1, { x: castle.x, y: castle.y }, 12)
    expect(cue).not.toBeNull()
    expect(cue!.kind).toBe('sawmill')
    expect(cue!.pan).toBeGreaterThan(0)
    expect(cue!.distance).toBeGreaterThan(0)
    expect(workshopAmbienceAt(session, 1, { x: castle.x, y: castle.y }, 12)).toBe('sawmill')
    session.dispose()
  })

  test('play.stx binds data-civ for faction-authentic HUD theming', () => {
    const playStx = readFileSync(join(ROOT, 'resources/views/play.stx'), 'utf8')
    const styles = readFileSync(join(ROOT, 'resources/components/game/PlayShellStyles.stx'), 'utf8')
    expect(playStx).toContain(':data-civ="view().civilization"')
    expect(styles).toContain('.game-shell[data-civ="roman"]')
    expect(styles).toContain('.game-shell[data-civ="egyptian"]')
    expect(styles).toContain('.game-shell[data-civ="asian"]')
    expect(styles).toContain('.game-shell[data-civ="amazon"]')
  })
})
