import { sha256 } from '@stacksjs/ts-game-engine/simulation/hash'

// Only this exact inventory is supported. All positions refer to local ZIP
// headers in docs/fidelity/amazons-demo-inventory.json's inspected archive.
export const DEMO_FILE = {
  path: 's3a_demo_us.exe', bytes: 50875904, sha256: 'ac87c418101aadeb2338f04ecc79a56bf816ce1c6c7adc40bb7dc435ca4e7f65',
}
export const DEMO_MAPS = [
  { id: 'single', path: 'Map/SINGLE/demo.map', header: 50537085, packed: 228399, bytes: 1346328, sha256: 'f07da93f2ff9c33ca2ff706259dc82f03a4353d4d14cb2a3e758b49aa2e8eeb1' },
  { id: 'multi', path: 'Map/MULTI/Demo.map', header: 50006431, packed: 530565, bytes: 2597888, sha256: 'aa0ce0c87b172657bbd8fdb627b23d6f1884900bd01caaad7af8a9724689fe08' },
  { id: 'tutorial', path: 'Map/TUTORIAL/T1.MAP', header: 50765576, packed: 104661, bytes: 535420, sha256: '395575b4f5d97e3d521003d18c3c574ad2b97ac22b17c4f7bd7efb63ed42be98' },
] as const

export type DemoMapId = typeof DEMO_MAPS[number]['id']
export type DemoMaps = Record<DemoMapId, Uint8Array>

async function digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (!globalThis.crypto?.subtle) return sha256(bytes)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('')
}

// Check again on device reads. Never retain an archive, executable or
// unrelated data from an earlier record alongside the three map buffers.
export async function verifyDemoMaps(record: unknown): Promise<DemoMaps> {
  const maps = {} as DemoMaps
  for (const { id, bytes, sha256: expected } of DEMO_MAPS) {
    const data = (record as Partial<DemoMaps> | null)?.[id]
    if (!(data instanceof Uint8Array) || data.byteLength !== bytes) throw new Error('Invalid demo map.')
    const copy = data.slice()
    if (await digest(copy) !== expected) throw new Error('Invalid demo map.')
    maps[id] = copy
  }
  return maps
}

export async function readDemoArchive(file: Pick<File, 'size' | 'arrayBuffer'>, signal: AbortSignal): Promise<DemoMaps> {
  signal.throwIfAborted()
  if (file.size !== DEMO_FILE.bytes) throw new Error('Wrong demo size.')
  const archive = await file.arrayBuffer()
  signal.throwIfAborted()
  if (archive.byteLength !== DEMO_FILE.bytes || await digest(new Uint8Array(archive)) !== DEMO_FILE.sha256)
    throw new Error('Unknown demo archive.')
  const maps = {} as DemoMaps
  for (const map of DEMO_MAPS) {
    signal.throwIfAborted()
    // The verified entries have ASCII names, no extra field and raw DEFLATE data.
    const start = map.header + 30 + map.path.length
    const data = new Blob([archive.slice(start, start + map.packed)])
    const stream = data.stream().pipeThrough(new DecompressionStream('deflate-raw'), { signal })
    maps[map.id] = new Uint8Array(await new Response(stream).arrayBuffer())
  }
  const checked = await verifyDemoMaps(maps)
  signal.throwIfAborted()
  return checked
}
