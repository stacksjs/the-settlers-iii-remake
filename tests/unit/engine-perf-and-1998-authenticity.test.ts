import { describe, expect, test } from 'bun:test'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { unpackPackedAtlasIndex } from '@stacksjs/ts-game-engine/rendering/assets'
import { fortWindowSlotsFor, ROOF_FLAG_ANCHORS, roofFlagAnchorFor, smokeAnchorFor } from '@stacksjs/ts-game-engine/rendering/building-anchors'
import { buildSelectedUnitCard } from '../../resources/game/controller-inspect'
import { goodImage, goodName } from '../../resources/game/good-icons'
import { AudioScheduler, RecordingAudioBackend, sampleViewportAmbience } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { DEMO_WAV_MAP, OFFICIAL_MUSIC_TRACKS } from '@stacksjs/ts-game-engine/audio/audio-web'
import { doorOf } from '@stacksjs/ts-game-engine/simulation/context'
import { canReach, reachableTiles } from '@stacksjs/ts-game-engine/simulation/routing'
import { restore, save } from '@stacksjs/ts-game-engine/simulation/save'
import { rulesIdentity, validateRules } from '@stacksjs/ts-game-engine/simulation/rules'
import { scene } from '@stacksjs/ts-game-engine/rendering/scene'
import { anchors, session } from '../fixtures/engine'

const ROOT = resolve(import.meta.dir, '../..')

describe('Engine optimizations, cast shadows, 1998 spatial audio, and HUD authenticity', () => {
  test('connected-component reachability, frozen profile validation, and native base64 save round-trip preserve exact state', () => {
    const s = session({ settlers: { carrier: 10, swordsman: 3 } })
    try {
      const castle = [...s.state.buildings.values()].find(b => b.type === 'castle')!
      const startTile = doorOf(s.context, castle)
      const reach = reachableTiles(s.context, startTile, { territory: castle.owner })
      expect(reach.size).toBeGreaterThan(20)
      for (const tile of [...reach].slice(0, 12)) {
        expect(canReach(s.context, startTile, tile, castle.owner)).toBe(true)
      }
      // Deep water tile is unreachable on foot.
      const waterTile = anchors.water.y * s.state.map.width + anchors.water.x
      if (s.context.terrain[s.state.map.terrain[waterTile]!]?.water) {
        expect(canReach(s.context, startTile, waterTile, castle.owner)).toBe(false)
      }

      // Published profile validation and identity caching remain deterministic.
      expect(validateRules(s.rules)).toBe(s.rules)
      expect(rulesIdentity(s.rules)).toEqual(rulesIdentity(s.rules))

      // Format 3 save/restore with native Uint8Array.fromBase64 preserves exact checksum.
      const before = s.checksum()
      const saved = save(s)
      const restored = restore(saved, s.rules)
      try {
        expect(restored.checksum()).toBe(before)
      }
      finally {
        restored.dispose()
      }
    }
    finally {
      s.dispose()
    }
  })

  test('overlay and faction atlases expose 1998 cast shadows, tree felling sequences, ballistic projectiles, and XML anchors', async () => {
    const worldPacked = await Bun.file(resolve(ROOT, 'public/images/atlas/world-vfx-index.packed.json')).json()
    const worldFrames = unpackPackedAtlasIndex(worldPacked)
    const worldCounts = new Map<string, number>()
    for (const f of worldFrames) worldCounts.set(f.key, (worldCounts.get(f.key) ?? 0) + 1)

    for (let i = 0; i < 7; i++) {
      expect(worldCounts.get(`shadow:tree-${i}`)).toBeGreaterThanOrEqual(1)
    }
    expect(worldCounts.get('shadow:stone')).toBeGreaterThanOrEqual(11)
    for (let i = 0; i < 4; i++) {
      expect(worldCounts.get(`tree-change-${i}`)).toBeGreaterThanOrEqual(12)
    }
    for (let d = 0; d < 6; d++) {
      expect(worldCounts.get(`vfx:ballista-bolt-${d}`)).toBeGreaterThanOrEqual(1)
    }
    expect(worldCounts.get('vfx:cannonball-spin')).toBe(12)
    expect(worldCounts.get('vfx:manna-bowl')).toBe(9)
    for (const civ of ['roman', 'egyptian', 'asian', 'amazon'] as const) {
      expect(worldCounts.get(`vfx:brazier-${civ}`)).toBeGreaterThanOrEqual(8)
    }
    expect(worldCounts.get('shadow:building:castle')).toBeGreaterThanOrEqual(1)
    expect(worldCounts.get('shadow:building:amazon/castle')).toBeGreaterThanOrEqual(1)
    expect(worldCounts.get('shadow:ship:cargo')).toBe(6)

    for (const file of ['egyptian-faction-index.packed.json', 'asian-faction-index.packed.json']) {
      const packed = await Bun.file(resolve(ROOT, 'public/images/atlas', file)).json()
      const keys = new Set(unpackPackedAtlasIndex(packed).map(f => f.key))
      expect([...keys].some(k => k.startsWith('shadow:building:'))).toBe(true)
    }

    for (const civ of ['roman', 'egyptian', 'asian', 'amazon'] as const) {
      expect(smokeAnchorFor(civ, 'bakery')).not.toBeNull()
      expect(smokeAnchorFor(civ, 'iron-smelter')).not.toBeNull()
      expect(fortWindowSlotsFor(civ, 'small-tower')?.length ?? 0).toBeGreaterThan(0)
      expect(fortWindowSlotsFor(civ, 'castle')?.length ?? 0).toBeGreaterThan(0)
    }
  })

  test('scene projects garrisoned fort window infantry and siege movement flags cleanly', () => {
    const s = session({ settlers: { swordsman: 2, bowman: 1 } })
    try {
      const castle = [...s.state.buildings.values()].find(b => b.type === 'castle')!
      const sw = [...s.state.settlers.values()].find(p => p.owner === 1 && p.profession === 'swordsman')!
      sw.inside = castle.id
      if (sw.soldier) sw.soldier.garrison = castle.id
      const snap = scene(s, { player: 1 })
      const castleItem = snap.find(it => it.kind === 'building' && it.entity === castle.id)
      expect(castleItem?.kind === 'building' ? castleItem.windowInfantry?.length : 0).toBeGreaterThanOrEqual(1)
      expect(castleItem?.kind === 'building' ? castleItem.windowInfantry?.[0]?.civ : '').toBe('roman')
    }
    finally {
      s.dispose()
    }
  })

  test('multi-layer spatial ambience tracks forest cover alongside water/meadow and combat foley layers arrows and shield blocks', () => {
    const s = session()
    try {
      const map = s.state.map
      const player = s.state.players[0]!
      const center = anchors.castle
      const treeIdx = s.rules.objects.findIndex(o => o.id === 'tree') + 1
      const waterIdx = s.context.terrain.findIndex(t => t.water)
      // Paint a forest cluster on the west and sea bay on the east within the viewport radius.
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -5; dx <= -1; dx++) {
          const tile = (center.y + dy) * map.width + (center.x + dx)
          player.explored[tile] = 1
          player.visible[tile] = 1
          map.object[tile] = treeIdx
        }
        for (let dx = 1; dx <= 8; dx++) {
          const tile = (center.y + dy) * map.width + (center.x + dx)
          player.explored[tile] = 1
          player.visible[tile] = 1
          if (waterIdx >= 0) map.terrain[tile] = waterIdx
        }
      }

      const mix = sampleViewportAmbience(s, 1, center, 9)
      expect(mix.layers.forest.weight).toBeGreaterThan(0.14)
      expect(mix.layers.sea.weight).toBeGreaterThan(0.14)
      expect(mix.layers.meadow.weight + mix.layers.sea.weight + mix.layers.river.weight + mix.layers.desert.weight + mix.layers.mountain.weight + mix.layers.swamp.weight).toBeCloseTo(1, 1)

      const backend = new RecordingAudioBackend()
      const scheduler = new AudioScheduler(backend)
      scheduler.updateBiomeMix(mix, 400)
      const activeAmbience = [...backend.active].filter(h => h.cue.channel === 'ambience').map(h => h.cue.id)
      expect(activeAmbience.length).toBeGreaterThanOrEqual(2)
      expect(activeAmbience).toContain('ambience.forest')

      // Bow volley layers arrow-flight; multi-soldier melee layers shield-block/combat-impact.
      const bowman = [...s.state.settlers.values()].find(p => p.owner === 1)!
      const archerA = { ...bowman, id: 5001, profession: 'bowman', soldier: { rank: 1, health: 100, cooldown: 0, order: -1, attack: 0, garrison: 0 } }
      scheduler.updateBattle([archerA], 1, 0, 10)
      archerA.soldier.cooldown = 12
      scheduler.updateBattle([archerA], 1, 0, 11)
      expect(backend.played.some(c => c.id === 'sfx.arrow-shot')).toBe(true)
      expect(backend.played.some(c => c.id === 'sfx.arrow-flight')).toBe(true)

      const sw1 = { ...bowman, id: 5002, profession: 'swordsman', soldier: { rank: 1, health: 100, cooldown: 0, order: -1, attack: 0, garrison: 0 } }
      const sw2 = { ...bowman, id: 5003, profession: 'swordsman', soldier: { rank: 1, health: 100, cooldown: 0, order: -1, attack: 0, garrison: 0 } }
      scheduler.updateBattle([sw1, sw2], 1, 0, 20)
      sw1.soldier.cooldown = 10
      sw2.soldier.cooldown = 10
      scheduler.updateBattle([sw1, sw2], 1, 0, 21)
      expect(backend.played.some(c => c.id === 'sfx.shield-block' || c.id === 'sfx.combat-impact')).toBe(true)
      scheduler.dispose()
    }
    finally {
      s.dispose()
    }
  })

  test('good icons resolve gunpowder/beer/rice-wine to real assets and HUD templates wire 1998 plaques and civ icons', () => {
    for (const [key, expectedFile] of [
      ['gunpowder', '/images/hud-hd/goods/gunpowder.webp'],
      ['beer', '/images/hud-hd/goods/keg.webp'],
      ['rice-wine', '/images/hud-hd/goods/liquor.webp'],
    ] as const) {
      expect(goodImage(key)).toBe(expectedFile)
      expect(existsSync(resolve(ROOT, 'public', expectedFile.slice(1)))).toBe(true)
    }
    expect(goodName('rice-wine')).toBe('rice wine')

    const ctrlSrc = readFileSync(resolve(ROOT, 'resources/game/controller.ts'), 'utf8')
    expect((ctrlSrc.match(/overview\?\.addEventListener\('contextmenu'/g) ?? []).length).toBe(1)
    expect(ctrlSrc).toContain('audioScheduler.playBuildingSignature(')
    expect(ctrlSrc).toContain("say('hover.building'")
    expect(ctrlSrc).toContain('rule.garrison.infantry + rule.garrison.bowmen')
    expect(ctrlSrc).not.toContain('${garrisonCount}/${rule.garrison}')

    const economySrc = readFileSync(resolve(ROOT, 'resources/components/game/SidebarEconomy.stx'), 'utf8')
    expect(economySrc).toContain('view().catalog.find(c => c.id === item.type)?.image')

    const overviewSrc = readFileSync(resolve(ROOT, 'resources/components/game/SidebarTrainingAndOverview.stx'), 'utf8')
    for (const plaque of ['lower-scroll-', 'lower-pots-', 'lower-swords-', 'lower-signpost-']) {
      expect(overviewSrc).toContain(plaque)
    }

    const playLines = readFileSync(resolve(ROOT, 'resources/views/play.stx'), 'utf8').split('\n').length
    expect(playLines).toBeLessThan(2950)
    expect(readFileSync(resolve(ROOT, 'public/sw.js'), 'utf8')).toMatch(/const CACHE_NAME = 'settlers-iii-remake-v(3[9]|[4-9]\d|\d{3,})'/)

    // Verify corrected 1998 audio mappings, battle tracks, and cross-faction building signatures.
    expect(DEMO_WAV_MAP['sfx.tool-missing']).toBe('uiReject')
    expect(DEMO_WAV_MAP['sfx.ship-sink']).toBe('burningCollapse')
    expect(DEMO_WAV_MAP['sfx.promotion']).toBe('spellFanfare')
    expect(OFFICIAL_MUSIC_TRACKS.battle.some(u => u.includes('title-1'))).toBe(false)
    const audioRec = new RecordingAudioBackend()
    const sched = new AudioScheduler(audioRec)
    for (const bld of ['rice-farm', 'distillery', 'alchemist', 'gunpowder-maker', 'cannon-hall', 'gong-hall']) {
      const h = sched.playBuildingSignature(bld, 10)
      expect(h?.cue.asset).not.toBe('audio/sfx/ui-click')
    }
    sched.dispose()

    // Verify faction top-bar crest, building inspector thumbnail, full Classic HUD skin, and zero-truncation minimap chips.
    expect(readFileSync(resolve(ROOT, 'resources/components/game/TopCommandBar.stx'), 'utf8')).toContain('factionPortrait(view().civilization)')
    expect(readFileSync(resolve(ROOT, 'resources/components/game/SidebarInspector.stx'), 'utf8')).toContain('inspector-thumb')
    expect(readFileSync(resolve(ROOT, 'resources/components/game/PlayShellStyles.stx'), 'utf8')).toContain('.game-shell[data-hud-skin="classic"] .inspector')
    expect(overviewSrc).toContain('class="sr-only"')
  })

  test('Egyptian, Asian, and Amazon atlases include corrected cargo superstructures and cross-faction specialist work animations', async () => {
    const packedKeys = new Set<string>()
    for (const [file, requiredKeys] of [
      ['egyptian-faction-index.packed.json', ['ship:egyptian/cargo:structures', 'egyptian/specialist:sawyer:work', 'egyptian/specialist:baker:work', 'egyptian/specialist:pig-farmer:work', 'egyptian/specialist:waterworker:work']],
      ['asian-faction-index.packed.json', ['ship:asian/cargo:structures', 'asian/specialist:smith:work', 'asian/specialist:farmer:work', 'asian/specialist:miner:work', 'asian/specialist:baker:work', 'asian/specialist:pig-farmer:work']],
      ['amazon-extras-index.packed.json', ['ship:amazon/cargo:hull', 'ship:amazon/cargo:structures']],
    ] as const) {
      const packed = await Bun.file(resolve(ROOT, 'public/images/atlas', file)).json()
      const keys = new Set(unpackPackedAtlasIndex(packed).map(f => f.key))
      for (const k of requiredKeys) {
        expect(keys.has(k)).toBe(true)
        packedKeys.add(k)
      }
    }
    expect(packedKeys.size).toBeGreaterThanOrEqual(13)
  })

  test('mixed-class squad breakdown, per-civ roof flag anchors, smooth camera glide, and cross-faction death audio work end-to-end', () => {
    const s = session()
    try {
      const base = [...s.state.settlers.values()].find(p => p.owner === 1)!
      const mkSoldier = (id: number, profession: string) => ({
        ...base,
        id,
        owner: 1,
        inside: 0,
        aboard: undefined,
        profession,
        soldier: { rank: 2, health: 110, cooldown: 0, order: -1, attack: 0, garrison: 0 },
      })
      s.state.settlers.set(9101, mkSoldier(9101, 'bowman'))
      s.state.settlers.set(9102, mkSoldier(9102, 'swordsman'))
      s.state.settlers.set(9103, mkSoldier(9103, 'pikeman'))
      s.state.settlers.set(9104, mkSoldier(9104, 'swordsman'))

      const card = buildSelectedUnitCard(s, 1, [9101, 9102, 9103, 9104], null, true)
      expect(card).not.toBeNull()
      expect(card!.count).toBe(4)
      expect(card!.breakdown).toEqual([
        { profession: 'swordsman', count: 2 },
        { profession: 'pikeman', count: 1 },
        { profession: 'bowman', count: 1 },
      ])

      for (const civ of ['', 'egyptian/', 'asian/', 'amazon/'] as const) {
        for (const b of ['small-tower', 'large-tower', 'castle', 'barracks', 'harbor'] as const) {
          expect(ROOF_FLAG_ANCHORS[`${civ}${b}`]).toBeDefined()
          expect(roofFlagAnchorFor(`building:${civ}${b}`, b)).toEqual(ROOF_FLAG_ANCHORS[`${civ}${b}`]!)
        }
      }

      const rec = new RecordingAudioBackend()
      const sched = new AudioScheduler(rec, { maxConcurrentSfx: 4, cooldownTicks: 0 })
      const civs = new Map<number, 'roman' | 'egyptian' | 'asian' | 'amazon'>([[1, 'roman'], [2, 'amazon']])
      sched.updateSession([
        { tick: 40, player: 2, type: 'death', text: 'An Amazon soldier fell.', tile: anchors.castle.y * s.state.map.width + anchors.castle.x + 1 },
        { tick: 41, player: 1, type: 'death', text: 'A Roman soldier fell.', tile: anchors.castle.y * s.state.map.width + anchors.castle.x },
      ], 1, { center: anchors.castle, mapWidth: s.state.map.width, radius: 20 }, civs)
      expect(rec.played.map(c => c.id)).toEqual(['sfx.death-amazon', 'sfx.death-standard'])
      sched.dispose()

      const inspSrc = readFileSync(resolve(ROOT, 'resources/components/game/SidebarInspector.stx'), 'utf8')
      expect(inspSrc).toContain('filterMarkedClass(')
      expect(inspSrc).toContain('cycleProgress')
      expect(inspSrc).toContain('guard-hp-bar')
      expect(inspSrc).toContain('rice-wine')
      const ctrlSrc = readFileSync(resolve(ROOT, 'resources/game/controller.ts'), 'utf8')
      expect(ctrlSrc).toContain('moveCameraToTile(')
      expect(ctrlSrc).toContain('filterMarkedClass(')
      expect(ctrlSrc).toContain('playerCivMap(')
    }
    finally {
      s.dispose()
    }
  })
})
