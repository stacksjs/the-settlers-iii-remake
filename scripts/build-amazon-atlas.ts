/**
 * Extracts original 1998 Amazon rank-2/3 soldiers, all 9 Amazon combat strike
 * animations (DAT 42), all 9 Amazon civilian specialists (walking + working, DAT 41),
 * and the 22 remaining Amazon carried-goods cycles (DAT 40) from the cached
 * Amazons demo DAT archives into a dedicated lazy-loaded lossless WebP overlay atlas:
 *   - public/images/atlas/amazon-extras.webp
 *   - public/images/atlas/amazon-extras-index.packed.json
 *
 * Loaded on demand by @stacksjs/ts-game-engine/rendering/assets only when a match includes an Amazon
 * civilization, so non-Amazon sessions pay zero bandwidth and zero GPU memory.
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

interface SequenceSpec {
  key: string
  file: number
  gold: number
  select: 'all' | 'walk-72' | number[]
  playerColored: boolean
}

// 13-frame-per-direction Amazon farmer walking (offset 1..12 per direction per movables-AMAZON.txt).
const AMAZON_FARMER_WALK = Array.from({ length: 72 }, (_, i) => Math.floor(i / 12) * 13 + 1 + (i % 12))
// Amazon bowman strike has 24 frames per direction (144 total); sample every 2nd frame (12/dir) to stay compact while smooth.
const AMAZON_BOW_STRIKE = Array.from({ length: 72 }, (_, i) => Math.floor(i / 12) * 24 + (i % 12) * 2)

const SPECS: readonly SequenceSpec[] = [
  // Amazon Rank 2 & Rank 3 Soldiers (Rank 1 lives in the main atlas)
  { key: 'amazon/soldier:swordsman-2', file: 42, gold: 9, select: 'walk-72', playerColored: true },
  { key: 'amazon/soldier:swordsman-3', file: 42, gold: 8, select: 'walk-72', playerColored: true },
  { key: 'amazon/soldier:pikeman-2', file: 42, gold: 15, select: 'walk-72', playerColored: true },
  { key: 'amazon/soldier:pikeman-3', file: 42, gold: 14, select: 'walk-72', playerColored: true },
  { key: 'amazon/soldier:bowman-2', file: 42, gold: 21, select: 'walk-72', playerColored: true },
  { key: 'amazon/soldier:bowman-3', file: 42, gold: 20, select: 'walk-72', playerColored: true },
  // All 9 Amazon combat strike / bow-shot animations
  { key: 'amazon/strike:swordsman-1', file: 42, gold: 10, select: 'walk-72', playerColored: true },
  { key: 'amazon/strike:swordsman-2', file: 42, gold: 11, select: 'walk-72', playerColored: true },
  { key: 'amazon/strike:swordsman-3', file: 42, gold: 12, select: 'walk-72', playerColored: true },
  { key: 'amazon/strike:pikeman-1', file: 42, gold: 16, select: 'walk-72', playerColored: true },
  { key: 'amazon/strike:pikeman-2', file: 42, gold: 17, select: 'walk-72', playerColored: true },
  { key: 'amazon/strike:pikeman-3', file: 42, gold: 18, select: 'walk-72', playerColored: true },
  { key: 'amazon/strike:bowman-1', file: 42, gold: 22, select: AMAZON_BOW_STRIKE, playerColored: true },
  { key: 'amazon/strike:bowman-2', file: 42, gold: 23, select: AMAZON_BOW_STRIKE, playerColored: true },
  { key: 'amazon/strike:bowman-3', file: 42, gold: 24, select: AMAZON_BOW_STRIKE, playerColored: true },
  // 9 Amazon civilian specialists (walking + working animations, DAT 41)
  { key: 'amazon/specialist:digger', file: 41, gold: 13, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:digger:work', file: 41, gold: 213, select: 'all', playerColored: true },
  { key: 'amazon/specialist:builder', file: 41, gold: 21, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:builder:work', file: 41, gold: 22, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:stonecutter', file: 41, gold: 24, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:stonecutter:work', file: 41, gold: 25, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:woodcutter', file: 41, gold: 29, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:woodcutter:work', file: 41, gold: 30, select: 'all', playerColored: true },
  { key: 'amazon/specialist:forester', file: 41, gold: 34, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:forester:work', file: 41, gold: 36, select: 'all', playerColored: true },
  { key: 'amazon/specialist:farmer', file: 41, gold: 96, select: AMAZON_FARMER_WALK, playerColored: true },
  { key: 'amazon/specialist:farmer:work', file: 41, gold: 105, select: 'all', playerColored: true },
  { key: 'amazon/specialist:fisher', file: 41, gold: 106, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:fisher:work', file: 41, gold: 107, select: 'all', playerColored: true },
  { key: 'amazon/specialist:pioneer', file: 41, gold: 211, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:pioneer:work', file: 41, gold: 212, select: 'all', playerColored: true },
  { key: 'amazon/specialist:thief', file: 41, gold: 344, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:thief:work', file: 41, gold: 343, select: 'walk-72', playerColored: true },
  // Amazon civilization-unique & craft specialists (DAT 41)
  { key: 'amazon/specialist:alchemist', file: 41, gold: 240, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:alchemist:work', file: 41, gold: 245, select: 'all', playerColored: true },
  { key: 'amazon/specialist:beekeeper', file: 41, gold: 290, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:beekeeper:work', file: 41, gold: 297, select: 'all', playerColored: true },
  { key: 'amazon/specialist:mead-brewer', file: 41, gold: 316, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:mead-brewer:work', file: 41, gold: 319, select: 'all', playerColored: true },
  { key: 'amazon/specialist:miner', file: 41, gold: 61, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:miner:work', file: 41, gold: 209, select: Array.from({ length: 12 }, (_, i) => i * 2), playerColored: true },
  { key: 'amazon/specialist:melter', file: 41, gold: 71, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:melter:work', file: 41, gold: 74, select: Array.from({ length: 12 }, (_, i) => i * 6), playerColored: true },
  { key: 'amazon/specialist:miller', file: 41, gold: 75, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:baker', file: 41, gold: 140, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:baker:work', file: 41, gold: 134, select: 'all', playerColored: true },
  { key: 'amazon/specialist:waterworker', file: 41, gold: 166, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:waterworker:work', file: 41, gold: 163, select: 'all', playerColored: true },
  { key: 'amazon/specialist:pig-farmer', file: 41, gold: 149, select: 'walk-72', playerColored: true },
  { key: 'amazon/specialist:pig-farmer:work', file: 41, gold: 152, select: 'all', playerColored: true },
  { key: 'amazon/specialist:sawyer:work', file: 41, gold: 20, select: 'all', playerColored: true },
  { key: 'amazon/specialist:smith:work', file: 41, gold: 48, select: 'all', playerColored: true },
  { key: 'amazon/specialist:butcher:work', file: 41, gold: 85, select: 'all', playerColored: true },
  { key: 'amazon/specialist:healer:work', file: 41, gold: 195, select: Array.from({ length: 12 }, (_, i) => i * 6), playerColored: true },
  { key: 'amazon/specialist:geologist:work', file: 41, gold: 39, select: 'all', playerColored: true },
  { key: 'amazon/specialist:priest:cast', file: 41, gold: 203, select: 'all', playerColored: true },
  // Authentic 1998 Amazon ships (DAT 46: 6 directions each for Ferry & Cargo Ship + player-colored sails, hulls & ferry boarding ramp)
  { key: 'ship:amazon/ferry', file: 46, gold: 7, select: 'all', playerColored: false },
  { key: 'ship:amazon/cargo', file: 46, gold: 3, select: 'all', playerColored: false },
  { key: 'ship:amazon/ferry:sail', file: 46, gold: 9, select: 'all', playerColored: true },
  { key: 'ship:amazon/cargo:sail', file: 46, gold: 8, select: 'all', playerColored: true },
  { key: 'ship:amazon/ferry:hull', file: 46, gold: 4, select: 'all', playerColored: false },
  { key: 'ship:amazon/cargo:hull', file: 46, gold: 0, select: 'all', playerColored: false },
  { key: 'ship:amazon/cargo:structures', file: 46, gold: 2, select: 'all', playerColored: false },
  { key: 'ship:amazon/ferry:ramp', file: 46, gold: 6, select: 'all', playerColored: false },
  // Authentic 1998 6-direction Amazon War Gong chassis (DAT 42:0) & 6-direction strike animations (DAT 42:1..6)
  { key: 'siege:war-gong', file: 42, gold: 0, select: [0, 12, 24, 36, 48, 60], playerColored: false },
  { key: 'siege:war-gong:fire-0', file: 42, gold: 1, select: [0, 5, 10, 15, 20, 25, 30, 35], playerColored: false },
  { key: 'siege:war-gong:fire-1', file: 42, gold: 2, select: [0, 5, 10, 15, 20, 25, 30, 35], playerColored: false },
  { key: 'siege:war-gong:fire-2', file: 42, gold: 3, select: [0, 5, 10, 15, 20, 25, 30, 35], playerColored: false },
  { key: 'siege:war-gong:fire-3', file: 42, gold: 4, select: [0, 5, 10, 15, 20, 25, 30, 35], playerColored: false },
  { key: 'siege:war-gong:fire-4', file: 42, gold: 5, select: [0, 5, 10, 15, 20, 25, 30, 35], playerColored: false },
  { key: 'siege:war-gong:fire-5', file: 42, gold: 6, select: [0, 5, 10, 15, 20, 25, 30, 35], playerColored: false },
  // Remaining 22 Amazon carried-goods sequences (DAT 40; plank/stone/log/mead/honey live in main atlas)
  { key: 'amazon/carry:bread', file: 40, gold: 5, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:coal', file: 40, gold: 6, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:goldore', file: 40, gold: 7, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:ironore', file: 40, gold: 8, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:fish', file: 40, gold: 9, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:meat', file: 40, gold: 10, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:grain', file: 40, gold: 11, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:flour', file: 40, gold: 12, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:iron', file: 40, gold: 13, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:gold', file: 40, gold: 14, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:water', file: 40, gold: 15, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:hammer', file: 40, gold: 16, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:pickaxe', file: 40, gold: 17, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:fishingrod', file: 40, gold: 18, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:scythe', file: 40, gold: 19, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:saw', file: 40, gold: 20, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:shovel', file: 40, gold: 21, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:bow', file: 40, gold: 22, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:spear', file: 40, gold: 23, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:sword', file: 40, gold: 24, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:axe', file: 40, gold: 35, select: 'walk-72', playerColored: true },
  { key: 'amazon/carry:pig', file: 40, gold: 3, select: 'walk-72', playerColored: true },
  // Iconic 1998 Amazon idle carrier animations: sighing (DAT 40:36) & pebble-kicking (DAT 40:42)
  { key: 'amazon/carrier:idle-sigh', file: 40, gold: 36, select: 'all', playerColored: true },
  { key: 'amazon/carrier:idle-kick', file: 40, gold: 42, select: 'all', playerColored: true },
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
  const indices = spec.select === 'all'
    ? starts.map((_, i) => i)
    : spec.select === 'walk-72'
      ? Array.from({ length: Math.min(72, starts.length) }, (_, i) => i)
      : spec.select.filter(i => i < starts.length)
  const isCarryWalk = spec.key.includes('/carry:') && spec.select === 'walk-72'
  let frame = 0
  for (const rawSrcFrame of indices) {
    const stepInDir = rawSrcFrame % 12
    const srcFrame = isCarryWalk && stepInDir > 0 && (stepInDir & 1) === 0 ? rawSrcFrame - 1 : rawSrcFrame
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
  const shadowGold = shadowSequence(entry.file, entry.gold)
  if (shadowGold !== null) {
    const shadowActual = mappings[entry.file]?.settlersMapping?.[shadowGold] ?? shadowGold
    if (shadowActual >= 0 && reader.layerSequence(shadowActual, 0x5982) !== null) {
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
const tmpPng = resolve(outDir, '.amazon-extras.tmp.png')
const outWebp = resolve(outDir, 'amazon-extras.webp')
await Bun.write(tmpPng, png.sync.write({ width, height, data: pixels }))
const enc = Bun.spawnSync(['cwebp', '-quiet', '-lossless', '-z', '9', tmpPng, '-o', outWebp], { stdout: 'inherit', stderr: 'inherit' })
await rm(tmpPng, { force: true })
if (enc.exitCode !== 0) throw new Error('cwebp lossless encoding failed for amazon-extras.webp')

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

const outIndex = resolve(outDir, 'amazon-extras-index.packed.json')
await Bun.write(outIndex, JSON.stringify({
  version: 1,
  format: 'columnar-v1',
  atlas: 'amazon-extras.webp',
  width,
  height,
  groups,
}))

const webpBytes = (await Bun.file(outWebp).arrayBuffer()).byteLength
const idxBytes = (await Bun.file(outIndex).arrayBuffer()).byteLength
console.log(`Built amazon-extras overlay atlas: ${entries.length} frames (${uniqueSprites.length} unique packed, ${byKey.size} groups), ${width}x${height} -> amazon-extras.webp ${(webpBytes / 1024).toFixed(1)} KB, amazon-extras-index.packed.json ${(idxBytes / 1024).toFixed(1)} KB`)
