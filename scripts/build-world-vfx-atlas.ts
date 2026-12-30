/**
 * Extracts original 1998 Settlers III world-life & VFX sprite sequences from
 * the cached Amazons demo DAT archives into a compact secondary lossless WebP
 * overlay atlas:
 *   - public/images/atlas/world-vfx.webp
 *   - public/images/atlas/world-vfx-index.packed.json
 *
 * Includes:
 *   - Roman Catapult (DAT 12 seq 0: 6-direction chassis)
 *   - Original 17-frame tree-felling sequences for all 7 tree species (DAT 01)
 *   - Animated farm pigs (DAT 06:0) & jumping fish (DAT 06:7) & Amazon beehives (DAT 06:8..14)
 *   - Original ocean waves (DAT 01:26), chimney smoke (DAT 13:42), building fire (DAT 13:43)
 *   - Rising settler ghost (DAT 12:27)
 *   - Animated Roman & Amazon windmill sails (DAT 13:15 & DAT 43:20)
 */
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { png } from '@stacksjs/ts-png'
import { S3Dat, type Sprite } from './lib/s3-dat'
import { packSprites } from './lib/atlas-layout'

const root = resolve(import.meta.dir, '..')
const demoGfx = resolve(root, 'storage/reference/demo/Gfx')
const outDir = resolve(root, 'public/images/atlas')
const revision = '6ad8c4230a4aa4cd21840f8cb59a38344e41c3e0'

const mappingPath = 'jsettlers.graphics/src/main/resources/jsettlers/graphics/image/reader/versions/amazon_demo.json'
const localMap = Bun.spawnSync(['git', '-C', resolve(root, 'storage/reference/settlers-remake'), '--no-lazy-fetch', 'cat-file', 'blob', `${revision}:${mappingPath}`])
if (localMap.exitCode !== 0) throw new Error('Cached JSettlers reference repo missing at storage/reference/settlers-remake')
const mappings = JSON.parse(new TextDecoder().decode(localMap.stdout)).datFileMappings as ({ settlersMapping?: number[] } | null)[]

const names = await readdir(demoGfx)
const dats = new Map<number, S3Dat>()
async function getDat(file: number): Promise<S3Dat> {
  let reader = dats.get(file)
  if (!reader) {
    const found = names.find(n => n.toLowerCase() === `siedler3_${String(file).padStart(2, '0')}.f8007e01f.dat`)
    if (!found) throw new Error(`Missing demo DAT file ${file}`)
    reader = new S3Dat(await readFile(resolve(demoGfx, found)))
    dats.set(file, reader)
  }
  return reader
}

interface RawEntry {
  key: string
  frame: number
  sprite: Sprite
}

const SPECS: readonly { key: string, file: number, gold: number, select: 'all' | number[] }[] = [
  // Roman Catapult chassis (6 directions, DAT 12 seq 0)
  { key: 'siege:catapult', file: 12, gold: 0, select: 'all' },
  // Rising fallen-settler ghost (DAT 12 seq 27)
  { key: 'vfx:ghost', file: 12, gold: 27, select: 'all' },
  // Original animated chimney smoke & building flames (DAT 13 seq 42 & 43)
  { key: 'vfx:smoke', file: 13, gold: 42, select: 'all' },
  { key: 'vfx:fire', file: 13, gold: 43, select: 'all' },
  // Original animated Roman & Amazon windmill sails (DAT 13:15 & DAT 43:20)
  { key: 'vfx:mill-roman', file: 13, gold: 15, select: 'all' },
  { key: 'vfx:mill-amazon', file: 43, gold: 20, select: 'all' },
  // Original living animals & water waves (DAT 06 & DAT 01)
  { key: 'vfx:pig', file: 6, gold: 0, select: Array.from({ length: 24 }, (_, i) => i * 3) },
  { key: 'vfx:fish', file: 6, gold: 7, select: Array.from({ length: 20 }, (_, i) => i * 3) },
  { key: 'vfx:hive', file: 6, gold: 14, select: 'all' },
  { key: 'vfx:wave', file: 1, gold: 26, select: Array.from({ length: 16 }, (_, i) => i * 2) },
  // Original 1998 tree-felling animations for all 7 tree species (frames 1..end of each DAT 01 sequence)
  { key: 'tree-fall-0', file: 1, gold: 1, select: 'all' },
  { key: 'tree-fall-1', file: 1, gold: 2, select: 'all' },
  { key: 'tree-fall-2', file: 1, gold: 4, select: 'all' },
  { key: 'tree-fall-3', file: 1, gold: 7, select: 'all' },
  { key: 'tree-fall-4', file: 1, gold: 8, select: 'all' },
  { key: 'tree-fall-5', file: 1, gold: 16, select: 'all' },
  { key: 'tree-fall-6', file: 1, gold: 17, select: 'all' },
]

const entries: RawEntry[] = []
for (const spec of SPECS) {
  const reader = await getDat(spec.file)
  const actual = mappings[spec.file]?.settlersMapping?.[spec.gold] ?? spec.gold
  if (actual < 0) continue
  let starts: number[]
  try { starts = reader.frames(actual) }
  catch { continue }
  if (!starts.length) continue
  const indices = spec.select === 'all' ? starts.map((_, i) => i) : spec.select.filter(i => i < starts.length)
  let frame = 0
  for (const srcFrame of indices) {
    const at = starts[srcFrame]
    if (at === undefined) continue
    const sprite = reader.decode(at)
    if (!sprite.width || !sprite.height) continue
    entries.push({ key: spec.key, frame: frame++, sprite })
  }
}

const { width, height, positions, pixels } = packSprites(entries.map(e => e.sprite))
await mkdir(outDir, { recursive: true })
const tmpPng = resolve(outDir, '.world-vfx.tmp.png')
const outWebp = resolve(outDir, 'world-vfx.webp')
await Bun.write(tmpPng, png.sync.write({ width, height, data: pixels }))
const enc = Bun.spawnSync(['cwebp', '-quiet', '-lossless', '-m', '6', tmpPng, '-o', outWebp], { stdout: 'inherit', stderr: 'inherit' })
await rm(tmpPng, { force: true })
if (enc.exitCode !== 0) throw new Error('cwebp lossless encoding failed for world-vfx.webp')

const byKey = new Map<string, { entry: RawEntry, x: number, y: number }[]>()
for (let i = 0; i < entries.length; i++) {
  const entry = entries[i]!
  const pos = positions[i]!
  let list = byKey.get(entry.key)
  if (!list) { list = []; byKey.set(entry.key, list) }
  list.push({ entry, x: pos.x, y: pos.y })
}

const groups: (string | number)[][] = []
for (const [key, list] of byKey) {
  list.sort((a, b) => a.entry.frame - b.entry.frame)
  const row: (string | number)[] = [key, 0]
  for (const item of list) {
    const s = item.entry.sprite
    row.push(item.x, item.y, s.width, s.height, s.offsetX, s.offsetY)
  }
  groups.push(row)
}

const outIndex = resolve(outDir, 'world-vfx-index.packed.json')
await Bun.write(outIndex, JSON.stringify({
  version: 1,
  format: 'columnar-v1',
  atlas: 'world-vfx.webp',
  width,
  height,
  groups,
}))

const webpBytes = (await Bun.file(outWebp).arrayBuffer()).byteLength
const idxBytes = (await Bun.file(outIndex).arrayBuffer()).byteLength
console.log(`Built world-vfx overlay atlas: ${entries.length} frames (${byKey.size} groups), ${width}x${height} -> world-vfx.webp ${(webpBytes / 1024).toFixed(1)} KB, world-vfx-index.packed.json ${(idxBytes / 1024).toFixed(1)} KB`)
