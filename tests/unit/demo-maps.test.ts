import { existsSync } from 'node:fs'
import { expect, test } from 'bun:test'
import { createDemoLibrary, type DemoLibraryStatus } from '../../resources/game/demo-library'
import { DEMO_FILE, DEMO_MAPS, readDemoArchive, verifyDemoMaps } from '../../resources/game/demo-maps'
import { prepareUserS3Map } from '../../resources/game/original-map-loader'
import { DEMO_ARCHIVE, DEMO_INVENTORY, loadDemoMaps } from '../../scripts/maps'

test('the map picker accepts exactly the three map records in the inspected archive', async () => {
  const inventory = await Bun.file(DEMO_INVENTORY).json()
  expect(inventory.archive).toEqual(DEMO_FILE)
  const maps = inventory.inspectedFiles.filter((file: { path: string }) => /\.map$/i.test(file.path))
  expect(DEMO_MAPS.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })).sort((a, b) => a.path.localeCompare(b.path))).toEqual(maps)
})

test('rejects unknown files before reading, cancelled imports and invalid remembered maps', async () => {
  let reads = 0
  const controller = new AbortController()
  const file = { size: 1, arrayBuffer: async () => { reads++; return new ArrayBuffer(1) } }
  await expect(readDemoArchive(file, controller.signal)).rejects.toThrow()
  expect(reads).toBe(0)
  controller.abort()
  await expect(readDemoArchive({ ...file, size: DEMO_FILE.bytes }, controller.signal)).rejects.toThrow()
  expect(reads).toBe(0)
  const pending = new AbortController()
  await expect(readDemoArchive({ size: DEMO_FILE.bytes, arrayBuffer: async () => {
    pending.abort(new Error('Setup closed'))
    return new ArrayBuffer(1)
  } }, pending.signal)).rejects.toThrow('Setup closed')
  for (const record of [null, {}, { single: new Uint8Array(1) }, [new Uint8Array(1)]])
    await expect(verifyDemoMaps(record)).rejects.toThrow()
})

test.skipIf(!existsSync(DEMO_ARCHIVE))('browser reader agrees byte for byte with the local inventory and opens all three with the ordinary reviewer', async () => {
  const source = Bun.file(DEMO_ARCHIVE)
  const maps = await readDemoArchive(source, new AbortController().signal)
  const { maps: inspected } = await loadDemoMaps()
  const expected = { single: [448, 2, 'objectives'], multi: [640, 4, 'elimination'], tutorial: [256, 2, 'elimination'] } as const
  const restored = await verifyDemoMaps(structuredClone(maps))
  expect(Object.keys(restored).sort()).toEqual(Object.keys(expected).sort())
  for (const map of DEMO_MAPS) {
    const bytes = restored[map.id]
    expect(bytes.buffer.byteLength).toBe(map.bytes)
    expect(Buffer.compare(bytes, inspected.find(m => m.path === map.path)!.bytes)).toBe(0)
    const review = prepareUserS3Map(bytes, map.path)
    try {
      const details = review.review(0)
      expect([details.size, details.playerCount, details.mode]).toEqual([...expected[map.id]])
    }
    finally { review.dispose() }
    bytes[5] = bytes[5]! ^ 1
    await expect(verifyDemoMaps({ ...maps, [map.id]: bytes })).rejects.toThrow()
  }
  const changed = new Uint8Array(await source.arrayBuffer())
  changed[0] = 0
  await expect(readDemoArchive({ size: changed.length, arrayBuffer: async () => changed.buffer }, new AbortController().signal)).rejects.toThrow()
}, 30000)

test('a damaged library can be removed and an unavailable database does not prevent a fresh import', async () => {
  const statuses: DemoLibraryStatus[] = []
  let unavailable = false
  const library = createDemoLibrary(status => statuses.push(status), async action => {
    if (unavailable) throw new Error('Storage unavailable')
    if (action === 'read') return { tutorial: new Uint8Array(1) }
  })
  await library.restore()
  expect(statuses.at(-1)).toEqual({ busy: false, saved: true, ready: false, problem: 'damaged' })
  expect(() => library.select('tutorial')).toThrow()
  unavailable = true
  await library.remove()
  expect(statuses.at(-1)).toEqual({ busy: false, saved: true, ready: false, problem: 'remove' })
  unavailable = false
  await library.remove()
  expect(statuses.at(-1)).toEqual({ busy: false, saved: false, ready: false, problem: null })
  unavailable = true
  await library.restore()
  expect(statuses.at(-1)?.problem).toBe('storage')
  const controller = new AbortController()
  const file = { size: DEMO_FILE.bytes, arrayBuffer: async () => { controller.abort(); return new ArrayBuffer(1) } }
  await library.open(file, controller.signal)
  expect(statuses.at(-1)).toEqual({ busy: false, saved: false, ready: false, problem: null })
})

test.skipIf(!existsSync(DEMO_ARCHIVE))('only a successful transaction remembers maps and deleting the library cannot damage a reviewed copy', async () => {
  let stored: unknown
  let full = true
  const statuses: DemoLibraryStatus[] = []
  const library = createDemoLibrary(status => statuses.push(status), async (action, maps) => {
    if (action === 'keep') {
      if (full) throw new Error('Full')
      stored = structuredClone(maps)
    }
    if (action === 'remove') stored = undefined
    return stored
  })
  await library.open(Bun.file(DEMO_ARCHIVE), new AbortController().signal)
  expect(stored).toBeUndefined()
  expect(statuses.at(-1)).toEqual({ busy: false, saved: false, ready: true, problem: null })
  await library.keep()
  expect(statuses.at(-1)).toEqual({ busy: false, saved: false, ready: true, problem: 'storage' })
  const selected = library.select('single')
  selected.bytes[0] = selected.bytes[0]! ^ 1
  expect(library.select('single').bytes[0]).not.toBe(selected.bytes[0])
  full = false
  await library.keep()
  expect(statuses.at(-1)).toEqual({ busy: false, saved: true, ready: true, problem: null })
  expect(Object.keys(stored as object).sort()).toEqual(['multi', 'single', 'tutorial'])
  const copy = library.select('single')
  await library.remove()
  expect(stored).toBeUndefined()
  expect(() => library.select('single')).toThrow()
  expect(Bun.SHA256.hash(copy.bytes, 'hex')).toBe(DEMO_MAPS[0].sha256)
}, 30000)
