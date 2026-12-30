import { describe, expect, test } from 'bun:test'
import { AudioScheduler, RecordingAudioBackend } from '../../resources/game/audio-scheduler'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'

describe('Wave 10 realism and spatial audio', () => {
  test('updateWorkerSounds triggers spatialized geologist tap cues when prospecting near camera', () => {
    const session = createSkirmishSession({
      seed: 101,
      template: 'continent',
      size: 'small',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { muted: false })
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const settler = [...session.state.settlers.values()].find(s => s.owner === 1 && !s.inside)!
    settler.profession = 'geologist'
    settler.action = 'working'
    settler.x = castle.x + 4
    settler.y = castle.y
    session.state.tick = 40

    scheduler.updateWorkerSounds(session, 1, {
      center: { x: castle.x, y: castle.y },
      mapWidth: session.state.map.width,
      radius: 16,
    })

    const played = backend.played.filter(c => c.id === 'sfx.geologist')
    expect(played.length).toBeGreaterThanOrEqual(1)
    expect(played[0]!.pan).toBeGreaterThan(0)
    session.dispose()
  })

  test('updateWorkerSounds triggers spatialized farmer harvest swish near camera', () => {
    const session = createSkirmishSession({
      seed: 102,
      template: 'continent',
      size: 'small',
      resources: 'high',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { muted: false })
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const settler = [...session.state.settlers.values()].find(s => s.owner === 1 && !s.inside)!
    settler.profession = 'farmer'
    settler.action = 'working'
    settler.x = castle.x - 4
    settler.y = castle.y
    session.state.tick = 50

    scheduler.updateWorkerSounds(session, 1, {
      center: { x: castle.x, y: castle.y },
      mapWidth: session.state.map.width,
      radius: 16,
    })

    const played = backend.played.filter(c => c.id === 'sfx.farmer-sow')
    expect(played.length).toBeGreaterThanOrEqual(1)
    expect(played[0]!.pan).toBeLessThan(0)
    session.dispose()
  })

  test('all 54 original 1998 Siedler3_00.dat sounds exist in sounds.json and compressed MP3s', async () => {
    const sounds = await Bun.file('public/assets/settlers-original/sounds.json').json() as Record<string, string>
    const keys = Object.keys(sounds)
    expect(keys.length).toBe(54)
    for (const key of keys) {
      expect(sounds[key]).toBe(`${key}.wav`)
      expect(await Bun.file(`public/audio/sfx/${key}.mp3`).exists()).toBe(true)
    }
  })
})
