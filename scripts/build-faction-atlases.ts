/**
 * Builds dedicated lazy-loaded lossless WebP overlay atlases and UI building portraits
 * for the original 1998 Egyptian (DAT 20-23, 36) and Asian (DAT 30-33, 36) civilizations
 * from a local Settlers III Gold / Ultimate Collection Gfx directory
 * (`storage/reference/gog/Gfx`):
 *
 *   - public/images/atlas/egyptian-faction.webp
 *   - public/images/atlas/egyptian-faction-index.packed.json
 *   - public/images/atlas/asian-faction.webp
 *   - public/images/atlas/asian-faction-index.packed.json
 *   - public/images/buildings/egyptian/<type>.webp
 *   - public/images/buildings/asian/<type>.webp
 *
 * Loaded strictly on-demand by @stacksjs/ts-game-engine/rendering/assets only when a match or demo
 * includes an Egyptian or Asian civilization, so Roman-only sessions pay zero
 * bandwidth and zero GPU memory.
 */
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { png } from '@stacksjs/ts-png'
import { ORIGINAL_BUILDINGS } from '../resources/game/original-catalog'
import { shadowSequence } from '@stacksjs/ts-game-engine/rendering/shadow-images'
import { packSprites } from './lib/atlas-layout'
import { S3Dat, type Sprite } from './lib/s3-dat'

const root = resolve(import.meta.dir, '..')
const gogGfx = resolve(root, process.env.S3_GOG_GFX || 'storage/reference/gog/Gfx')
const atlasOutDir = resolve(root, 'public/images/atlas')
const buildingsOutDir = resolve(root, 'public/images/buildings')

const names = await readdir(gogGfx)
const dats = new Map<number, S3Dat>()

async function getDat(file: number): Promise<S3Dat> {
  let reader = dats.get(file)
  if (!reader) {
    const found = names.find(n => n.toLowerCase() === `siedler3_${String(file).padStart(2, '0')}.f8007e01f.dat`)
    if (!found) throw new Error(`Missing GOG DAT file ${file} in ${gogGfx}`)
    reader = new S3Dat(await readFile(resolve(gogGfx, found)))
    dats.set(file, reader)
  }
  return reader
}

interface RawEntry {
  key: string
  frame: number
  file: number
  seq: number
  srcFrame: number
  sprite: Sprite
  torso?: string | null
  shadow?: string | null
  playerColored: boolean
  withShadow?: boolean
}

interface SequenceSpec {
  key: string
  file: number
  seq: number
  select: 'all' | 'walk-72' | number[]
  playerColored: boolean
  withShadow?: boolean
}

// 13-frame-per-direction farmer walk (offset 1..12 per direction per JSettlers movables-*.txt).
const FARMER_WALK_72 = Array.from({ length: 72 }, (_, i) => Math.floor(i / 12) * 13 + 1 + (i % 12))
// 24-frame-per-direction bowman shot (144 total); sample every 2nd frame (12/dir) for compact smooth animation.
const BOW_STRIKE_72 = Array.from({ length: 72 }, (_, i) => Math.floor(i / 12) * 24 + (i % 12) * 2)
// 6-direction siege chassis (36 frames/dir -> 1 crisp idle frame per direction).
const SIEGE_DIRS_6 = [0, 36, 72, 108, 144, 180]

function sampleN(total: number, maxFrames: number): number[] {
  if (total <= maxFrames) return Array.from({ length: total }, (_, i) => i)
  const step = total / maxFrames
  return Array.from({ length: maxFrames }, (_, i) => Math.floor(i * step))
}

const EGYPTIAN_SPECS: readonly SequenceSpec[] = [
  // Base carrier + carried goods (DAT 20)
  { key: 'egyptian/carrier', file: 20, seq: 0, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:plank', file: 20, seq: 1, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:stone', file: 20, seq: 2, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:pig', file: 20, seq: 3, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:log', file: 20, seq: 4, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:bread', file: 20, seq: 5, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:coal', file: 20, seq: 6, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:goldore', file: 20, seq: 7, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:ironore', file: 20, seq: 8, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:fish', file: 20, seq: 9, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:meat', file: 20, seq: 10, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:grain', file: 20, seq: 11, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:flour', file: 20, seq: 12, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:iron', file: 20, seq: 13, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:gold', file: 20, seq: 14, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:water', file: 20, seq: 15, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:hammer', file: 20, seq: 16, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:pickaxe', file: 20, seq: 17, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:fishingrod', file: 20, seq: 18, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:scythe', file: 20, seq: 19, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:saw', file: 20, seq: 20, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:shovel', file: 20, seq: 21, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:bow', file: 20, seq: 22, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:spear', file: 20, seq: 23, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:sword', file: 20, seq: 24, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:beer', file: 20, seq: 35, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:keg', file: 20, seq: 35, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:axe', file: 20, seq: 36, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:gems', file: 20, seq: 37, select: 'walk-72', playerColored: true },
  { key: 'egyptian/carry:wine', file: 20, seq: 60, select: 'walk-72', playerColored: true },
  // Iconic 1998 Egyptian idle carrier sighing (DAT 20:38) & pebble-kicking (DAT 20:44)
  { key: 'egyptian/carrier:idle-sigh', file: 20, seq: 38, select: 'all', playerColored: true },
  { key: 'egyptian/carrier:idle-kick', file: 20, seq: 44, select: 'all', playerColored: true },
  // Egyptian specialists & craftsmen (DAT 21)
  { key: 'egyptian/specialist:digger', file: 21, seq: 13, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:digger:work', file: 21, seq: 194, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:builder', file: 21, seq: 21, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:builder:work', file: 21, seq: 22, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:stonecutter', file: 21, seq: 24, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:stonecutter:work', file: 21, seq: 25, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:woodcutter', file: 21, seq: 29, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:woodcutter:work', file: 21, seq: 30, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:forester', file: 21, seq: 34, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:forester:work', file: 21, seq: 35, select: 'all', playerColored: true },
  { key: 'egyptian/geologist', file: 21, seq: 37, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:geologist', file: 21, seq: 37, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:geologist:work', file: 21, seq: 39, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:sawyer', file: 21, seq: 19, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:sawyer:work', file: 21, seq: 20, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:smith', file: 21, seq: 40, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:smith:work', file: 21, seq: 47, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:miller', file: 21, seq: 58, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:butcher', file: 21, seq: 67, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:melter', file: 21, seq: 83, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:farmer', file: 21, seq: 93, select: FARMER_WALK_72, playerColored: true },
  { key: 'egyptian/specialist:farmer:work', file: 21, seq: 102, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:fisher', file: 21, seq: 103, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:fisher:work', file: 21, seq: 104, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:baker', file: 21, seq: 134, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:baker:work', file: 21, seq: 128, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:pig-farmer', file: 21, seq: 142, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:pig-farmer:work', file: 21, seq: 146, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:waterworker', file: 21, seq: 159, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:waterworker:work', file: 21, seq: 156, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:miner', file: 21, seq: 55, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:miner:work', file: 21, seq: 190, select: Array.from({ length: 12 }, (_, i) => i * 2), playerColored: true },
  { key: 'egyptian/specialist:healer', file: 21, seq: 176, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:healer:work', file: 21, seq: 177, select: 'all', playerColored: true },
  { key: 'egyptian/priest', file: 21, seq: 183, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:priest:cast', file: 21, seq: 184, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:pioneer', file: 21, seq: 192, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:pioneer:work', file: 21, seq: 193, select: 'all', playerColored: true },
  { key: 'egyptian/specialist:thief', file: 21, seq: 220, select: 'walk-72', playerColored: true },
  { key: 'egyptian/specialist:thief:work', file: 21, seq: 221, select: 'all', playerColored: true },
  // All 9 Egyptian Soldiers + all 9 strike/bow-shot animations (DAT 22)
  { key: 'egyptian/soldier:swordsman-1', file: 22, seq: 14, select: 'walk-72', playerColored: true },
  { key: 'egyptian/soldier:swordsman-2', file: 22, seq: 16, select: 'walk-72', playerColored: true },
  { key: 'egyptian/soldier:swordsman-3', file: 22, seq: 15, select: 'walk-72', playerColored: true },
  { key: 'egyptian/strike:swordsman-1', file: 22, seq: 22, select: 'walk-72', playerColored: true },
  { key: 'egyptian/strike:swordsman-2', file: 22, seq: 23, select: 'walk-72', playerColored: true },
  { key: 'egyptian/strike:swordsman-3', file: 22, seq: 24, select: 'walk-72', playerColored: true },
  { key: 'egyptian/soldier:pikeman-1', file: 22, seq: 17, select: 'walk-72', playerColored: true },
  { key: 'egyptian/soldier:pikeman-2', file: 22, seq: 19, select: 'walk-72', playerColored: true },
  { key: 'egyptian/soldier:pikeman-3', file: 22, seq: 18, select: 'walk-72', playerColored: true },
  { key: 'egyptian/strike:pikeman-1', file: 22, seq: 25, select: 'walk-72', playerColored: true },
  { key: 'egyptian/strike:pikeman-2', file: 22, seq: 26, select: 'walk-72', playerColored: true },
  { key: 'egyptian/strike:pikeman-3', file: 22, seq: 27, select: 'walk-72', playerColored: true },
  { key: 'egyptian/soldier:bowman-1', file: 22, seq: 20, select: 'walk-72', playerColored: true },
  { key: 'egyptian/soldier:bowman-2', file: 22, seq: 28, select: 'walk-72', playerColored: true },
  { key: 'egyptian/soldier:bowman-3', file: 22, seq: 21, select: 'walk-72', playerColored: true },
  { key: 'egyptian/strike:bowman-1', file: 22, seq: 29, select: BOW_STRIKE_72, playerColored: true },
  { key: 'egyptian/strike:bowman-2', file: 22, seq: 30, select: BOW_STRIKE_72, playerColored: true },
  { key: 'egyptian/strike:bowman-3', file: 22, seq: 31, select: BOW_STRIKE_72, playerColored: true },
  // Egyptian Ballista (DAT 22:0 base + 2..7 6-dir fire)
  { key: 'siege:ballista', file: 22, seq: 1, select: SIEGE_DIRS_6, playerColored: false, withShadow: false },
  { key: 'siege:ballista:fire-0', file: 22, seq: 2, select: [0, 2, 4, 6, 8, 10, 12, 14], playerColored: false },
  { key: 'siege:ballista:fire-1', file: 22, seq: 3, select: [0, 2, 4, 6, 8, 10, 12, 14], playerColored: false },
  { key: 'siege:ballista:fire-2', file: 22, seq: 4, select: [0, 2, 4, 6, 8, 10, 12, 14], playerColored: false },
  { key: 'siege:ballista:fire-3', file: 22, seq: 5, select: [0, 2, 4, 6, 8, 10, 12, 14], playerColored: false },
  { key: 'siege:ballista:fire-4', file: 22, seq: 6, select: [0, 2, 4, 6, 8, 10, 12, 14], playerColored: false },
  { key: 'siege:ballista:fire-5', file: 22, seq: 7, select: [0, 2, 4, 6, 8, 10, 12, 14], playerColored: false },
  // Egyptian Ships (DAT 36: ferry/cargo + player-colored sails + hulls + ramp)
  { key: 'ship:egyptian/ferry', file: 36, seq: 15, select: 'all', playerColored: false },
  { key: 'ship:egyptian/cargo', file: 36, seq: 11, select: 'all', playerColored: false },
  { key: 'ship:egyptian/ferry:sail', file: 36, seq: 31, select: 'all', playerColored: true },
  { key: 'ship:egyptian/cargo:sail', file: 36, seq: 30, select: 'all', playerColored: true },
  { key: 'ship:egyptian/ferry:hull', file: 36, seq: 12, select: 'all', playerColored: false },
  { key: 'ship:egyptian/cargo:hull', file: 36, seq: 8, select: 'all', playerColored: false },
  { key: 'ship:egyptian/cargo:structures', file: 36, seq: 10, select: 'all', playerColored: false },
  { key: 'ship:egyptian/ferry:ramp', file: 36, seq: 14, select: 'all', playerColored: false },
]

const ASIAN_SPECS: readonly SequenceSpec[] = [
  // Base carrier + carried goods (DAT 30)
  { key: 'asian/carrier', file: 30, seq: 0, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:plank', file: 30, seq: 1, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:pig', file: 30, seq: 2, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:bread', file: 30, seq: 3, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:coal', file: 30, seq: 4, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:goldore', file: 30, seq: 5, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:ironore', file: 30, seq: 6, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:fish', file: 30, seq: 7, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:meat', file: 30, seq: 8, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:grain', file: 30, seq: 9, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:iron', file: 30, seq: 10, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:gold', file: 30, seq: 11, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:water', file: 30, seq: 12, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:hammer', file: 30, seq: 13, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:pickaxe', file: 30, seq: 14, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:fishingrod', file: 30, seq: 15, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:scythe', file: 30, seq: 16, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:saw', file: 30, seq: 17, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:shovel', file: 30, seq: 18, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:stone', file: 30, seq: 19, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:log', file: 30, seq: 20, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:bow', file: 30, seq: 21, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:spear', file: 30, seq: 22, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:sword', file: 30, seq: 23, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:flour', file: 30, seq: 28, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:axe', file: 30, seq: 35, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:rice', file: 30, seq: 36, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:liquor', file: 30, seq: 37, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:rice-wine', file: 30, seq: 37, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:sulfur', file: 30, seq: 38, select: 'walk-72', playerColored: true },
  { key: 'asian/carry:gunpowder', file: 30, seq: 39, select: 'walk-72', playerColored: true },
  // Iconic 1998 Asian idle carrier sighing (DAT 30:40) & pebble-kicking (DAT 30:46)
  { key: 'asian/carrier:idle-sigh', file: 30, seq: 40, select: 'all', playerColored: true },
  { key: 'asian/carrier:idle-kick', file: 30, seq: 46, select: 'all', playerColored: true },
  // Asian specialists & craftsmen (DAT 31)
  { key: 'asian/specialist:digger', file: 31, seq: 13, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:digger:work', file: 31, seq: 212, select: 'all', playerColored: true },
  { key: 'asian/specialist:builder', file: 31, seq: 21, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:builder:work', file: 31, seq: 22, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:stonecutter', file: 31, seq: 24, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:stonecutter:work', file: 31, seq: 25, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:woodcutter', file: 31, seq: 29, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:woodcutter:work', file: 31, seq: 30, select: 'all', playerColored: true },
  { key: 'asian/specialist:forester', file: 31, seq: 34, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:forester:work', file: 31, seq: 35, select: 'all', playerColored: true },
  { key: 'asian/geologist', file: 31, seq: 37, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:geologist', file: 31, seq: 37, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:geologist:work', file: 31, seq: 39, select: 'all', playerColored: true },
  { key: 'asian/specialist:sawyer', file: 31, seq: 19, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:sawyer:work', file: 31, seq: 20, select: 'all', playerColored: true },
  { key: 'asian/specialist:smith', file: 31, seq: 40, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:smith:work', file: 31, seq: 45, select: 'all', playerColored: true },
  { key: 'asian/specialist:miller', file: 31, seq: 58, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:butcher', file: 31, seq: 67, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:melter', file: 31, seq: 84, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:farmer', file: 31, seq: 87, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:farmer:work', file: 31, seq: 99, select: 'all', playerColored: true },
  { key: 'asian/specialist:fisher', file: 31, seq: 100, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:fisher:work', file: 31, seq: 101, select: 'all', playerColored: true },
  { key: 'asian/specialist:baker', file: 31, seq: 134, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:baker:work', file: 31, seq: 128, select: 'all', playerColored: true },
  { key: 'asian/specialist:pig-farmer', file: 31, seq: 142, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:pig-farmer:work', file: 31, seq: 146, select: 'all', playerColored: true },
  { key: 'asian/specialist:waterworker', file: 31, seq: 159, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:waterworker:work', file: 31, seq: 156, select: 'all', playerColored: true },
  { key: 'asian/specialist:miner', file: 31, seq: 55, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:miner:work', file: 31, seq: 208, select: Array.from({ length: 12 }, (_, i) => i * 2), playerColored: true },
  { key: 'asian/specialist:healer', file: 31, seq: 194, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:healer:work', file: 31, seq: 195, select: 'all', playerColored: true },
  { key: 'asian/priest', file: 31, seq: 201, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:priest:cast', file: 31, seq: 202, select: 'all', playerColored: true },
  { key: 'asian/specialist:pioneer', file: 31, seq: 210, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:pioneer:work', file: 31, seq: 211, select: 'all', playerColored: true },
  { key: 'asian/specialist:thief', file: 31, seq: 238, select: 'walk-72', playerColored: true },
  { key: 'asian/specialist:thief:work', file: 31, seq: 239, select: 'all', playerColored: true },
  // All 9 Asian Soldiers + all 9 strike/bow-shot animations (DAT 32)
  { key: 'asian/soldier:swordsman-1', file: 32, seq: 9, select: 'walk-72', playerColored: true },
  { key: 'asian/soldier:swordsman-2', file: 32, seq: 11, select: 'walk-72', playerColored: true },
  { key: 'asian/soldier:swordsman-3', file: 32, seq: 10, select: 'walk-72', playerColored: true },
  { key: 'asian/strike:swordsman-1', file: 32, seq: 12, select: 'walk-72', playerColored: true },
  { key: 'asian/strike:swordsman-2', file: 32, seq: 13, select: 'walk-72', playerColored: true },
  { key: 'asian/strike:swordsman-3', file: 32, seq: 14, select: 'walk-72', playerColored: true },
  { key: 'asian/soldier:pikeman-1', file: 32, seq: 15, select: 'walk-72', playerColored: true },
  { key: 'asian/soldier:pikeman-2', file: 32, seq: 17, select: 'walk-72', playerColored: true },
  { key: 'asian/soldier:pikeman-3', file: 32, seq: 16, select: 'walk-72', playerColored: true },
  { key: 'asian/strike:pikeman-1', file: 32, seq: 18, select: 'walk-72', playerColored: true },
  { key: 'asian/strike:pikeman-2', file: 32, seq: 19, select: 'walk-72', playerColored: true },
  { key: 'asian/strike:pikeman-3', file: 32, seq: 20, select: 'walk-72', playerColored: true },
  { key: 'asian/soldier:bowman-1', file: 32, seq: 21, select: 'walk-72', playerColored: true },
  { key: 'asian/soldier:bowman-2', file: 32, seq: 23, select: 'walk-72', playerColored: true },
  { key: 'asian/soldier:bowman-3', file: 32, seq: 22, select: 'walk-72', playerColored: true },
  { key: 'asian/strike:bowman-1', file: 32, seq: 24, select: BOW_STRIKE_72, playerColored: true },
  { key: 'asian/strike:bowman-2', file: 32, seq: 25, select: BOW_STRIKE_72, playerColored: true },
  { key: 'asian/strike:bowman-3', file: 32, seq: 26, select: BOW_STRIKE_72, playerColored: true },
  // Asian Cannon (DAT 32:1 6-dir chassis + 2..7 6-dir fire)
  { key: 'siege:cannon', file: 32, seq: 1, select: SIEGE_DIRS_6, playerColored: false, withShadow: false },
  { key: 'siege:cannon:fire-0', file: 32, seq: 2, select: [0, 2, 4, 6, 9, 12, 15, 17], playerColored: false },
  { key: 'siege:cannon:fire-1', file: 32, seq: 3, select: [0, 2, 4, 6, 9, 12, 15, 17], playerColored: false },
  { key: 'siege:cannon:fire-2', file: 32, seq: 4, select: [0, 2, 4, 6, 9, 12, 15, 17], playerColored: false },
  { key: 'siege:cannon:fire-3', file: 32, seq: 5, select: [0, 2, 4, 6, 9, 12, 15, 17], playerColored: false },
  { key: 'siege:cannon:fire-4', file: 32, seq: 6, select: [0, 2, 4, 6, 9, 12, 15, 17], playerColored: false },
  { key: 'siege:cannon:fire-5', file: 32, seq: 7, select: [0, 2, 4, 6, 9, 12, 15, 17], playerColored: false },
  // Asian Ships (DAT 36: ferry/cargo + player-colored sails + hulls + ramp)
  { key: 'ship:asian/ferry', file: 36, seq: 19, select: 'all', playerColored: false },
  { key: 'ship:asian/cargo', file: 36, seq: 23, select: 'all', playerColored: false },
  { key: 'ship:asian/ferry:sail', file: 36, seq: 32, select: 'all', playerColored: true },
  { key: 'ship:asian/cargo:sail', file: 36, seq: 33, select: 'all', playerColored: true },
  { key: 'ship:asian/ferry:hull', file: 36, seq: 16, select: 'all', playerColored: false },
  { key: 'ship:asian/cargo:hull', file: 36, seq: 20, select: 'all', playerColored: false },
  { key: 'ship:asian/cargo:structures', file: 36, seq: 22, select: 'all', playerColored: false },
  { key: 'ship:asian/ferry:ramp', file: 36, seq: 18, select: 'all', playerColored: false },
]

async function buildFaction(civ: 'egyptian' | 'asian', specs: readonly SequenceSpec[]): Promise<void> {
  const entries: RawEntry[] = []
  const bldDir = resolve(buildingsOutDir, civ)
  await mkdir(bldDir, { recursive: true })

  // 1. All authentic 1998 buildings (FINAL layers + BUILD site + individual UI portraits)
  const buildings = ORIGINAL_BUILDINGS[civ]
  let bldCount = 0
  for (const [id, refs] of Object.entries(buildings)) {
    let fIdx = 0
    for (const [file, seq, srcFrame] of refs.final) {
      const reader = await getDat(file)
      const starts = reader.frames(seq)
      const at = starts[srcFrame]
      if (at === undefined) continue
      const sprite = reader.decode(at)
      entries.push({
        key: `building:${civ}/${id}`,
        frame: fIdx,
        file,
        seq,
        srcFrame,
        sprite,
        playerColored: false,
      })
      // Export base building sprite (frame 0) as individual lossless WebP portrait for HUD / homepage toolbar (skip if already built)
      const outWebp = resolve(bldDir, `${id}.webp`)
      if (fIdx === 0 && sprite.width > 0 && sprite.height > 0 && !(await Bun.file(outWebp).exists())) {
        const tmpPng = resolve(bldDir, `.${id}.tmp.png`)
        await Bun.write(tmpPng, png.sync.write({ width: sprite.width, height: sprite.height, data: sprite.data }))
        const enc = Bun.spawnSync(['cwebp', '-quiet', '-lossless', '-z', '6', tmpPng, '-o', outWebp])
        await rm(tmpPng, { force: true })
        if (enc.exitCode !== 0) throw new Error(`cwebp failed for ${civ}/${id}.webp`)
        bldCount++
      }
      else if (fIdx === 0 && sprite.width > 0 && sprite.height > 0) {
        bldCount++
      }
      fIdx++
    }
    let sIdx = 0
    for (const [file, seq, srcFrame] of refs.site) {
      const reader = await getDat(file)
      const starts = reader.frames(seq)
      const at = starts[srcFrame]
      if (at === undefined) continue
      entries.push({
        key: `site:${civ}/${id}`,
        frame: sIdx++,
        file,
        seq,
        srcFrame,
        sprite: reader.decode(at),
        playerColored: false,
      })
    }
  }

  // 2. All authentic 1998 settlers, craftsmen, soldiers, ships & siege engines
  for (const spec of specs) {
    const reader = await getDat(spec.file)
    let starts: number[]
    try { starts = reader.frames(spec.seq) }
    catch { continue }
    if (!starts.length) continue
    const indices = spec.select === 'all'
      ? sampleN(starts.length, 24)
      : spec.select === 'walk-72'
        ? Array.from({ length: Math.min(72, starts.length) }, (_, i) => i)
        : spec.select.filter(i => i < starts.length)
    const isCarryWalk = spec.key.includes('/carry:') && spec.select === 'walk-72'
    let frame = 0
    for (const rawSrcFrame of indices) {
      // Secondary carried-good walks preserve standing pose (0) + 6 smooth stride poses/dir (1,3,5,7,9,11)
      // while emitting all 72 index entries so scene.ts/renderer.ts stay 100% compatible with ~42% less VRAM.
      const stepInDir = rawSrcFrame % 12
      const srcFrame = isCarryWalk && stepInDir > 0 && (stepInDir & 1) === 0 ? rawSrcFrame - 1 : rawSrcFrame
      const at = starts[srcFrame]
      if (at === undefined) continue
      entries.push({
        key: spec.key,
        frame: frame++,
        file: spec.file,
        seq: spec.seq,
        srcFrame,
        sprite: reader.decode(at),
        playerColored: spec.playerColored,
        withShadow: spec.withShadow,
      })
    }
  }

  // 3. Paired player-colored torso & authentic 1998 0x5982 cast shadow masks (settlers, buildings, ships, siege)
  const extras: RawEntry[] = []
  for (const entry of entries) {
    const wantBuildingShadow = entry.key.startsWith('building:') && entry.frame === 0
    const wantShipShadow = (entry.key === `ship:${civ}/cargo` || entry.key === `ship:${civ}/ferry`)
    const wantSiegeShadow = entry.key === 'siege:ballista' || entry.key === 'siege:cannon'
    if (!entry.playerColored && !entry.withShadow && !wantBuildingShadow && !wantShipShadow && !wantSiegeShadow) continue
    const reader = await getDat(entry.file)
    if (entry.playerColored) {
      entry.torso = null
      if (reader.has(entry.seq, 0x3112)) {
        const at = reader.frames(entry.seq, 0x3112)[entry.srcFrame]
        if (at !== undefined) {
          entry.torso = `torso:${entry.key}`
          extras.push({
            key: entry.torso,
            frame: entry.frame,
            file: entry.file,
            seq: entry.seq,
            srcFrame: entry.srcFrame,
            sprite: reader.decode(at, 'torso'),
            playerColored: false,
          })
        }
      }
    }
    entry.shadow = null
    const shadowGold = shadowSequence(entry.file, entry.seq)
    if (shadowGold !== null && reader.layerSequence(shadowGold, 0x5982) !== null) {
      const at = reader.frames(shadowGold, 0x5982)[entry.srcFrame]
      if (at !== undefined) {
        try {
          const ss = reader.decode(at, 'shadow')
          if (ss.width && ss.height) {
            entry.shadow = `shadow:${entry.key}`
            extras.push({
              key: entry.shadow,
              frame: entry.frame,
              file: entry.file,
              seq: shadowGold,
              srcFrame: entry.srcFrame,
              sprite: ss,
              playerColored: false,
            })
          }
        }
        catch {}
      }
    }
  }
  entries.push(...extras)

  // Deduplicate identical decoded sprites (aliased sequences like geologist/rice-wine & paired carry sub-frames)
  // so every group keeps its full frame table while sharing packed atlas rectangles and saving GPU VRAM.
  const uniqueMap = new Map<string, number>()
  const uniqueSprites: Sprite[] = []
  const entryToUnique: number[] = new Array(entries.length)
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!
    const layerTag = e.key.startsWith('torso:') ? 't' : e.key.startsWith('shadow:') ? 's' : 'b'
    const sig = `${e.file}:${e.seq}:${layerTag}:${e.srcFrame}`
    let uIdx = uniqueMap.get(sig)
    if (uIdx === undefined) {
      uIdx = uniqueSprites.length
      uniqueMap.set(sig, uIdx)
      uniqueSprites.push(e.sprite)
    }
    entryToUnique[i] = uIdx
  }

  const { width, height, positions, pixels } = packSprites(uniqueSprites)
  await mkdir(atlasOutDir, { recursive: true })
  const baseName = `${civ}-faction`
  const tmpPng = resolve(atlasOutDir, `.${baseName}.tmp.png`)
  const outWebp = resolve(atlasOutDir, `${baseName}.webp`)
  await Bun.write(tmpPng, png.sync.write({ width, height, data: pixels }))
  const enc = Bun.spawnSync(['cwebp', '-quiet', '-lossless', '-z', '9', tmpPng, '-o', outWebp], { stdout: 'inherit', stderr: 'inherit' })
  await rm(tmpPng, { force: true })
  if (enc.exitCode !== 0) throw new Error(`cwebp lossless encoding failed for ${baseName}.webp`)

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

  const outIndex = resolve(atlasOutDir, `${baseName}-index.packed.json`)
  await Bun.write(outIndex, JSON.stringify({
    version: 1,
    format: 'columnar-v1',
    atlas: `${baseName}.webp`,
    width,
    height,
    groups,
  }))

  const webpBytes = (await Bun.file(outWebp).arrayBuffer()).byteLength
  const idxBytes = (await Bun.file(outIndex).arrayBuffer()).byteLength
  console.log(`Built ${baseName}: ${bldCount} buildings + ${entries.length} frames (${uniqueSprites.length} unique packed, ${byKey.size} groups), ${width}x${height} -> ${baseName}.webp ${(webpBytes / 1024).toFixed(1)} KB, ${baseName}-index.packed.json ${(idxBytes / 1024).toFixed(1)} KB`)
}

const only = process.env.ONLY
if (!only || only === 'egyptian') await buildFaction('egyptian', EGYPTIAN_SPECS)
if (!only || only === 'asian') await buildFaction('asian', ASIAN_SPECS)
