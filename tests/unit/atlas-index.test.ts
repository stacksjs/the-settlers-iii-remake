import { expect, test } from 'bun:test'
import { resolve } from 'node:path'
import type { AtlasFrame } from '../../resources/game/assets'
import { indexAtlasFrames } from '../../resources/game/assets'

const root = resolve(import.meta.dir, '../../public/assets/settlers-original')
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
