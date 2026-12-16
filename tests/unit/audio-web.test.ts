import { describe, expect, test } from 'bun:test'
import { AudioScheduler, RecordingAudioBackend } from '../../resources/game/audio-scheduler'
import { createWebAudioBackend, FACTION_SCALES } from '../../resources/game/audio-web'

describe('faction music scales, ambience, and Web Audio lifecycle', () => {
  test('every Gold civilization defines a distinct modal scale', () => {
    const civs = ['roman', 'egyptian', 'asian', 'amazon'] as const
    const signatures = new Set<string>()
    for (const civ of civs) {
      expect(FACTION_SCALES[civ].length).toBeGreaterThanOrEqual(6)
      signatures.add(FACTION_SCALES[civ].join(','))
    }
    expect(signatures.size).toBe(4)
  })

  test('scheduler transitions faction themes, loops ambience, suspends, and disposes cleanly', () => {
    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { locale: 'en' })

    const roman = scheduler.startMusic('roman', 0)
    const wind = scheduler.startAmbience('meadow', 0)
    expect(roman?.stopped).toBe(false)
    expect(wind?.stopped).toBe(false)

    // Switching faction replaces the previous music track cleanly
    const egyptian = scheduler.startMusic('egyptian', 10)
    expect(roman?.stopped).toBe(true)
    expect(egyptian?.stopped).toBe(false)

    scheduler.suspend()
    expect(egyptian?.suspended).toBe(true)
    expect(wind?.suspended).toBe(true)

    scheduler.resume()
    expect(egyptian?.suspended).toBe(false)
    expect(wind?.suspended).toBe(false)

    scheduler.setMuted(true)
    expect(egyptian?.stopped).toBe(true)
    expect(wind?.stopped).toBe(true)

    scheduler.dispose()
    expect(backend.disposed).toBe(true)
  })

  test('web audio backend handles headless environments safely without AudioContext', () => {
    const backend = createWebAudioBackend()
    const handle = backend.play({ id: 'music.roman', channel: 'music', asset: 'audio/music/roman-theme', priority: 10, loop: true, gain: 0.5, tick: 0 })
    expect(handle.stopped).toBe(false)
    handle.suspend()
    expect(handle.suspended).toBe(true)
    handle.resume()
    expect(handle.suspended).toBe(false)
    handle.stop()
    expect(handle.stopped).toBe(true)
    backend.dispose?.()
  })
})
