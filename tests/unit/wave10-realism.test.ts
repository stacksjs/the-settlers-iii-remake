import { describe, expect, test } from 'bun:test'
import { AudioScheduler, cueForEvent, RecordingAudioBackend } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { baseSoundKeyFor, selectVariantIndex } from '@stacksjs/ts-game-engine/audio/audio-web'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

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

    const played = backend.played.filter(c => c.id === 'sfx.farmer-sow' || c.id === 'sfx.farmer-harvest' || c.id === 'sfx.farmer-action')
    expect(played.length).toBeGreaterThanOrEqual(1)
    expect(played[0]!.pan).toBeLessThan(0)
    session.dispose()
  })

  test('all 190 multi-variant original 1998 Siedler3_00.dat sounds exist in sounds.json and compressed MP3s', async () => {
    const sounds = await Bun.file('public/assets/settlers-original/sounds.json').json() as Record<string, string>
    const keys = Object.keys(sounds)
    expect(keys.length).toBe(190)
    expect(sounds.wood__v5).toBe('wood__v5.wav')
    expect(sounds.swordsmanStrike__v5).toBe('swordsmanStrike__v5.wav')
    expect(sounds.combat__v8).toBe('combat__v8.wav')
    expect(sounds.birds2__v2).toBe('birds2__v2.wav')
    expect(sounds.farmerHarvest__v1).toBe('farmerHarvest__v1.wav')
    expect(sounds.fishermanCast__v2).toBe('fishermanCast__v2.wav')
    expect(sounds.melter).toBe('melter.wav')
    expect(sounds.waterworks__v1).toBe('waterworks__v1.wav')
    expect(sounds.bakery__v2).toBe('bakery__v2.wav')
    expect(sounds.miner__v1).toBe('miner__v1.wav')
    expect(sounds.spellBless).toBe('spellBless.wav')
    expect(sounds.spellFreeze).toBe('spellFreeze.wav')
    expect(sounds.spellCurse).toBe('spellCurse.wav')
    expect(sounds.spellFanfare).toBe('spellFanfare.wav')
    expect(sounds.spellResonance__v1).toBe('spellResonance__v1.wav')
    expect(sounds.cannonImpact).toBe('cannonImpact.wav')
    expect(sounds.uiTab).toBe('uiTab.wav')
    expect(sounds.uiConfirm).toBe('uiConfirm.wav')
    expect(sounds.promotion__v1).toBe('promotion__v1.wav')
    expect(sounds.buildingComplete).toBe('buildingComplete.wav')
    for (const key of keys) {
      expect(sounds[key]).toBe(`${key}.wav`)
      expect(await Bun.file(`public/audio/sfx/${key}.mp3`).exists()).toBe(true)
    }
  })

  test('selectVariantIndex avoids back-to-back repeats and baseSoundKeyFor folds birds2 into birds', () => {
    for (let last = 0; last < 6; last++) {
      for (const r of [0, 0.2, 0.5, 0.79, 0.99]) {
        const next = selectVariantIndex(6, last, () => r)
        expect(next).not.toBe(last)
        expect(next).toBeGreaterThanOrEqual(0)
        expect(next).toBeLessThan(6)
      }
    }
    expect(selectVariantIndex(1, 0)).toBe(0)
    expect(baseSoundKeyFor('wood__v4')).toBe('wood')
    expect(baseSoundKeyFor('birds2__v2')).toBe('birds')
    expect(baseSoundKeyFor('birds2')).toBe('birds')
  })

  test('Wave 16 wires dedicated 1998 siege, theft, spell, workshop, and UI sound cues', () => {
    expect(cueForEvent({ type: 'theft', tick: 10, player: 1, text: 'Stolen' }, 'en')?.id).toBe('sfx.thief-steal')
    expect(cueForEvent({ type: 'siege-hit', tick: 10, player: 1, text: 'Hit' }, 'en')?.id).toBe('sfx.siege-impact')
    expect(cueForEvent({ type: 'siege-lost', tick: 10, player: 1, text: 'Destroyed' }, 'en')?.id).toBe('sfx.burning-collapse')
    expect(cueForEvent({ type: 'converted', tick: 10, player: 1, text: 'Converted' }, 'en')?.id).toBe('sfx.spell-transform')

    const backend = new RecordingAudioBackend()
    const scheduler = new AudioScheduler(backend, { muted: false })
    expect(scheduler.playSpell('magic-eye', 10)?.cue.id).toBe('sfx.magic-eye')
    expect(scheduler.playSpell('gilding', 20)?.cue.id).toBe('sfx.spell-transform')
    expect(scheduler.playSpell('forest-favor', 30)?.cue.id).toBe('sfx.spell-chime')
    expect(scheduler.playSpell('festering-fear', 40)?.cue.id).toBe('sfx.spell-resonance')
    expect(scheduler.playUi('adjust-up', 50)?.cue.id).toBe('sfx.ui-adjust-up')
    expect(scheduler.playUi('work-area', 60)?.cue.id).toBe('sfx.ui-work-area')
    expect(scheduler.playUi('tab', 70)?.cue.id).toBe('sfx.ui-tab')

    const workshopScheduler = new AudioScheduler(new RecordingAudioBackend(), { muted: false })
    expect(workshopScheduler.triggerWorkshopAmbience('burning', 80)?.cue.id).toBe('sfx.fire-burn')
    expect(workshopScheduler.triggerWorkshopAmbience('sailing', 90)?.cue.id).toBe('sfx.ship-sail')
    expect(workshopScheduler.triggerWorkshopAmbience('donkey', 91)?.cue.id).toBe('sfx.pasture')
    expect(workshopScheduler.playCombatCue('cannon-impact', 100)?.cue.id).toBe('sfx.cannon-impact')
    expect(workshopScheduler.playCombatCue('shield-block', 110)?.cue.id).toBe('sfx.shield-block')
    expect(workshopScheduler.playCombatCue('arrow-flight', 120)?.cue.id).toBe('sfx.arrow-flight')
  })

  test('Wave 17 maps all building inspection signatures and live spatial siege firing to real 1998 sounds', () => {
    const sigBackend = new RecordingAudioBackend()
    const sigScheduler = new AudioScheduler(sigBackend, { muted: false })
    expect(sigScheduler.playBuildingSignature('sawmill', 10)?.cue.asset).toBe('audio/sfx/saw')
    expect(sigScheduler.playBuildingSignature('weaponsmith', 20)?.cue.asset).toBe('audio/sfx/smith-weapon')
    expect(sigScheduler.playBuildingSignature('gold-smelter', 30)?.cue.asset).toBe('audio/sfx/melter')
    expect(sigScheduler.playBuildingSignature('healers-hut', 40)?.cue.asset).toBe('audio/sfx/healer')
    expect(sigScheduler.playBuildingSignature('small-temple', 50)?.cue.asset).toBe('audio/sfx/temple-chant')
    expect(sigScheduler.playBuildingSignature('coal-mine', 60)?.cue.asset).toBe('audio/sfx/miner')
    expect(sigScheduler.playBuildingSignature('beekeeper', 70)?.cue.asset).toBe('audio/sfx/bee-buzz')

    const session = createSkirmishSession({
      seed: 107,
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
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const siegeBackend = new RecordingAudioBackend()
    const siegeScheduler = new AudioScheduler(siegeBackend, { muted: false })
    const siegeList = [{ id: 901, owner: 1, kind: 'catapult' as const, x: castle.x + 3, y: castle.y, next: -1, step: 0, stepTicks: 10, dir: 0 as const, path: [] as number[], health: 100, ammo: 5, cooldown: 0, order: -1, attack: 0, resupply: false }]
    session.state.siege = siegeList
    session.state.tick = 10
    siegeScheduler.updateWorkerSounds(session, 1, { center: { x: castle.x, y: castle.y }, mapWidth: session.state.map.width, radius: 16 })
    siegeList[0]!.cooldown = 25
    session.state.tick = 12
    siegeScheduler.updateWorkerSounds(session, 1, { center: { x: castle.x, y: castle.y }, mapWidth: session.state.map.width, radius: 16 })
    const fired = siegeBackend.played.filter(c => c.id === 'sfx.catapult')
    expect(fired.length).toBe(1)
    expect(fired[0]!.pan).toBeGreaterThan(0)
    session.dispose()
  })
})
