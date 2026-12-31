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
import { shadowSequence } from '@stacksjs/ts-game-engine/rendering/shadow-images'

const root = resolve(import.meta.dir, '..')
const demoGfx = resolve(root, 'storage/reference/demo/Gfx')
const gogGfx = resolve(root, 'storage/reference/gog/Gfx')
const outDir = resolve(root, 'public/images/atlas')
const revision = '6ad8c4230a4aa4cd21840f8cb59a38344e41c3e0'

const mappingPath = 'jsettlers.graphics/src/main/resources/jsettlers/graphics/image/reader/versions/amazon_demo.json'
const localMap = Bun.spawnSync(['git', '-C', resolve(root, 'storage/reference/settlers-remake'), '--no-lazy-fetch', 'cat-file', 'blob', `${revision}:${mappingPath}`])
if (localMap.exitCode !== 0) throw new Error('Cached JSettlers reference repo missing at storage/reference/settlers-remake')
const mappings = JSON.parse(new TextDecoder().decode(localMap.stdout)).datFileMappings as ({ settlersMapping?: number[] } | null)[]

const demoNames = await readdir(demoGfx)
let gogNames: string[] = []
try { gogNames = await readdir(gogGfx) }
catch { gogNames = [] }
const dats = new Map<number, { reader: S3Dat, fromGog: boolean }>()
async function getDat(file: number, preferGog = false): Promise<{ reader: S3Dat, fromGog: boolean } | null> {
  const cached = dats.get(file)
  if (cached) return cached
  const target = `siedler3_${String(file).padStart(2, '0')}.f8007e01f.dat`
  const searchOrder: readonly [string, string[], boolean][] = preferGog
    ? [[gogGfx, gogNames, true], [demoGfx, demoNames, false]]
    : [[demoGfx, demoNames, false], [gogGfx, gogNames, true]]
  for (const [dir, list, fromGog] of searchOrder) {
    const found = list.find(n => n.toLowerCase() === target)
    if (found) {
      const entry = { reader: new S3Dat(await readFile(resolve(dir, found))), fromGog }
      dats.set(file, entry)
      return entry
    }
  }
  return null
}

interface RawEntry {
  key: string
  frame: number
  sprite: Sprite
  sig: string
  torso?: string | null
}

const SPECS: readonly { key: string, file: number, gold: number, select: 'all' | number[], playerColored?: boolean, withShadow?: boolean, preferGog?: boolean }[] = [
  // Original 1998 Roman Cargo Ship & Ferry (GOG DAT 36: body, hull, structures/ramp, player-colored sails)
  { key: 'ship:cargo', file: 36, gold: 3, select: 'all', withShadow: true, preferGog: true },
  { key: 'ship:cargo:hull', file: 36, gold: 0, select: 'all', preferGog: true },
  { key: 'ship:cargo:structures', file: 36, gold: 2, select: 'all', preferGog: true },
  { key: 'ship:cargo:sail', file: 36, gold: 28, select: 'all', playerColored: true, preferGog: true },
  { key: 'ship:ferry', file: 36, gold: 7, select: 'all', withShadow: true, preferGog: true },
  { key: 'ship:ferry:hull', file: 36, gold: 4, select: 'all', preferGog: true },
  { key: 'ship:ferry:ramp', file: 36, gold: 6, select: 'all', preferGog: true },
  { key: 'ship:ferry:sail', file: 36, gold: 29, select: 'all', playerColored: true, preferGog: true },
  // Missing original 1998 ground good stacks (DAT 01: beer/keg, rice-wine/liquor, rice, gems, sulfur, gunpowder)
  { key: 'stack:beer', file: 1, gold: 70, select: 'all' },
  { key: 'stack:liquor', file: 1, gold: 71, select: 'all' },
  { key: 'stack:rice-wine', file: 1, gold: 71, select: 'all' },
  { key: 'stack:rice', file: 1, gold: 78, select: 'all' },
  { key: 'stack:gems', file: 1, gold: 79, select: 'all' },
  { key: 'stack:sulfur', file: 1, gold: 80, select: 'all' },
  { key: 'stack:gunpowder', file: 1, gold: 82, select: 'all' },
  // Roman Catapult chassis (6 directions, DAT 12 seq 0), rolling wheels (DAT 12 seq 1: 4 frames × 6 dirs), & firing per direction (DAT 12 seq 2..7, 8f sampled)
  { key: 'siege:catapult', file: 12, gold: 0, select: 'all', withShadow: true },
  { key: 'siege:catapult:wheels', file: 12, gold: 1, select: Array.from({ length: 24 }, (_, i) => Math.floor(i / 4) * 36 + (i % 4) * 9) },
  { key: 'siege:catapult:fire-0', file: 12, gold: 2, select: [0, 3, 6, 9, 12, 15, 18, 21] },
  { key: 'siege:catapult:fire-1', file: 12, gold: 3, select: [0, 3, 6, 9, 12, 15, 18, 21] },
  { key: 'siege:catapult:fire-2', file: 12, gold: 4, select: [0, 3, 6, 9, 12, 15, 18, 21] },
  { key: 'siege:catapult:fire-3', file: 12, gold: 5, select: [0, 3, 6, 9, 12, 15, 18, 21] },
  { key: 'siege:catapult:fire-4', file: 12, gold: 6, select: [0, 3, 6, 9, 12, 15, 18, 21] },
  { key: 'siege:catapult:fire-5', file: 12, gold: 7, select: [0, 3, 6, 9, 12, 15, 18, 21] },
  // Rising fallen-settler ghosts (Roman DAT 12:27 & Amazon DAT 42:25, player-colored) & 6-directional Roman/Amazon soldier death falls (DAT 12:28..33 & DAT 42:26..31)
  { key: 'vfx:ghost', file: 12, gold: 27, select: 'all', playerColored: true },
  { key: 'vfx:ghost-amazon', file: 42, gold: 25, select: 'all', playerColored: true },
  { key: 'vfx:death-roman', file: 12, gold: 28, select: 'all', playerColored: true },
  { key: 'vfx:death-roman-0', file: 12, gold: 28, select: 'all', playerColored: true },
  { key: 'vfx:death-roman-1', file: 12, gold: 29, select: 'all', playerColored: true },
  { key: 'vfx:death-roman-2', file: 12, gold: 30, select: 'all', playerColored: true },
  { key: 'vfx:death-roman-3', file: 12, gold: 31, select: 'all', playerColored: true },
  { key: 'vfx:death-roman-4', file: 12, gold: 32, select: 'all', playerColored: true },
  { key: 'vfx:death-roman-5', file: 12, gold: 33, select: 'all', playerColored: true },
  { key: 'vfx:death-amazon', file: 42, gold: 26, select: 'all', playerColored: true },
  { key: 'vfx:death-amazon-0', file: 42, gold: 26, select: 'all', playerColored: true },
  { key: 'vfx:death-amazon-1', file: 42, gold: 27, select: 'all', playerColored: true },
  { key: 'vfx:death-amazon-2', file: 42, gold: 28, select: 'all', playerColored: true },
  { key: 'vfx:death-amazon-3', file: 42, gold: 29, select: 'all', playerColored: true },
  { key: 'vfx:death-amazon-4', file: 42, gold: 30, select: 'all', playerColored: true },
  { key: 'vfx:death-amazon-5', file: 42, gold: 31, select: 'all', playerColored: true },
  // Original 1998 Egyptian (DAT 22) & Asian (DAT 32) rising ghosts & 6-direction soldier death falls
  { key: 'vfx:ghost-egyptian', file: 22, gold: 32, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-egyptian', file: 22, gold: 33, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-egyptian-0', file: 22, gold: 33, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-egyptian-1', file: 22, gold: 34, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-egyptian-2', file: 22, gold: 35, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-egyptian-3', file: 22, gold: 36, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-egyptian-4', file: 22, gold: 37, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-egyptian-5', file: 22, gold: 38, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:ghost-asian', file: 32, gold: 27, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-asian', file: 32, gold: 28, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-asian-0', file: 32, gold: 28, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-asian-1', file: 32, gold: 29, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-asian-2', file: 32, gold: 30, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-asian-3', file: 32, gold: 31, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-asian-4', file: 32, gold: 32, select: 'all', playerColored: true, preferGog: true },
  { key: 'vfx:death-asian-5', file: 32, gold: 33, select: 'all', playerColored: true, preferGog: true },
  // Original 1998 12-frame tumbling catapult stone (DAT 12:8), 6-direction Egyptian ballista bolts (DAT 22:8..13), and 12-frame spinning Asian cannonball (DAT 32:8)
  { key: 'vfx:boulder-spin', file: 12, gold: 8, select: 'all' },
  { key: 'vfx:ballista-bolt-0', file: 22, gold: 8, select: 'all', preferGog: true },
  { key: 'vfx:ballista-bolt-1', file: 22, gold: 9, select: 'all', preferGog: true },
  { key: 'vfx:ballista-bolt-2', file: 22, gold: 10, select: 'all', preferGog: true },
  { key: 'vfx:ballista-bolt-3', file: 22, gold: 11, select: 'all', preferGog: true },
  { key: 'vfx:ballista-bolt-4', file: 22, gold: 12, select: 'all', preferGog: true },
  { key: 'vfx:ballista-bolt-5', file: 22, gold: 13, select: 'all', preferGog: true },
  { key: 'vfx:cannonball-spin', file: 32, gold: 8, select: 'all', preferGog: true },
  // Original animated chimney smoke, building flames, and demolition dust (DAT 13 seq 38, 42, 43)
  { key: 'vfx:smoke', file: 13, gold: 42, select: 'all' },
  { key: 'vfx:fire', file: 13, gold: 43, select: 'all' },
  { key: 'vfx:demolish-smoke', file: 13, gold: 38, select: 'all' },
  // Original waving player-colored building flags (DAT 13 seq 63 door flag, seq 64 roof flag)
  { key: 'vfx:flag-door', file: 13, gold: 63, select: 'all', playerColored: true },
  { key: 'vfx:flag-roof', file: 13, gold: 64, select: 'all', playerColored: true },
  // Original animated Roman, Egyptian, Asian & Amazon windmill sails (DAT 13:15, 23:22, 33:21, 43:20)
  { key: 'vfx:mill-roman', file: 13, gold: 15, select: 'all' },
  { key: 'vfx:mill-egyptian', file: 23, gold: 22, select: 'all', preferGog: true },
  { key: 'vfx:mill-asian', file: 33, gold: 21, select: 'all', preferGog: true },
  { key: 'vfx:mill-amazon', file: 43, gold: 20, select: 'all' },
  // Original living animals (trotting, eating, resting pigs; grazing farm donkeys), multi-stage beehives, jumping fish, & water waves (DAT 06 & DAT 01)
  { key: 'vfx:pig', file: 6, gold: 0, select: Array.from({ length: 24 }, (_, i) => i * 3) },
  { key: 'vfx:pig-eat', file: 6, gold: 1, select: 'all' },
  { key: 'vfx:pig-rest', file: 6, gold: 3, select: 'all' },
  { key: 'vfx:donkey-graze', file: 6, gold: 17, select: [72, 73, 74, 75, 76, 77], playerColored: true },
  { key: 'vfx:fish', file: 6, gold: 7, select: Array.from({ length: 20 }, (_, i) => i * 3) },
  { key: 'vfx:hive-empty', file: 6, gold: 8, select: 'all' },
  { key: 'vfx:hive-grow', file: 6, gold: 10, select: [0, 4, 8, 12, 16, 20, 24, 28] },
  { key: 'vfx:hive', file: 6, gold: 14, select: 'all' },
  { key: 'vfx:wave', file: 1, gold: 26, select: Array.from({ length: 16 }, (_, i) => i * 2) },
  // Original 1998 biome natural decorations (DAT 01 seq 27: meadow 0..7, desert 10..14, swamp 27..32),
  // coastal shipwrecks with skeletons (DAT 01 seq 28, all 6f), & natural rocks/mossy crags (DAT 01 seq 29, 12f sampled)
  { key: 'vfx:plant', file: 1, gold: 27, select: [0, 1, 2, 3, 4, 5, 6, 7] },
  { key: 'vfx:desert-deco', file: 1, gold: 27, select: [10, 11, 12, 13, 14] },
  { key: 'vfx:swamp-deco', file: 1, gold: 27, select: [27, 28, 29, 30, 31, 32] },
  { key: 'vfx:shipwreck', file: 1, gold: 28, select: 'all' },
  { key: 'vfx:rock-deco', file: 1, gold: 29, select: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24] },
  // Original 1998 rice crops (DAT 01:24), Roman temple offering bowl (DAT 13:46), work-area & site signposts (DAT 01:91..93)
  { key: 'vfx:rice', file: 1, gold: 24, select: 'all' },
  { key: 'vfx:manna-bowl', file: 13, gold: 46, select: 'all' },
  { key: 'vfx:workarea-mark', file: 1, gold: 91, select: 'all' },
  { key: 'vfx:site-post', file: 1, gold: 92, select: 'all' },
  { key: 'vfx:site-sign', file: 1, gold: 93, select: 'all' },
  // Original 1998 move-to beacon (DAT 03:0), construction/health marks (DAT 04:6), settler selection brackets (DAT 04:7), and building selection ring (DAT 04:11)
  { key: 'vfx:move-marker', file: 3, gold: 0, select: 'all' },
  { key: 'vfx:construct-mark', file: 4, gold: 6, select: 'all' },
  { key: 'vfx:settler-select', file: 4, gold: 7, select: 'all' },
  { key: 'vfx:select-ring', file: 4, gold: 11, select: 'all' },
  // Original 1998 siege projectiles (DAT 01:86 cannonball, 87 ballista bolt, 88 catapult boulder), siege ammo piles (DAT 01:109..111), water splash (108), ship dock (112), and impact bursts (122 electric, 123 explosion)
  { key: 'vfx:cannonball', file: 1, gold: 86, select: [0] },
  { key: 'vfx:ballista-bolt', file: 1, gold: 87, select: [0] },
  { key: 'vfx:boulder', file: 1, gold: 88, select: [0] },
  { key: 'vfx:ammo-cannon', file: 1, gold: 109, select: [0] },
  { key: 'vfx:ammo-bolt', file: 1, gold: 110, select: [0] },
  { key: 'vfx:ammo-boulder', file: 1, gold: 111, select: [0] },
  { key: 'vfx:splash', file: 1, gold: 108, select: 'all' },
  { key: 'vfx:dock', file: 1, gold: 112, select: [0] },
  { key: 'vfx:lightning-burst', file: 1, gold: 122, select: [0, 2, 4, 6, 8, 10, 12, 14] },
  { key: 'vfx:explosion', file: 1, gold: 123, select: [0, 2, 4, 6, 8, 10, 12, 14] },
  // Original 1998 overhead settler status/buff icons (DAT 01:128..134, EEffectType.java)
  { key: 'vfx:status-motivate', file: 1, gold: 128, select: [0] },
  { key: 'vfx:status-morale', file: 1, gold: 129, select: [0] },
  { key: 'vfx:status-fear', file: 1, gold: 130, select: [0] },
  { key: 'vfx:status-shield', file: 1, gold: 131, select: [0] },
  { key: 'vfx:status-noarrows', file: 1, gold: 132, select: [0] },
  { key: 'vfx:status-frozen', file: 1, gold: 133, select: [0] },
  { key: 'vfx:status-greenthumb', file: 1, gold: 134, select: [0] },
  // Original 1998 burning tree (DAT 01:124) & divine spell impact bursts (DAT 01:125..127, 12f sampled)
  { key: 'vfx:tree-burn', file: 1, gold: 124, select: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22] },
  { key: 'vfx:spell-gold', file: 1, gold: 125, select: [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33] },
  { key: 'vfx:spell-frost', file: 1, gold: 126, select: [0, 2, 5, 7, 10, 12, 15, 17, 20, 22, 25, 27] },
  { key: 'vfx:spell-curse', file: 1, gold: 127, select: [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33] },
  // Original 1998 craft chimney/forge/hearth smoke columns (DAT 13:39..41, 12f sampled)
  { key: 'vfx:smoke-tall', file: 13, gold: 39, select: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22] },
  { key: 'vfx:smoke-forge', file: 13, gold: 40, select: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22] },
  { key: 'vfx:smoke-hearth', file: 13, gold: 41, select: [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22] },
  // Original 1998 Roman & Amazon working-building overlays: primary & secondary furnace flames, temple braziers, steam puffs & gatehouse doors (DAT 13 & DAT 43)
  { key: 'vfx:flame-roman', file: 13, gold: 36, select: [0, 3, 6, 9, 12, 15, 18, 21] },
  { key: 'vfx:flame-roman-2', file: 13, gold: 37, select: [0, 3, 6, 9, 12, 15, 18, 21] },
  { key: 'vfx:flame-amazon', file: 43, gold: 39, select: [0, 3, 6, 9, 12, 15, 18, 21] },
  { key: 'vfx:flame-amazon-2', file: 43, gold: 40, select: [0, 3, 6, 9, 12, 15, 18, 21] },
  { key: 'vfx:flame-egyptian', file: 23, gold: 36, select: [0, 3, 6, 9, 12, 15, 18, 21], preferGog: true },
  { key: 'vfx:flame-egyptian-2', file: 23, gold: 37, select: [0, 3, 6, 9, 12, 15, 18, 21], preferGog: true },
  { key: 'vfx:flame-asian', file: 33, gold: 38, select: [0, 3, 6, 9, 12, 15, 18, 21], preferGog: true },
  { key: 'vfx:flame-asian-2', file: 33, gold: 39, select: [0, 3, 6, 9, 12, 15, 18, 21], preferGog: true },
  { key: 'vfx:brazier-roman', file: 13, gold: 46, select: 'all' },
  { key: 'vfx:brazier-egyptian', file: 23, gold: 47, select: 'all', preferGog: true },
  { key: 'vfx:brazier-asian', file: 33, gold: 49, select: 'all', preferGog: true },
  { key: 'vfx:brazier-amazon', file: 43, gold: 49, select: 'all' },
  { key: 'vfx:steam-puff', file: 13, gold: 49, select: 'all' },
  { key: 'vfx:gate-roman', file: 13, gold: 12, select: 'all' },
  { key: 'vfx:gate-egyptian', file: 23, gold: 12, select: 'all', preferGog: true },
  { key: 'vfx:gate-asian', file: 33, gold: 10, select: 'all', preferGog: true },
  { key: 'vfx:gate-amazon', file: 43, gold: 17, select: 'all' },
  { key: 'vfx:dock-egyptian', file: 23, gold: 28, select: 'all', preferGog: true },
  { key: 'vfx:dock-asian', file: 33, gold: 31, select: 'all', preferGog: true },
  // Original 1998 giant divine spell cast vortex (DAT 01:115), waterfall cascade (113), overhead alert badge (135), wood/stone/magic chips (119..121), & Amazon steam (43:52)
  { key: 'vfx:spell-vortex', file: 1, gold: 115, select: [0, 3, 6, 9, 12, 16, 20, 24, 28, 32, 36, 39] },
  { key: 'vfx:waterfall', file: 1, gold: 113, select: 'all' },
  { key: 'vfx:alert-stalled', file: 1, gold: 135, select: [0] },
  { key: 'vfx:wood-chips', file: 1, gold: 119, select: 'all' },
  { key: 'vfx:stone-chips', file: 1, gold: 120, select: 'all' },
  { key: 'vfx:magic-sparks', file: 1, gold: 121, select: 'all' },
  { key: 'vfx:steam-amazon', file: 43, gold: 52, select: 'all' },
  // Original 1998 standing tree wind-sway loops for all 7 species (DAT 01:1,2,4,7,8,16,17, 17f each)
  { key: 'tree-fall-0', file: 1, gold: 1, select: 'all' },
  { key: 'tree-fall-1', file: 1, gold: 2, select: 'all' },
  { key: 'tree-fall-2', file: 1, gold: 4, select: 'all' },
  { key: 'tree-fall-3', file: 1, gold: 7, select: 'all' },
  { key: 'tree-fall-4', file: 1, gold: 8, select: 'all' },
  { key: 'tree-fall-5', file: 1, gold: 16, select: 'all' },
  { key: 'tree-fall-6', file: 1, gold: 17, select: 'all' },
  // Original 1998 tree felling (0..3), cut log (4..6), rotting stump (7..10), and medium/small growing saplings (11..12)
  { key: 'tree-change-0', file: 1, gold: 3, select: 'all' },
  { key: 'tree-change-1', file: 1, gold: 6, select: 'all' },
  { key: 'tree-change-2', file: 1, gold: 9, select: 'all' },
  { key: 'tree-change-3', file: 1, gold: 18, select: 'all' },
]

const entries: RawEntry[] = []
const extras: RawEntry[] = []
for (const spec of SPECS) {
  const loaded = await getDat(spec.file, !!spec.preferGog)
  if (!loaded) continue
  const { reader, fromGog } = loaded
  const actual = fromGog ? spec.gold : (mappings[spec.file]?.settlersMapping?.[spec.gold] ?? spec.gold)
  if (actual < 0) continue
  let starts: number[]
  try { starts = reader.frames(actual) }
  catch { continue }
  if (!starts.length) continue
  const hasTorso = !!spec.playerColored && reader.has(actual, 0x3112)
  const torsoStarts = hasTorso ? reader.frames(actual, 0x3112) : null
  const shadowGold = spec.withShadow ? shadowSequence(spec.file, spec.gold) : null
  const shadowActual = shadowGold !== null ? (fromGog ? shadowGold : (mappings[spec.file]?.settlersMapping?.[shadowGold] ?? shadowGold)) : -1
  const shadowStarts = shadowActual >= 0 && reader.layerSequence(shadowActual, 0x5982) !== null ? reader.frames(shadowActual, 0x5982) : null
  const indices = spec.select === 'all' ? starts.map((_, i) => i) : spec.select.filter(i => i < starts.length)
  let frame = 0
  for (const srcFrame of indices) {
    const at = starts[srcFrame]
    if (at === undefined) continue
    const sprite = reader.decode(at)
    if (!sprite.width || !sprite.height) continue
    const torsoAt = torsoStarts?.[srcFrame]
    const torsoKey = torsoAt !== undefined ? `torso:${spec.key}` : undefined
    const curFrame = frame++
    const sigBase = `${spec.file}:${fromGog ? 'g' : 'd'}:${actual}:${srcFrame}`
    entries.push({ key: spec.key, frame: curFrame, sprite, sig: `b:${sigBase}`, ...(torsoKey ? { torso: torsoKey } : {}) })
    if (torsoAt !== undefined && torsoKey) {
      const ts = reader.decode(torsoAt, 'torso')
      if (ts.width && ts.height) extras.push({ key: torsoKey, frame: curFrame, sprite: ts, sig: `t:${sigBase}` })
    }
    const shAt = shadowStarts?.[srcFrame]
    if (shAt !== undefined) {
      try {
        const ss = reader.decode(shAt, 'shadow')
        if (ss.width && ss.height) extras.push({ key: `shadow:${spec.key}`, frame: curFrame, sprite: ss, sig: `s:${spec.file}:${fromGog ? 'g' : 'd'}:${shadowActual}:${srcFrame}` })
      }
      catch {}
    }
  }
}

// Extract authentic 1998 0x5982 cast shadows for standing trees (7 species), stone piles (12 stages),
// and all Roman (DAT 13) + Amazon (DAT 43) buildings so world silhouettes ground cleanly onto the terrain.
const SHADOW_ONLY_SPECS: readonly { key: string, file: number, gold: number, select: number[] }[] = [
  { key: 'shadow:tree-0', file: 1, gold: 1, select: [0] },
  { key: 'shadow:tree-1', file: 1, gold: 2, select: [0] },
  { key: 'shadow:tree-2', file: 1, gold: 4, select: [0] },
  { key: 'shadow:tree-3', file: 1, gold: 7, select: [0] },
  { key: 'shadow:tree-4', file: 1, gold: 8, select: [0] },
  { key: 'shadow:tree-5', file: 1, gold: 16, select: [0] },
  { key: 'shadow:tree-6', file: 1, gold: 17, select: [0] },
  { key: 'shadow:stone', file: 1, gold: 30, select: Array.from({ length: 12 }, (_, i) => i) },
]
for (const sspec of SHADOW_ONLY_SPECS) {
  const loaded = await getDat(sspec.file, false)
  if (!loaded) continue
  const { reader, fromGog } = loaded
  const shGold = shadowSequence(sspec.file, sspec.gold)
  if (shGold === null) continue
  const shActual = fromGog ? shGold : (mappings[sspec.file]?.settlersMapping?.[shGold] ?? shGold)
  if (shActual < 0 || reader.layerSequence(shActual, 0x5982) === null) continue
  const shStarts = reader.frames(shActual, 0x5982)
  let frame = 0
  for (const srcFrame of sspec.select) {
    const at = shStarts[srcFrame]
    if (at === undefined) continue
    try {
      const ss = reader.decode(at, 'shadow')
      if (ss.width && ss.height) extras.push({ key: sspec.key, frame: frame++, sprite: ss, sig: `s:${sspec.file}:${fromGog ? 'g' : 'd'}:${shActual}:${srcFrame}` })
    }
    catch {}
  }
}
const ROMAN_BUILDING_XML: Record<string, string> = {
  'castle': 'castle', 'storage': 'stock', 'small-residence': 'small_livinghouse', 'medium-residence': 'medium_livinghouse',
  'small-tower': 'tower', 'barracks': 'barrack', 'woodcutter': 'lumberjack', 'forester': 'forester', 'stonecutter': 'stonecutter',
  'sawmill': 'sawmill', 'fisher': 'fisher', 'grain-farm': 'farm', 'waterworks': 'waterworks', 'mill': 'mill', 'bakery': 'baker',
  'pig-farm': 'pig_farm', 'slaughterhouse': 'slaughterhouse', 'coal-mine': 'coalmine', 'iron-mine': 'ironmine', 'gold-mine': 'goldmine',
  'iron-smelter': 'ironmelt', 'gold-smelter': 'goldmelt', 'toolsmith': 'toolsmith', 'weaponsmith': 'weaponsmith', 'winery': 'winegrower',
  'charcoal-maker': 'charcoal_burner', 'small-temple': 'temple', 'large-temple': 'big_temple', 'healers-hut': 'hospital',
  'large-tower': 'big_tower', 'lookout-tower': 'lookout_tower', 'large-residence': 'big_livinghouse',
  'donkey-farm': 'donkey_farm', 'shipyard': 'dockyard', 'harbor': 'harbor', 'marketplace': 'market_place',
}
const AMAZON_BUILDING_XML: Record<string, string> = {
  ...Object.fromEntries(Object.entries(ROMAN_BUILDING_XML).filter(([k]) => !['winery', 'charcoal-maker'].includes(k))),
  'beekeeper': 'beekeeping', 'mead-brewery': 'mead_brewery', 'alchemist': 'laboratory', 'gem-mine': 'gemsmine', 'sulfur-mine': 'sulfurmine',
}
for (const [race, table, prefix] of [['roman', ROMAN_BUILDING_XML, ''], ['amazon', AMAZON_BUILDING_XML, 'amazon/']] as const) {
  for (const [id, xmlName] of Object.entries(table)) {
    const xmlPath = `jsettlers.common/src/main/resources/jsettlers/common/buildings/${race}/${xmlName}.xml`
    const blob = Bun.spawnSync(['git', '-C', resolve(root, 'storage/reference/settlers-remake'), '--no-lazy-fetch', 'cat-file', 'blob', `${revision}:${xmlPath}`])
    if (blob.exitCode !== 0) continue
    const xml = new TextDecoder().decode(blob.stdout)
    const finals = [...xml.matchAll(/<image\s+([^>]+)>/g)]
      .map(m => Object.fromEntries([...m[1]!.matchAll(/(\w+)="([^"]*)"/g)].map(a => [a[1], a[2]])))
      .filter(a => a.type === 'SETTLER' && a.for === 'FINAL')
    if (!finals.length) continue
    const first = finals[0]!
    const fileNum = Number(first.file), goldSeq = Number(first.sequence), imgIdx = Number(first.image)
    const loaded = await getDat(fileNum, false)
    if (!loaded) continue
    const { reader, fromGog } = loaded
    const shGold = shadowSequence(fileNum, goldSeq)
    if (shGold === null) continue
    const shActual = fromGog ? shGold : (mappings[fileNum]?.settlersMapping?.[shGold] ?? shGold)
    if (shActual < 0 || reader.layerSequence(shActual, 0x5982) === null) continue
    const shAt = reader.frames(shActual, 0x5982)[imgIdx]
    if (shAt === undefined) continue
    try {
      const ss = reader.decode(shAt, 'shadow')
      if (ss.width && ss.height) {
        extras.push({ key: `shadow:building:${prefix}${id}`, frame: 0, sprite: ss, sig: `s:${fileNum}:${fromGog ? 'g' : 'd'}:${shActual}:${imgIdx}` })
      }
    }
    catch {}
  }
}

// Export authentic 1998 gunpowder HUD icon from DAT 01:82 (largest stack frame) as a 72×72 xBR-3× Retina carved blue-slate plaque matching all other 33 goods.
const dat01 = await getDat(1, false)
if (dat01) {
  const gpActual = dat01.fromGog ? 82 : (mappings[1]?.settlersMapping?.[82] ?? 82)
  if (gpActual >= 0) {
    const gpStarts = dat01.reader.frames(gpActual)
    const gpAt = gpStarts[Math.min(gpStarts.length - 1, 7)]
    if (gpAt !== undefined) {
      const sp = dat01.reader.decode(gpAt)
      if (sp.width && sp.height) {
        const goodsDir = resolve(root, 'public/images/hud-hd/goods')
        await mkdir(goodsDir, { recursive: true })
        // Composite onto a 24×24 carved blue-slate tile matching the original 1998 goods plaques, then xBR-3× to 72×72.
        const TILE = 24
        const tile = new Uint8Array(TILE * TILE * 4)
        for (let y = 0; y < TILE; y++) {
          for (let x = 0; x < TILE; x++) {
            const i = (y * TILE + x) * 4
            const border = x === 0 || y === 0 || x === TILE - 1 || y === TILE - 1
            if (border) {
              const hi = x === 0 || y === 0
              tile[i] = hi ? 132 : 34
              tile[i + 1] = hi ? 148 : 44
              tile[i + 2] = hi ? 166 : 56
              tile[i + 3] = 255
            }
            else {
              const t = y / TILE
              tile[i] = Math.round(76 - t * 24)
              tile[i + 1] = Math.round(98 - t * 28)
              tile[i + 2] = Math.round(122 - t * 30)
              tile[i + 3] = 255
            }
          }
        }
        const maxDim = TILE - 4
        const scale = Math.min(maxDim / sp.width, maxDim / sp.height)
        const dstW = Math.max(1, Math.round(sp.width * scale))
        const dstH = Math.max(1, Math.round(sp.height * scale))
        const offX = Math.floor((TILE - dstW) / 2)
        const offY = Math.floor((TILE - dstH) / 2)
        for (let dy = 0; dy < dstH; dy++) {
          const sy0 = Math.floor((dy / dstH) * sp.height)
          const sy1 = Math.max(sy0 + 1, Math.floor(((dy + 1) / dstH) * sp.height))
          for (let dx = 0; dx < dstW; dx++) {
            const sx0 = Math.floor((dx / dstW) * sp.width)
            const sx1 = Math.max(sx0 + 1, Math.floor(((dx + 1) / dstW) * sp.width))
            let r = 0, g = 0, b = 0, a = 0, hits = 0, total = 0
            for (let sy = sy0; sy < sy1 && sy < sp.height; sy++) {
              for (let sx = sx0; sx < sx1 && sx < sp.width; sx++) {
                const si = (sy * sp.width + sx) * 4
                total++
                const sa = sp.data[si + 3]!
                if (sa > 0) { r += sp.data[si]!; g += sp.data[si + 1]!; b += sp.data[si + 2]!; a += sa; hits++ }
              }
            }
            if (!hits) continue
            const alpha = (a / Math.max(1, total)) / 255
            const di = ((dy + offY) * TILE + (dx + offX)) * 4
            tile[di] = Math.round((r / hits) * alpha + tile[di]! * (1 - alpha))
            tile[di + 1] = Math.round((g / hits) * alpha + tile[di + 1]! * (1 - alpha))
            tile[di + 2] = Math.round((b / hits) * alpha + tile[di + 2]! * (1 - alpha))
            tile[di + 3] = 255
          }
        }
        const tmpGp = resolve(goodsDir, '.gunpowder.tmp.png')
        const tmpGp3x = resolve(goodsDir, '.gunpowder.3x.tmp.png')
        await Bun.write(tmpGp, png.sync.write({ width: TILE, height: TILE, data: Buffer.from(tile) }))
        Bun.spawnSync(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmpGp, '-vf', 'format=rgb24,xbr=3', tmpGp3x], { stdout: 'ignore', stderr: 'ignore' })
        Bun.spawnSync(['cwebp', '-quiet', '-q', '90', '-m', '6', '-sharp_yuv', tmpGp3x, '-o', resolve(goodsDir, 'gunpowder.webp')], { stdout: 'ignore', stderr: 'ignore' })
        await rm(tmpGp, { force: true })
        await rm(tmpGp3x, { force: true })
      }
    }
  }
}
const allEntries = [...entries, ...extras]

const uniqueMap = new Map<string, number>()
const uniqueSprites: Sprite[] = []
const entryToUnique: number[] = new Array(allEntries.length)
for (let i = 0; i < allEntries.length; i++) {
  const e = allEntries[i]!
  let uIdx = uniqueMap.get(e.sig)
  if (uIdx === undefined) {
    uIdx = uniqueSprites.length
    uniqueMap.set(e.sig, uIdx)
    uniqueSprites.push(e.sprite)
  }
  entryToUnique[i] = uIdx
}

const { width, height, positions, pixels } = packSprites(uniqueSprites)
await mkdir(outDir, { recursive: true })
const tmpPng = resolve(outDir, '.world-vfx.tmp.png')
const outWebp = resolve(outDir, 'world-vfx.webp')
await Bun.write(tmpPng, png.sync.write({ width, height, data: pixels }))
const enc = Bun.spawnSync(['cwebp', '-quiet', '-lossless', '-z', '6', tmpPng, '-o', outWebp], { stdout: 'inherit', stderr: 'inherit' })
await rm(tmpPng, { force: true })
if (enc.exitCode !== 0) throw new Error('cwebp lossless encoding failed for world-vfx.webp')

// Also export the 5 original 1998 Settlers III mouse cursors from DAT 04 (sequences 13..17).
const cursorDir = resolve(root, 'public/images/cursors')
await mkdir(cursorDir, { recursive: true })
const dat04 = (await getDat(4))!.reader
const CURSOR_SPECS: readonly [string, number][] = [
  ['pointer', 13],
  ['build', 14],
  ['move', 15],
  ['attack', 16],
  ['invalid', 17],
]
for (const [name, seq] of CURSOR_SPECS) {
  if (!dat04.has(seq, 0x106)) continue
  const starts = dat04.frames(seq, 0x106)
  if (!starts.length) continue
  const sp = dat04.decode(starts[0]!)
  if (sp.width && sp.height) {
    const cursor1x = resolve(cursorDir, `s3-${name}.png`)
    const cursor2x = resolve(cursorDir, `s3-${name}@2x.png`)
    await Bun.write(cursor1x, png.sync.write({ width: sp.width, height: sp.height, data: sp.data }))
    Bun.spawnSync([
      'ffmpeg', '-y', '-loglevel', 'error', '-i', cursor1x,
      '-filter_complex', '[0:v]split[rgb][a];[rgb]format=rgb24,xbr=2[rgb2];[a]alphaextract,format=rgb24,xbr=2,format=gray[a2];[rgb2][a2]alphamerge',
      '-pix_fmt', 'rgba', '-compression_level', '9', cursor2x,
    ], { stdout: 'ignore', stderr: 'ignore' })
  }
}

// Export all 32 authentic 1998/1999 Roman (DAT 14), Egyptian (DAT 24), Asian (DAT 34) & Amazon (DAT 44) divine spell medallions (36x24 GUI sprites -> crisp WebP).
const spellIconDir = resolve(root, 'public/images/hud-hd/spells')
await mkdir(spellIconDir, { recursive: true })
const SPELL_MEDALLIONS: readonly [string, number, number, boolean?][] = [
  ['roman-eye', 14, 246],
  ['irrigate', 14, 249],
  ['green-thumb', 14, 252],
  ['defeatism', 14, 255],
  ['gifts', 14, 258],
  ['gilding', 14, 261],
  ['curse-mountain', 14, 264],
  ['defect', 14, 267],
  ['horus-heat', 24, 246, true],
  ['siphon-swamp', 24, 249, true],
  ['fish-to-meat', 24, 252, true],
  ['forest-fire', 24, 255, true],
  ['egyptian-gifts', 24, 258, true],
  ['strengthen-soldiers', 24, 261, true],
  ['banning-foes', 24, 264, true],
  ['bowmen-to-bordermen', 24, 267, true],
  ['melting-snow', 34, 255, true],
  ['stone-curse', 34, 258, true],
  ['flood-of-fish', 34, 261, true],
  ['asian-gifts', 34, 264, true],
  ['stone-to-iron', 34, 267, true],
  ['chih-yus-shield', 34, 270, true],
  ['motivate-swordsmen', 34, 273, true],
  ['rushed-reinforcements', 34, 276, true],
  ['amazon-eye', 44, 249],
  ['summon-forest', 44, 252],
  ['freeze-foes', 44, 255],
  ['send-goods', 44, 258],
  ['amazon-gifts', 44, 261],
  ['remove-gold', 44, 264],
  ['call-goods', 44, 267],
  ['destroy-arrows', 44, 270],
]
const guiMaps = JSON.parse(new TextDecoder().decode(localMap.stdout)).datFileMappings as ({ guiMapping?: number[] } | null)[]
for (const [slug, file, goldGui, preferGog] of SPELL_MEDALLIONS) {
  const loaded = await getDat(file, !!preferGog)
  if (!loaded) continue
  const { reader, fromGog } = loaded
  const actual = fromGog ? goldGui : (guiMaps[file]?.guiMapping?.[goldGui] ?? goldGui)
  if (actual < 0 || !reader.has(actual, 0x11306)) continue
  const starts = reader.frames(actual, 0x11306)
  if (!starts.length) continue
  const sp = reader.decode(starts[0]!, '565', 'gui')
  if (!sp.width || !sp.height) continue
  const tmpSpellPng = resolve(spellIconDir, `.${slug}.tmp.png`)
  const tmpSpell3xPng = resolve(spellIconDir, `.${slug}.3x.tmp.png`)
  const outSpellWebp = resolve(spellIconDir, `${slug}.webp`)
  await Bun.write(tmpSpellPng, png.sync.write({ width: sp.width, height: sp.height, data: sp.data }))
  Bun.spawnSync(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmpSpellPng, '-vf', 'format=rgb24,xbr=3', tmpSpell3xPng], { stdout: 'ignore', stderr: 'ignore' })
  Bun.spawnSync(['cwebp', '-quiet', '-q', '90', '-m', '6', '-sharp_yuv', tmpSpell3xPng, '-o', outSpellWebp], { stdout: 'ignore', stderr: 'ignore' })
  await rm(tmpSpellPng, { force: true })
  await rm(tmpSpell3xPng, { force: true })
}

const byKey = new Map<string, { entry: RawEntry, x: number, y: number }[]>()
for (let i = 0; i < allEntries.length; i++) {
  const entry = allEntries[i]!
  const pos = positions[entryToUnique[i]!]!
  let list = byKey.get(entry.key)
  if (!list) { list = []; byKey.set(entry.key, list) }
  list.push({ entry, x: pos.x, y: pos.y })
}

const groups: (string | number)[][] = []
for (const [key, list] of byKey) {
  list.sort((a, b) => a.entry.frame - b.entry.frame)
  const sample = list[0]!.entry
  const flags = sample.torso ? 1 : 0
  const row: (string | number)[] = [key, flags]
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
console.log(`Built world-vfx overlay atlas: ${allEntries.length} frames (${uniqueSprites.length} unique packed, ${byKey.size} groups), ${width}x${height} -> world-vfx.webp ${(webpBytes / 1024).toFixed(1)} KB, world-vfx-index.packed.json ${(idxBytes / 1024).toFixed(1)} KB`)
