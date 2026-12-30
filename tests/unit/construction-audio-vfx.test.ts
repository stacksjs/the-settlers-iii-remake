import { describe, expect, test } from 'bun:test'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'
import { findBuildingSite } from '../../resources/game/engine'
import { AudioScheduler, cueForEvent, RecordingAudioBackend } from '../../resources/game/audio-scheduler'
import { DEMO_WAV_MAP } from '../../resources/game/audio-web'
import { scene } from '../../resources/game/scene'

describe('Construction process audio & visual feedback', () => {
  test('full woodcutter construction emits site hammer, digger shoveling, site-levelled, builder hammering/sawing, and building-complete', () => {
    const session = createSkirmishSession({
      seed: 4201,
      template: 'continent',
      size: 'small',
      resources: 'high',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1 && b.type === 'castle')!
    const plot = findBuildingSite(session, 1, 'woodcutter', { x: castle.x, y: castle.y })
    expect(plot).not.toBeNull()
    // Ensure the plot has uneven ground so diggers must genuinely level it before builders frame it
    const plotTile = plot!.y * session.state.map.width + plot!.x
    session.state.map.elevation[plotTile] = (session.state.map.elevation[plotTile] ?? 4) + 2

    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { muted: false })
    scheduler.resetSession(session.state.events)

    expect(session.enqueue({ type: 'build', player: 1, tick: session.state.tick, seq: 1, building: 'woodcutter', x: plot!.x, y: plot!.y })).toBeNull()

    const spatial = { center: { x: plot!.x, y: plot!.y }, mapWidth: session.state.map.width, radius: 20 }
    let completed = false

    // Simulate frame-batched advancement (every 3 ticks, mimicking 2x-4x speed!)
    for (let i = 0; i < 600 && !completed; i++) {
      session.advance(3)
      scheduler.updateSession(session.state.events, 1, spatial)
      scheduler.updateWorkerSounds(session, 1, spatial)
      const built = [...session.state.buildings.values()].find(b => b.owner === 1 && b.type === 'woodcutter' && b.phase === 'active')
      if (built) completed = true
    }

    expect(completed).toBe(true)
    const ids = backend.played.map(c => c.id)
    expect(ids).toContain('sfx.dig')
    expect(ids).toContain('sfx.site-levelled')
    expect(ids.some(id => id === 'sfx.hammer' || id === 'sfx.hammer-double' || id === 'sfx.saw')).toBe(true)
    expect(ids).toContain('sfx.building-complete')

    const builderCues = ids.filter(id => id === 'sfx.hammer' || id === 'sfx.hammer-double' || id === 'sfx.saw')
    // Must hear repeated hammering/sawing strikes throughout the build (not just 1 placement knock!)
    expect(builderCues.length).toBeGreaterThanOrEqual(4)
  })

  test('waiting builder without build effect emits neither hammering audio nor active swing animation', () => {
    const session = createSkirmishSession({
      seed: 4202,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    const settler = [...session.state.settlers.values()].find(s => s.owner === 1 && !s.inside && !s.soldier)!
    settler.profession = 'builder'
    settler.action = 'working'
    settler.step = 8
    // Waiting loop has NO `{ op: 'do', effect: 'build' }` step
    settler.program = { kind: 'site', ref: 999, steps: [{ op: 'work', ticks: 20 }], pc: 0 }

    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { muted: false })
    scheduler.updateWorkerSounds(session, 1, { center: { x: settler.x, y: settler.y }, mapWidth: session.state.map.width, radius: 20 })
    expect(backend.played.length).toBe(0)

    const items = scene(session, { player: 1 })
    const renderedBuilder = items.find(it => it.kind === 'settler' && it.entity === settler.id)
    expect(renderedBuilder?.workProgress).toBeUndefined()

    // Now give the builder a real active build step -> immediately animates and triggers hammering!
    settler.program = { kind: 'site', ref: 999, steps: [{ op: 'work', ticks: 20 }, { op: 'do', effect: 'build', args: { building: 999 } }], pc: 0 }
    session.state.tick += 15
    scheduler.updateWorkerSounds(session, 1, { center: { x: settler.x, y: settler.y }, mapWidth: session.state.map.width, radius: 20 })
    expect(backend.played.some(c => c.id === 'sfx.hammer' || c.id === 'sfx.hammer-double' || c.id === 'sfx.saw')).toBe(true)

    const activeItems = scene(session, { player: 1 })
    const activeBuilder = activeItems.find(it => it.kind === 'settler' && it.entity === settler.id)
    expect(activeBuilder?.workProgress).toBeGreaterThan(0)
  })

  test('construction cues map cleanly onto original 1998 build.wav and site-levelled / monument events resolve properly', () => {
    expect(DEMO_WAV_MAP['sfx.hammer']).toBe('build')
    expect(DEMO_WAV_MAP['sfx.hammer-double']).toBe('build')
    expect(DEMO_WAV_MAP['sfx.site-levelled']).toBe('build')
    expect(DEMO_WAV_MAP['sfx.building-complete']).toBe('buildingComplete')

    expect(cueForEvent({ tick: 10, player: 1, type: 'site-levelled', text: 'Woodcutter site levelled' }, 'en')?.id).toBe('sfx.site-levelled')
    expect(cueForEvent({ tick: 20, player: 1, type: 'building-complete', text: 'Woodcutter completed' }, 'en')?.id).toBe('sfx.building-complete')
    expect(cueForEvent({ tick: 30, player: 1, type: 'building-complete', text: 'Large Tower completed' }, 'en')?.id).toBe('sfx.monument-fanfare')
  })
})
