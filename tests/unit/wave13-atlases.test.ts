import { describe, expect, test } from 'bun:test'
import { unpackPackedAtlasIndex } from '@stacksjs/ts-game-engine/rendering/assets'

describe('Wave 13 original 1998 Amazon extras & World VFX overlay atlases', () => {
  test('amazon-extras-index.packed.json unpacks Amazon rank-2/3 soldiers, 9 strikes, 9 specialists, and 22 carriers with torsos & shadows', async () => {
    expect(await Bun.file('public/images/atlas/amazon-extras.webp').exists()).toBe(true)
    const packed = await Bun.file('public/images/atlas/amazon-extras-index.packed.json').json()
    expect(packed.format).toBe('columnar-v1')
    expect(packed.atlas).toBe('amazon-extras.webp')

    const sprites = unpackPackedAtlasIndex(packed)
    expect(sprites.length).toBeGreaterThan(10000)

    const byKey = new Map<string, typeof sprites>()
    for (const f of sprites) {
      let list = byKey.get(f.key)
      if (!list) { list = []; byKey.set(f.key, list) }
      list.push(f)
    }

    for (const key of [
      'amazon/soldier:swordsman-2', 'amazon/soldier:swordsman-3',
      'amazon/soldier:pikeman-2', 'amazon/soldier:pikeman-3',
      'amazon/soldier:bowman-2', 'amazon/soldier:bowman-3',
      'amazon/strike:swordsman-1', 'amazon/strike:pikeman-2', 'amazon/strike:bowman-3',
      'amazon/specialist:builder', 'amazon/specialist:builder:work',
      'amazon/specialist:woodcutter', 'amazon/specialist:woodcutter:work',
      'amazon/specialist:farmer', 'amazon/specialist:farmer:work',
      'amazon/specialist:alchemist', 'amazon/specialist:alchemist:work',
      'amazon/specialist:beekeeper', 'amazon/specialist:beekeeper:work',
      'amazon/specialist:mead-brewer', 'amazon/specialist:miner',
      'amazon/specialist:melter', 'amazon/specialist:miller',
      'amazon/specialist:baker', 'amazon/specialist:waterworker',
      'amazon/specialist:pig-farmer', 'amazon/specialist:priest:cast',
      'amazon/carry:bread', 'amazon/carry:iron', 'amazon/carry:gold', 'amazon/carry:sword',
    ]) {
      const group = byKey.get(key)
      expect(group && group.length >= 12).toBe(true)
      expect(group![0]!.torso).toBe(`torso:${key}`)
      expect(byKey.get(`torso:${key}`)?.length).toBe(group!.length)
    }
    expect(byKey.get('amazon/specialist:mead-brewer:work')?.length).toBeGreaterThanOrEqual(4)
    expect(byKey.get('ship:amazon/ferry')?.length).toBe(6)
    expect(byKey.get('ship:amazon/cargo')?.length).toBe(6)
  })

  test('world-vfx-index.packed.json unpacks Roman catapult, 7 tree-felling species, pigs, fish, hives, smoke, fire, ghost, and mill sails', async () => {
    expect(await Bun.file('public/images/atlas/world-vfx.webp').exists()).toBe(true)
    const packed = await Bun.file('public/images/atlas/world-vfx-index.packed.json').json()
    expect(packed.format).toBe('columnar-v1')
    expect(packed.atlas).toBe('world-vfx.webp')

    const sprites = unpackPackedAtlasIndex(packed)
    expect(sprites.length).toBeGreaterThan(300)

    const byKey = new Map<string, typeof sprites>()
    for (const f of sprites) {
      let list = byKey.get(f.key)
      if (!list) { list = []; byKey.set(f.key, list) }
      list.push(f)
    }

    expect(byKey.get('siege:catapult')?.length).toBe(6)
    expect(byKey.get('vfx:ghost')?.length).toBeGreaterThan(4)
    expect(byKey.get('vfx:smoke')?.length).toBeGreaterThan(4)
    expect(byKey.get('vfx:fire')?.length).toBeGreaterThan(4)
    expect(byKey.get('vfx:mill-roman')?.length).toBeGreaterThan(4)
    expect(byKey.get('vfx:mill-amazon')?.length).toBeGreaterThan(4)
    expect(byKey.get('vfx:pig')?.length).toBe(24)
    expect(byKey.get('vfx:fish')?.length).toBe(20)
    expect(byKey.get('vfx:hive')?.length).toBeGreaterThan(0)
    expect(byKey.get('vfx:wave')?.length).toBeGreaterThan(4)
    expect(byKey.get('vfx:flag-roof')?.length).toBe(12)
    expect(byKey.get('vfx:flag-roof')![0]!.torso).toBe('torso:vfx:flag-roof')
    expect(byKey.get('torso:vfx:flag-roof')?.length).toBe(12)
    expect(byKey.get('vfx:flag-door')?.length).toBe(12)
    expect(byKey.get('torso:vfx:flag-door')?.length).toBe(12)
    expect(byKey.get('vfx:plant')?.length).toBe(8)
    expect(byKey.get('vfx:desert-deco')?.length).toBe(5)
    expect(byKey.get('vfx:swamp-deco')?.length).toBe(6)
    expect(byKey.get('vfx:rice')?.length).toBe(6)
    expect(byKey.get('vfx:manna-bowl')?.length).toBe(9)
    expect(byKey.get('vfx:site-post')?.length).toBe(1)
    expect(byKey.get('vfx:site-sign')?.length).toBe(1)
    expect(byKey.get('vfx:demolish-smoke')?.length).toBe(16)
    for (let d = 0; d < 6; d++) expect(byKey.get(`siege:catapult:fire-${d}`)?.length).toBe(8)
    for (let i = 0; i < 7; i++) {
      expect((byKey.get(`tree-fall-${i}`)?.length ?? 0)).toBeGreaterThanOrEqual(13)
    }

    // Authentic 1998 DAT 04 mouse cursor PNGs
    for (const c of ['pointer', 'build', 'move', 'attack', 'invalid']) {
      expect(await Bun.file(`public/images/cursors/s3-${c}.png`).exists()).toBe(true)
    }

    // Wave 15 authentic 1998 burning tree, divine spell bursts, craft chimneys, and 16 Roman/Amazon spell medallions
    for (const k of ['vfx:tree-burn', 'vfx:spell-gold', 'vfx:spell-frost', 'vfx:spell-curse', 'vfx:smoke-tall', 'vfx:smoke-forge', 'vfx:smoke-hearth']) {
      expect(byKey.get(k)?.length).toBe(12)
    }
    for (const slug of [
      'roman-eye', 'irrigate', 'green-thumb', 'defeatism', 'gifts', 'gilding', 'curse-mountain', 'defect',
      'amazon-eye', 'summon-forest', 'freeze-foes', 'send-goods', 'amazon-gifts', 'remove-gold', 'call-goods', 'destroy-arrows',
    ]) {
      expect(await Bun.file(`public/images/hud-hd/spells/${slug}.webp`).exists()).toBe(true)
    }
  })

  test('specialists-index.packed.json includes Wave 14 craft & outdoor Roman specialists', async () => {
    const packed = await Bun.file('public/images/atlas/specialists-index.packed.json').json()
    const sprites = unpackPackedAtlasIndex(packed)
    const keys = new Set(sprites.map(s => s.key))
    for (const key of [
      'specialist:waterworker:work',
      'specialist:winegrower:work',
      'specialist:charcoal',
      'specialist:smith:work',
      'specialist:baker:work',
      'specialist:miner:work',
      'specialist:healer',
      'specialist:pig-farmer',
      'specialist:melter',
      'specialist:miller',
      'specialist:priest:cast',
    ]) {
      expect(keys.has(key)).toBe(true)
      expect(keys.has(`torso:${key}`)).toBe(true)
    }
  })
})
