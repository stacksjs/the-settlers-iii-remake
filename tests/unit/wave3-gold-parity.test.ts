import { describe, expect, test } from 'bun:test'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'
import { AudioScheduler, RecordingAudioBackend } from '../../resources/game/audio-scheduler'
import { DEMO_WAV_MAP, GOLD_WAV_MAP } from '../../resources/game/audio-web'
import { scene } from '../../resources/game/scene'

describe('Wave 3 — Step 1: Original S3 Audio & Animated Tree-Cutting', () => {
  test('maps wood-chop, tree-fall, stone-chop, dig, ui-click, and combat to real original Settlers III WAVs', () => {
    expect(DEMO_WAV_MAP['sfx.wood-chop']).toBe('wood')
    expect(DEMO_WAV_MAP['sfx.tree-fall']).toBe('wood')
    expect(DEMO_WAV_MAP['sfx.ui-click']).toBe('click')
    expect(DEMO_WAV_MAP['sfx.hammer']).toBe('build')
    expect(DEMO_WAV_MAP['sfx.combat-clash']).toBe('combat')
    expect(GOLD_WAV_MAP['sfx.stone-chop']).toBe('stone')
    expect(GOLD_WAV_MAP['sfx.dig']).toBe('dig')
    expect(GOLD_WAV_MAP['sfx.bee-buzz']).toBe('bees')
    expect(GOLD_WAV_MAP['ambience.sea']).toBe('sea')
  })

  test('tracks tree chopProgress in scene() and fires spatialized wood-chop and tree-fall cues', () => {
    const session = createSkirmishSession({
      seed: 3001,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'Romans', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egyptians', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })

    // Locate an explored visible tree owned near player 1
    const p1 = session.state.players[0]!
    const treeCode = session.context.objectIndex.get('tree')!
    let treeTile = -1
    for (let t = 0; t < session.state.map.object.length; t++) {
      if (session.state.map.object[t] === treeCode && p1.visible[t] === 1) {
        treeTile = t
        break
      }
    }
    expect(treeTile).toBeGreaterThanOrEqual(0)
    const tx = treeTile % session.state.map.width
    const ty = Math.floor(treeTile / session.state.map.width)

    // Assign a visible woodcutter actively chopping that tree
    const settler = [...session.state.settlers.values()].find(s => s.owner === 1 && !s.inside && !s.soldier)!
    settler.profession = 'woodcutter'
    settler.action = 'working'
    settler.x = Math.max(0, tx - 1)
    settler.y = ty
    settler.step = 18 // 18 % 15 === 3 -> axe chop beat
    settler.program = {
      kind: 'work',
      target: treeTile,
      pc: 0,
      steps: [
        { op: 'work', ticks: 60 },
        { op: 'do', effect: 'harvest', args: { tile: treeTile, output: 'log' } },
      ],
    }

    const items = scene(session, { player: 1 })
    const treeItem = items.find(i => i.kind === 'tree' && i.tile === treeTile)
    expect(treeItem?.chopProgress).toBeCloseTo(18 / 60, 2)
    const woodcutterItem = items.find(i => i.kind === 'settler' && i.entity === settler.id)
    expect(woodcutterItem?.profession).toBe('woodcutter')
    expect(woodcutterItem?.workProgress).toBeCloseTo(18 / 60, 2)

    const backend = new RecordingAudioBackend()
    const audio = new AudioScheduler(backend)
    audio.updateWorkerSounds(session, 1, { center: { x: tx, y: ty }, mapWidth: session.state.map.width })
    expect(backend.played.some(c => c.id === 'sfx.wood-chop')).toBe(true)

    // Advance woodcutter to final felling beat -> tree-fall sound
    session.state.tick += 10
    settler.step = 59
    audio.updateWorkerSounds(session, 1, { center: { x: tx, y: ty }, mapWidth: session.state.map.width })
    expect(backend.played.some(c => c.id === 'sfx.tree-fall')).toBe(true)
  })
})
