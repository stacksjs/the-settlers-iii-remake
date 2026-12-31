import { describe, expect, test } from 'bun:test'
import { unpackPackedAtlasIndex } from '@stacksjs/ts-game-engine/rendering/assets'

describe('Wave 12 original 1998 specialist, donkey, and ship overlay atlas', () => {
  test('specialists-index.packed.json unpacks cleanly with walk/work animations, torsos, shadows, donkeys, and ships', async () => {
    const webp = Bun.file('public/images/atlas/specialists.webp')
    const idxFile = Bun.file('public/images/atlas/specialists-index.packed.json')
    expect(await webp.exists()).toBe(true)
    expect(await idxFile.exists()).toBe(true)
    const packed = await idxFile.json()
    expect(packed.format).toBe('columnar-v1')
    expect(packed.atlas).toBe('specialists.webp')

    const sprites = unpackPackedAtlasIndex(packed)
    expect(sprites.length).toBeGreaterThan(3000)

    const byKey = new Map<string, typeof sprites>()
    for (const f of sprites) {
      let list = byKey.get(f.key)
      if (!list) { list = []; byKey.set(f.key, list) }
      list.push(f)
    }

    const expectedSpecialists = [
      'digger', 'builder', 'stonecutter', 'woodcutter', 'forester',
      'farmer', 'fisher', 'pioneer', 'thief',
    ]
    for (const name of expectedSpecialists) {
      const walk = byKey.get(`specialist:${name}`)
      const work = byKey.get(`specialist:${name}:work`)
      expect(walk?.length).toBe(72)
      expect(work && work.length >= 12).toBe(true)
      expect(walk![0]!.torso).toBe(`torso:specialist:${name}`)
      expect(walk![0]!.shadow).toBe(`shadow:specialist:${name}`)
      expect(byKey.get(`torso:specialist:${name}`)?.length).toBe(72)
      expect(byKey.get(`shadow:specialist:${name}`)?.length).toBe(72)
    }

    expect(byKey.get('donkey')?.length).toBe(72)
    expect(byKey.get('donkey:loaded')?.length).toBe(72)
    expect(byKey.get('torso:donkey')?.length).toBe(72)
    expect(byKey.get('shadow:donkey')?.length).toBe(72)
    // Amazon ships are lazy-loaded exclusively in amazon-extras.webp (no duplication in specialists.webp).
    expect(byKey.get('ship:amazon/cargo')).toBeUndefined()
    expect(byKey.get('ship:amazon/ferry')).toBeUndefined()

    const amzIdx = await Bun.file('public/images/atlas/amazon-extras-index.packed.json').json()
    const amzSprites = unpackPackedAtlasIndex(amzIdx)
    expect(amzSprites.filter(s => s.key === 'ship:amazon/cargo').length).toBe(6)
    expect(amzSprites.filter(s => s.key === 'ship:amazon/ferry').length).toBe(6)
    // Wave 20: idle carrier sigh/pebble-kick animations (Roman DAT 10:36/42 & Amazon DAT 40:36/42) and final Roman specialist walks
    expect(byKey.get('carrier:idle-sigh')?.length).toBe(21)
    expect(byKey.get('carrier:idle-kick')?.length).toBe(15)
    expect(amzSprites.filter(s => s.key === 'amazon/carrier:idle-sigh').length).toBe(21)
    expect(amzSprites.filter(s => s.key === 'amazon/carrier:idle-kick').length).toBe(15)
    for (const walkOnly of ['sawyer', 'smith', 'miner', 'butcher', 'baker', 'waterworker']) {
      expect(byKey.get(`specialist:${walkOnly}`)?.length).toBe(72)
    }
    // Wave 20: 1998 shipwrecks, natural rocks/crags, and siege ammo piles in world-vfx.webp
    const vfxIdx = await Bun.file('public/images/atlas/world-vfx-index.packed.json').json()
    const vfxSprites = unpackPackedAtlasIndex(vfxIdx)
    expect(vfxSprites.filter(s => s.key === 'vfx:shipwreck').length).toBe(6)
    expect(vfxSprites.filter(s => s.key === 'vfx:rock-deco').length).toBe(12)
    expect(vfxSprites.filter(s => s.key === 'vfx:ammo-cannon').length).toBe(1)
    expect(vfxSprites.filter(s => s.key === 'vfx:ammo-bolt').length).toBe(1)
    expect(vfxSprites.filter(s => s.key === 'vfx:ammo-boulder').length).toBe(1)
    // Wave 21: multi-state pigs, beehives, and secondary furnace flames in world-vfx.webp
    expect(vfxSprites.filter(s => s.key === 'vfx:pig-eat').length).toBe(8)
    expect(vfxSprites.filter(s => s.key === 'vfx:pig-rest').length).toBe(8)
    expect(vfxSprites.filter(s => s.key === 'vfx:hive-empty').length).toBe(1)
    expect(vfxSprites.filter(s => s.key === 'vfx:hive-grow').length).toBe(8)
    expect(vfxSprites.filter(s => s.key === 'vfx:flame-roman-2').length).toBe(8)
    expect(vfxSprites.filter(s => s.key === 'vfx:flame-amazon-2').length).toBe(8)
    // Wave 22: final Roman & Amazon craft :work animations
    expect(byKey.get('specialist:sawyer:work')?.length).toBe(10)
    expect(byKey.get('specialist:melter:work')?.length).toBe(12)
    expect(byKey.get('specialist:butcher:work')?.length).toBe(4)
    expect(byKey.get('specialist:pig-farmer:work')?.length).toBe(12)
    expect(byKey.get('specialist:charcoal:work')?.length).toBe(12)
    expect(byKey.get('specialist:healer:work')?.length).toBe(12)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:sawyer:work').length).toBe(10)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:geologist:work').length).toBe(31)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:pig-farmer:work').length).toBe(12)
    // Wave 23: grazing farm donkeys (DAT 06:17 frames 72..77) and final 8 Amazon craft :work / priest:cast animations
    expect(vfxSprites.filter(s => s.key === 'vfx:donkey-graze').length).toBe(6)
    expect(vfxSprites.filter(s => s.key === 'torso:vfx:donkey-graze').length).toBe(6)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:smith:work').length).toBe(12)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:miner:work').length).toBe(12)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:melter:work').length).toBe(12)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:butcher:work').length).toBe(4)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:baker:work').length).toBe(12)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:waterworker:work').length).toBe(14)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:healer:work').length).toBe(12)
    expect(amzSprites.filter(s => s.key === 'amazon/specialist:priest:cast').length).toBe(30)
    // Wave 24: 6-directional Roman & Amazon death falls, Amazon spirit ghost, tumbling catapult stone, and ferry boarding ramp
    expect(vfxSprites.filter(s => s.key === 'vfx:ghost-amazon').length).toBe(22)
    expect(vfxSprites.filter(s => s.key === 'torso:vfx:ghost-amazon').length).toBe(22)
    expect(vfxSprites.filter(s => s.key === 'vfx:boulder-spin').length).toBe(12)
    for (let d = 0; d < 6; d++) {
      expect(vfxSprites.filter(s => s.key === `vfx:death-roman-${d}`).length).toBe(2)
      expect(vfxSprites.filter(s => s.key === `vfx:death-amazon-${d}`).length).toBe(2)
    }
    expect(amzSprites.filter(s => s.key === 'ship:amazon/ferry:ramp').length).toBe(6)
  })
})
