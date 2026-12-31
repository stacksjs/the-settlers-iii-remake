/**
 * Extracts real 1998 original Settlers III civilian specialists (walking + working
 * animations with grayscale player-colored torsos and alpha-136 shadows), animated
 * 6-direction pack donkeys (DAT 06), and Amazon ships (DAT 46) from the cached
 * Amazons demo DAT archives into a compact secondary lossless WebP overlay atlas:
 *   - public/images/atlas/specialists.webp
 *   - public/images/atlas/specialists-index.packed.json
 *
 * Kept separate from manifest.json's pinned main atlas so `bun run assets:verify`
 * remains 100% immutable while the runtime gets authentic 1998 specialist/donkey/ship art.
 */
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { png } from '@stacksjs/ts-png'
import { S3Dat, type Sprite } from './lib/s3-dat'
import { packSprites } from './lib/atlas-layout'
import { shadowSequence } from '@stacksjs/ts-game-engine/rendering/shadow-images'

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
  file: number
  gold: number
  actual: number
  srcFrame: number
  sprite: Sprite
  torso?: string | null
  shadow?: string | null
  playerColored: boolean
}

const entries: RawEntry[] = []

interface SequenceSpec {
  key: string
  file: number
  gold: number
  /** Frame selection: 'all', or 'walk-72' (12 frames per 6 directions), or explicit indices. */
  select: 'all' | 'walk-72' | number[]
  playerColored: boolean
}

const SPECS: readonly SequenceSpec[] = [
  // 9 original 1998 Roman civilian specialists (walking + working animations, DAT 11)
  { key: 'specialist:digger', file: 11, gold: 13, select: 'walk-72', playerColored: true },
  { key: 'specialist:digger:work', file: 11, gold: 206, select: 'all', playerColored: true },
  { key: 'specialist:builder', file: 11, gold: 21, select: 'walk-72', playerColored: true },
  { key: 'specialist:builder:work', file: 11, gold: 22, select: 'all', playerColored: true },
  { key: 'specialist:stonecutter', file: 11, gold: 24, select: 'walk-72', playerColored: true },
  { key: 'specialist:stonecutter:work', file: 11, gold: 25, select: 'all', playerColored: true },
  { key: 'specialist:woodcutter', file: 11, gold: 29, select: 'walk-72', playerColored: true },
  { key: 'specialist:woodcutter:work', file: 11, gold: 30, select: 'all', playerColored: true },
  { key: 'specialist:forester', file: 11, gold: 34, select: 'walk-72', playerColored: true },
  { key: 'specialist:forester:work', file: 11, gold: 36, select: 'all', playerColored: true },
  // Farmer walking sequence 11:90 has 13 frames per direction (78 total); sample first 12 per direction for uniform 72-frame stride.
  { key: 'specialist:farmer', file: 11, gold: 90, select: Array.from({ length: 72 }, (_, i) => Math.floor(i / 12) * 13 + (i % 12)), playerColored: true },
  { key: 'specialist:farmer:work', file: 11, gold: 99, select: 'all', playerColored: true },
  { key: 'specialist:fisher', file: 11, gold: 100, select: 'walk-72', playerColored: true },
  { key: 'specialist:fisher:work', file: 11, gold: 101, select: 'all', playerColored: true },
  { key: 'specialist:pioneer', file: 11, gold: 204, select: 'walk-72', playerColored: true },
  { key: 'specialist:pioneer:work', file: 11, gold: 205, select: 'all', playerColored: true },
  { key: 'specialist:thief', file: 11, gold: 232, select: 'walk-72', playerColored: true },
  { key: 'specialist:thief:work', file: 11, gold: 231, select: 'walk-72', playerColored: true },
  // Additional authentic 1998 Roman indoor/craft & outdoor specialists (DAT 11)
  { key: 'specialist:sawyer', file: 11, gold: 19, select: 'walk-72', playerColored: true },
  { key: 'specialist:sawyer:work', file: 11, gold: 20, select: 'all', playerColored: true },
  { key: 'specialist:smith', file: 11, gold: 40, select: 'walk-72', playerColored: true },
  { key: 'specialist:smith:work', file: 11, gold: 47, select: 'all', playerColored: true },
  { key: 'specialist:miner', file: 11, gold: 55, select: 'walk-72', playerColored: true },
  { key: 'specialist:miner:work', file: 11, gold: 202, select: 'all', playerColored: true },
  { key: 'specialist:melter', file: 11, gold: 65, select: 'walk-72', playerColored: true },
  { key: 'specialist:melter:work', file: 11, gold: 68, select: Array.from({ length: 12 }, (_, i) => i * 6), playerColored: true },
  { key: 'specialist:miller', file: 11, gold: 69, select: 'walk-72', playerColored: true },
  { key: 'specialist:butcher', file: 11, gold: 78, select: 'walk-72', playerColored: true },
  { key: 'specialist:butcher:work', file: 11, gold: 79, select: 'all', playerColored: true },
  { key: 'specialist:baker', file: 11, gold: 134, select: 'walk-72', playerColored: true },
  { key: 'specialist:baker:work', file: 11, gold: 128, select: 'all', playerColored: true },
  { key: 'specialist:pig-farmer', file: 11, gold: 143, select: 'walk-72', playerColored: true },
  { key: 'specialist:pig-farmer:work', file: 11, gold: 146, select: 'all', playerColored: true },
  { key: 'specialist:waterworker', file: 11, gold: 159, select: 'walk-72', playerColored: true },
  { key: 'specialist:waterworker:work', file: 11, gold: 156, select: 'all', playerColored: true },
  { key: 'specialist:winegrower:work', file: 11, gold: 170, select: 'all', playerColored: true },
  { key: 'specialist:charcoal', file: 11, gold: 181, select: 'walk-72', playerColored: true },
  { key: 'specialist:charcoal:work', file: 11, gold: 179, select: Array.from({ length: 12 }, (_, i) => i * 6), playerColored: true },
  { key: 'specialist:healer', file: 11, gold: 188, select: 'walk-72', playerColored: true },
  { key: 'specialist:healer:work', file: 11, gold: 189, select: 'all', playerColored: true },
  { key: 'specialist:priest:cast', file: 11, gold: 196, select: 'all', playerColored: true },
  // Iconic 1998 Roman idle carrier animations: hands-behind-back sigh (DAT 10:36) & pebble-kicking (DAT 10:42)
  { key: 'carrier:idle-sigh', file: 10, gold: 36, select: 'all', playerColored: true },
  { key: 'carrier:idle-kick', file: 10, gold: 42, select: 'all', playerColored: true },
  // Original 1998 6-direction animated Pack Donkeys (DAT 06: 12 walk frames × 6 dirs)
  { key: 'donkey', file: 6, gold: 17, select: 'walk-72', playerColored: true },
  { key: 'donkey:loaded', file: 6, gold: 15, select: 'walk-72', playerColored: true },
]

const INDOOR_WALK_KEYS = new Set([
  'specialist:sawyer', 'specialist:smith', 'specialist:miner', 'specialist:melter',
  'specialist:miller', 'specialist:butcher', 'specialist:baker', 'specialist:pig-farmer',
  'specialist:waterworker', 'specialist:charcoal', 'specialist:healer',
])

for (const spec of SPECS) {
  const reader = await getDat(spec.file)
  const actual = mappings[spec.file]?.settlersMapping?.[spec.gold] ?? spec.gold
  if (actual < 0) throw new Error(`Absent demo sequence for ${spec.key} (${spec.file}:${spec.gold})`)
  const starts = reader.frames(actual)
  const indices = spec.select === 'all'
    ? starts.map((_, i) => i)
    : spec.select === 'walk-72'
      ? Array.from({ length: Math.min(72, starts.length) }, (_, i) => i)
      : spec.select
  const decimateIndoor = INDOOR_WALK_KEYS.has(spec.key) && spec.select === 'walk-72'
  let frame = 0
  for (const rawSrcFrame of indices) {
    const stepInDir = rawSrcFrame % 12
    const srcFrame = decimateIndoor && stepInDir > 0 && (stepInDir & 1) === 0 ? rawSrcFrame - 1 : rawSrcFrame
    const at = starts[srcFrame]
    if (at === undefined) continue
    entries.push({
      key: spec.key,
      frame: frame++,
      file: spec.file,
      gold: spec.gold,
      actual,
      srcFrame,
      sprite: reader.decode(at),
      playerColored: spec.playerColored,
    })
  }
}

// Attach original grayscale clothing masks (0x3112) & original shadows (0x5982).
const extras: RawEntry[] = []
for (const entry of entries) {
  if (!entry.playerColored) continue
  const reader = await getDat(entry.file)
  entry.torso = null
  if (reader.has(entry.actual, 0x3112)) {
    const at = reader.frames(entry.actual, 0x3112)[entry.srcFrame]
    if (at !== undefined) {
      entry.torso = `torso:${entry.key}`
      extras.push({
        key: entry.torso,
        frame: entry.frame,
        file: entry.file,
        gold: entry.gold,
        actual: entry.actual,
        srcFrame: entry.srcFrame,
        sprite: reader.decode(at, 'torso'),
        playerColored: false,
      })
    }
  }
  entry.shadow = null
  // In DAT 06, the four 78-frame donkey shadows occupy physical shadow indices 0..3
  // (layerSequence indices 7..10), corresponding to body sequences 15..18 (-8 offset).
  const shadowGold = entry.file === 6 ? entry.gold - 8 : shadowSequence(entry.file, entry.gold)
  if (shadowGold !== null) {
    const shadowActual = mappings[entry.file]?.settlersMapping?.[shadowGold] ?? shadowGold
    if (reader.layerSequence(shadowActual, 0x5982) !== null) {
      const at = reader.frames(shadowActual, 0x5982)[entry.srcFrame]
      if (at !== undefined) {
        entry.shadow = `shadow:${entry.key}`
        extras.push({
          key: entry.shadow,
          frame: entry.frame,
          file: entry.file,
          gold: shadowGold,
          actual: shadowActual,
          srcFrame: entry.srcFrame,
          sprite: reader.decode(at, 'shadow'),
          playerColored: false,
        })
      }
    }
  }
}
entries.push(...extras)

const uniqueMap = new Map<string, number>()
const uniqueSprites: RawEntry['sprite'][] = []
const entryToUnique: number[] = new Array(entries.length)
for (let i = 0; i < entries.length; i++) {
  const e = entries[i]!
  const layerTag = e.key.startsWith('torso:') ? 't' : e.key.startsWith('shadow:') ? 's' : 'b'
  const sig = `${e.file}:${e.actual}:${layerTag}:${e.srcFrame}`
  let uIdx = uniqueMap.get(sig)
  if (uIdx === undefined) {
    uIdx = uniqueSprites.length
    uniqueMap.set(sig, uIdx)
    uniqueSprites.push(e.sprite)
  }
  entryToUnique[i] = uIdx
}

const { width, height, positions, pixels } = packSprites(uniqueSprites)
await mkdir(outDir, { recursive: true })
const tmpPng = resolve(outDir, '.specialists.tmp.png')
const outWebp = resolve(outDir, 'specialists.webp')
await Bun.write(tmpPng, png.sync.write({ width, height, data: pixels }))
const enc = Bun.spawnSync(['cwebp', '-quiet', '-lossless', '-z', '6', tmpPng, '-o', outWebp], { stdout: 'inherit', stderr: 'inherit' })
await rm(tmpPng, { force: true })
if (enc.exitCode !== 0) throw new Error('cwebp lossless encoding failed for specialists.webp')

// Pack into the exact columnar-v1 format consumed by unpackPackedAtlasIndex() in @stacksjs/ts-game-engine/rendering/assets.
const byKey = new Map<string, { entry: RawEntry, x: number, y: number }[]>()
for (let i = 0; i < entries.length; i++) {
  const entry = entries[i]!
  const pos = positions[entryToUnique[i]!]!
  let list = byKey.get(entry.key)
  if (!list) { list = []; byKey.set(entry.key, list) }
  list.push({ entry, x: pos.x, y: pos.y })
}

const groups: (string | number)[][] = []
for (const [key, list] of byKey) {
  list.sort((a, b) => a.entry.frame - b.entry.frame)
  const flagsOf = (e: RawEntry): number => {
    let f = 0
    if (typeof e.torso === 'string') f |= 1
    else if (e.torso === null) f |= 2
    if (typeof e.shadow === 'string') f |= 4
    else if (e.shadow === null) f |= 8
    return f
  }
  const firstFlags = flagsOf(list[0]!.entry)
  const uniform = list.every(item => flagsOf(item.entry) === firstFlags)
  const row: (string | number)[] = [key, uniform ? firstFlags : -1]
  for (const item of list) {
    const s = item.entry.sprite
    row.push(item.x, item.y, s.width, s.height, s.offsetX, s.offsetY)
    if (!uniform) row.push(flagsOf(item.entry))
  }
  groups.push(row)
}

const packed = {
  version: 1,
  format: 'columnar-v1',
  atlas: 'specialists.webp',
  width,
  height,
  groups,
}
const outIndex = resolve(outDir, 'specialists-index.packed.json')
await Bun.write(outIndex, JSON.stringify(packed))

const webpBytes = (await Bun.file(outWebp).arrayBuffer()).byteLength
const idxBytes = (await Bun.file(outIndex).arrayBuffer()).byteLength
console.log(`Built specialists overlay atlas: ${entries.length} frames (${uniqueSprites.length} unique packed, ${byKey.size} groups), ${width}x${height} -> specialists.webp ${(webpBytes / 1024).toFixed(1)} KB, specialists-index.packed.json ${(idxBytes / 1024).toFixed(1)} KB`)
