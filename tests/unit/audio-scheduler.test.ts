import { describe, expect, test } from 'bun:test'
import { AudioScheduler, cueForEvent, RecordingAudioBackend } from '../../resources/game/audio-scheduler'
import { createWebAudioBackend } from '../../resources/game/audio-web'

describe('music, effects, ambience, and localized voice scheduling (S3-087)', () => {
  test('triggers audio from real simulation events, enforces cooldowns, concurrency caps, and voice preemption', () => {
    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { locale: 'de', maxConcurrentSfx: 2, cooldownTicks: 5 })

    const music = scheduler.startMusic('roman', 0)
    expect(music?.cue.asset).toBe('audio/music/roman-theme')
    const amb = scheduler.startAmbience('coast', 0)
    expect(amb?.cue.asset).toBe('audio/ambience/coast')

    // Ingest combat, building, and localized voice events.
    scheduler.ingestEvents([
      { tick: 10, player: 1, type: 'building', text: 'Sawmill complete.' },
      { tick: 11, player: 1, type: 'building', text: 'Woodcutter complete.' }, // within cooldownTicks=5 -> throttled
      { tick: 12, player: 1, type: 'combat', text: 'Siege bombardment hit tower!' },
      { tick: 13, player: 1, type: 'religion', text: 'Jupiter cast shield.' }, // exceeds maxConcurrentSfx=2 -> evicts lower priority building sfx
      { tick: 14, player: 1, type: 'diplomacy', text: 'Peace declared.' },
      { tick: 15, player: 1, type: 'outcome', text: 'Victory. The mission is won.' }, // higher priority voice preempts diplomacy voice
    ])

    const ids = backend.played.map(c => c.id)
    expect(ids).toContain('sfx.building-complete')
    expect(ids.filter(id => id === 'sfx.building-complete').length).toBe(1) // cooldown deduplicated
    expect(ids).toContain('sfx.siege-impact')
    expect(ids).toContain('sfx.divine-intervention')
    expect(ids).toContain('voice.diplomacy')
    expect(ids).toContain('voice.victory')

    // Localized German voice path.
    const victoryCue = backend.played.find(c => c.id === 'voice.victory')!
    expect(victoryCue.asset).toBe('audio/voice/de/victory')

    // Lower-priority SFX and preempted diplomacy voice were stopped cleanly.
    const activeIds = [...backend.active].map(h => h.cue.id)
    expect(activeIds).not.toContain('sfx.building-complete')
    expect(activeIds).not.toContain('voice.diplomacy')
    expect(activeIds).toContain('voice.victory')
  })

  test('a restored or restarted session hears new events immediately without replaying history', () => {
    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { maxConcurrentSfx: 1 })
    const event = { tick: 900, player: 1, type: 'building', text: 'Tower complete.' }
    scheduler.updateSession([event], 1)
    const history = [{ ...event, tick: 3 }]
    scheduler.resetSession(history)
    scheduler.updateSession(history, 1)
    expect(backend.active.size).toBe(0)
    history.push({ ...event, tick: 4 })
    scheduler.updateSession(history, 1)
    scheduler.updateSession(history, 1)
    scheduler.resetSession([])
    scheduler.updateSession([{ ...event, tick: 0 }], 1)
    expect(backend.played.map(cue => cue.tick)).toEqual([900, 4, 0])
  })

  test('suspends, resumes, mutes, and disposes overlapping audio without leaks', () => {
    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { locale: 'en' })
    const music = scheduler.startMusic('amazon', 0)!
    expect(music.suspended).toBe(false)

    scheduler.suspend()
    expect(scheduler.isSuspended).toBe(true)
    expect(music.suspended).toBe(true)
    // Events arriving while suspended must not play.
    expect(scheduler.ingestEvents([{ tick: 20, player: 1, type: 'naval', text: 'Ferry launched.' }])).toEqual([])

    scheduler.resume()
    expect(scheduler.isSuspended).toBe(false)
    expect(music.suspended).toBe(false)
    expect(scheduler.ingestEvents([{ tick: 25, player: 1, type: 'naval', text: 'Ferry launched.' }]).length).toBe(1)

    // Unknown/silent events map cleanly to null.
    expect(cueForEvent({ tick: 30, player: 1, type: 'debug', text: 'noop' }, 'fr')).toBeNull()

    scheduler.dispose()
    expect(scheduler.isDisposed).toBe(true)
    expect(backend.disposed).toBe(true)
    expect(backend.active.size).toBe(0)
  })

  test('web audio backend marks handles stopped before unlock so future cues are never shadowed', () => {
    const backend = createWebAudioBackend()
    const scheduler = new AudioScheduler(backend, { maxConcurrentSfx: 1 })
    const music = scheduler.startMusic('roman', 0)
    expect(music?.stopped).toBe(true)
    const sfx = scheduler.ingestEvents([{ tick: 5, player: 1, type: 'building-complete', text: 'Done.' }])
    expect(sfx[0]?.stopped).toBe(true)
    // Repeated startMusic after a pre-unlock call must not return a stale unstopped handle.
    const retry = scheduler.startMusic('roman', 10)
    expect(retry).not.toBe(music)
    expect(retry?.stopped).toBe(true)
    scheduler.dispose()
  })
})
