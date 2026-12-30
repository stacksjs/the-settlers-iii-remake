import { describe, expect, test } from 'bun:test'
import { unpackPackedAtlasIndex } from '../../resources/game/assets'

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
      'amazon/carry:bread', 'amazon/carry:iron', 'amazon/carry:gold', 'amazon/carry:sword',
    ]) {
      const group = byKey.get(key)
      expect(group && group.length >= 12).toBe(true)
      expect(group![0]!.torso).toBe(`torso:${key}`)
      expect(byKey.get(`torso:${key}`)?.length).toBe(group!.length)
    }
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
    for (let i = 0; i < 7; i++) {
      expect((byKey.get(`tree-fall-${i}`)?.length ?? 0)).toBeGreaterThanOrEqual(13)
    }
  })
})
