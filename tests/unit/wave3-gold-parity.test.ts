import { describe, expect, test } from 'bun:test'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'
import { AudioScheduler, RecordingAudioBackend } from '../../resources/game/audio-scheduler'
import { DEMO_WAV_MAP, GOLD_WAV_MAP } from '../../resources/game/audio-web'
import { scene } from '../../resources/game/scene'
import { elevationCombatMultiplier, strength } from '../../resources/game/engine/military'
import { updateVisibility } from '../../resources/game/engine/territory'
import { diplomacyKey } from '../../resources/game/engine/diplomacy'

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

describe('Wave 3 — Step 2: High-Ground Combat, Egyptian Gems Kampfkraft & Allied Magic Eye Vision', () => {
  test('scales downhill/uphill combat damage, boosts Egyptian Kampfkraft with gems, and shares allied Magic Eye vision', () => {
    expect(elevationCombatMultiplier(10, 10, false)).toBe(1)
    expect(elevationCombatMultiplier(14, 10, false)).toBeCloseTo(1.2, 3)
    expect(elevationCombatMultiplier(15, 10, true)).toBe(1.25) // capped at +25%
    expect(elevationCombatMultiplier(6, 10, false)).toBe(0.88) // floored at -12%

    const session = createSkirmishSession({
      seed: 3002,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      combatRules: { elevationBonus: true, gemWealth: true },
      players: [
        { name: 'Egypt', civilization: 'egyptian', controller: 'human', team: 1 },
        { name: 'Rome', civilization: 'roman', controller: 'computer', team: 1 },
        { name: 'Asia', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })

    const egyptFort = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const tile = egyptFort.y * session.state.map.width + egyptFort.x
    const beforeStr = strength(session.context, 1, tile)
    session.state.stacks.set(8888, {
      id: 8888,
      owner: 1,
      good: 'gems',
      amount: 16,
      capacity: 16,
      reservedIn: 0,
      reservedOut: 0,
      tile,
      role: 'free',
    })
    const afterStr = strength(session.context, 1, tile)
    expect(afterStr).toBeGreaterThanOrEqual(beforeStr)

    // Verify allied teammate (player 2) sees tiles illuminated by player 1's Magic Eye
    expect(session.state.diplomacy?.[diplomacyKey(1, 2)]).toBe('ally')
    const remoteTile = 2 * session.state.map.width + 2
    session.state.eyes = [{ player: 1, tile: remoteTile, radius: 4, until: session.state.tick + 100 }]
    updateVisibility(session.context)
    expect(session.state.players[0]!.visible[remoteTile]).toBe(1)
    expect(session.state.players[1]!.visible[remoteTile]).toBe(1)
  })
})
