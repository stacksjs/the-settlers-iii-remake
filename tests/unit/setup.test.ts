import { expect, test } from 'bun:test'
import { createMapLaunch, MAX_MAP_SEED, parseMapSeed, readMapFile, validateMapSeed } from '../../resources/game/setup'

test('map setup accepts unsigned seeds and leaves an empty draft random', () => {
  expect(parseMapSeed('')).toBeUndefined()
  expect(parseMapSeed('  ')).toBeUndefined()
  expect(parseMapSeed('0')).toBe(0)
  expect(parseMapSeed(' 0002 ')).toBe(2)
  expect(parseMapSeed('4294967295')).toBe(MAX_MAP_SEED)
  for (const draft of ['-1', '1.5', '1e3', '4294967296', 'Infinity', 'NaN', 'seed']) expect(() => parseMapSeed(draft)).toThrow('Map seed must be a whole number')
  for (const seed of [-1, 0.5, MAX_MAP_SEED + 1, NaN, Infinity]) expect(() => validateMapSeed(seed)).toThrow('Map seed must be a whole number')
})

test('a cancelled or superseded map read never returns bytes for adoption', async () => {
  const launch = createMapLaunch()
  for (const supersede of [false, true]) {
    const read = Promise.withResolvers<ArrayBuffer>()
    const file = { size: 1, arrayBuffer: () => read.promise }
    const pending = readMapFile(file, launch.begin())
    if (supersede) launch.begin()
    else launch.cancel()
    read.resolve(new ArrayBuffer(1))
    expect(await pending).toBeNull()
  }
  let reads = 0
  const oversized = { size: 16 * 1024 * 1024 + 1, arrayBuffer: async () => { reads++; return new ArrayBuffer(1) } }
  await expect(readMapFile(oversized, launch.begin())).rejects.toThrow('16 MiB')
  expect(reads).toBe(0)
  expect(await readMapFile({ ...oversized, size: 1 }, launch.begin())).toEqual(new Uint8Array(1))
})
