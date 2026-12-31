import { expect, test } from 'bun:test'
import { resolve } from 'node:path'
import type { AtlasFrame } from '@stacksjs/ts-game-engine/rendering/assets'
import { indexAtlasFrames, unpackPackedAtlasIndex } from '@stacksjs/ts-game-engine/rendering/assets'
import { packAtlasIndex } from '../../scripts/pack-atlas-index'

const root = resolve(import.meta.dir, '../../public/assets/settlers-original')
const packedPath = resolve(import.meta.dir, '../../public/images/atlas/atlas-index.packed.json')
type Manifest = { version: number, atlas: string, width: number, height: number, sprites: AtlasFrame[], playerSlots: unknown }

test('the browser index preserves every frame, layer and player slot without shipping conversion records', async () => {
  const source = Bun.file(resolve(root, 'manifest.json'))
  const index = Bun.file(resolve(root, 'atlas-index.json'))
  const original = await source.json() as Manifest
  const compact = await index.json() as Manifest
  const { atlas, width, height, playerSlots, version } = original
  const sprites = original.sprites.map(({ key, frame, x, y, width, height, offsetX, offsetY, torso, shadow }) =>
    ({ key, frame, x, y, width, height, offsetX, offsetY, torso, shadow }))
  expect(JSON.stringify(compact) === JSON.stringify({ version, atlas, width, height, playerSlots, sprites })).toBe(true)
  expect(index.size).toBeLessThan(source.size / 10)
  expect(indexAtlasFrames(compact.sprites, width, height).size).toBe(indexAtlasFrames(original.sprites, width, height).size)
})

test('columnar packed atlas index matches canonical atlas-index.json losslessly and cuts size by >75%', async () => {
  const indexFile = Bun.file(resolve(root, 'atlas-index.json'))
  const packedFile = Bun.file(packedPath)
  const canonical = await indexFile.json() as Manifest
  const packed = await packedFile.json()
  expect(packed.format).toBe('columnar-v1')
  expect(packedFile.size).toBeLessThan(indexFile.size * 0.25)
  const unpacked = unpackPackedAtlasIndex(packed)
  expect(unpacked.length).toBe(canonical.sprites.length)
  const packedMap = indexAtlasFrames(unpacked, packed.width, packed.height)
  const canonicalMap = indexAtlasFrames(canonical.sprites, canonical.width, canonical.height)
  expect(packedMap.size).toBe(canonicalMap.size)
  for (const [key, expected] of canonicalMap) {
    const actual = packedMap.get(key)
    expect(actual).toBeDefined()
    expect(actual!.length).toBe(expected.length)
    for (let i = 0; i < expected.length; i++) {
      expect(actual![i]).toEqual(expected[i])
    }
  }
  expect(JSON.stringify(packAtlasIndex(canonical))).toBe(await packedFile.text())
})
