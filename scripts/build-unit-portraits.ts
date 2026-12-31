/**
 * Generates crisp 96×96 Retina xBR-2× lossless WebP unit portrait medallions in
 * `public/images/hud-hd/units/*.webp` directly from the authentic 1998 Settlers III
 * DAT sprites (compositing player-colored grayscale torsos onto full-color bodies
 * inside a carved 1998 blue-slate bevel frame matching `goods/*.webp`).
 */
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { png } from '@stacksjs/ts-png'
import { S3Dat, type Sprite } from './lib/s3-dat'

const root = resolve(import.meta.dir, '..')
const demoGfx = resolve(root, 'storage/reference/demo/Gfx')
const gogGfx = resolve(root, 'storage/reference/gog/Gfx')
const outDir = resolve(root, 'public/images/hud-hd/units')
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
async function getDat(file: number, preferGog = false): Promise<{ reader: S3Dat, fromGog: boolean }> {
  const cached = dats.get(file)
  if (cached) return cached
  const target = `siedler3_${String(file).padStart(2, '0')}.f8007e01f.dat`
  const order: readonly [string, string[], boolean][] = preferGog
    ? [[gogGfx, gogNames, true], [demoGfx, demoNames, false]]
    : [[demoGfx, demoNames, false], [gogGfx, gogNames, true]]
  for (const [dir, list, fromGog] of order) {
    const found = list.find(n => n.toLowerCase() === target)
    if (found) {
      const loaded = { reader: new S3Dat(await readFile(resolve(dir, found))), fromGog }
      dats.set(file, loaded)
      return loaded
    }
  }
  throw new Error(`Missing DAT file ${file}`)
}

interface PortraitSpec {
  id: string
  file: number
  gold: number
  frame: number
  tint: readonly [number, number, number]
  preferGog?: boolean
}

// Player tunic tints (Roman crimson, Egyptian azure, Asian jade, Amazon emerald).
const ROMAN_RED: readonly [number, number, number] = [212, 52, 44]
const EGYPT_BLUE: readonly [number, number, number] = [56, 134, 224]
const ASIAN_TEAL: readonly [number, number, number] = [44, 184, 136]
const AMAZON_GREEN: readonly [number, number, number] = [108, 196, 68]

const SPECS: readonly PortraitSpec[] = [
  // Combat, specialists, siege & ships (default Roman / shared)
  { id: 'swordsman', file: 12, gold: 9, frame: 0, tint: ROMAN_RED },
  { id: 'pikeman', file: 12, gold: 15, frame: 0, tint: ROMAN_RED },
  { id: 'bowman', file: 12, gold: 21, frame: 0, tint: ROMAN_RED },
  { id: 'priest', file: 11, gold: 195, frame: 0, tint: ROMAN_RED },
  { id: 'geologist', file: 11, gold: 199, frame: 0, tint: ROMAN_RED },
  { id: 'pioneer', file: 11, gold: 204, frame: 0, tint: ROMAN_RED },
  { id: 'thief', file: 11, gold: 232, frame: 0, tint: ROMAN_RED },
  { id: 'catapult', file: 12, gold: 0, frame: 0, tint: ROMAN_RED },
  { id: 'ballista', file: 22, gold: 1, frame: 0, tint: EGYPT_BLUE, preferGog: true },
  { id: 'cannon', file: 32, gold: 1, frame: 0, tint: ASIAN_TEAL, preferGog: true },
  { id: 'war-gong', file: 42, gold: 7, frame: 0, tint: AMAZON_GREEN },
  { id: 'ferry', file: 36, gold: 7, frame: 0, tint: ROMAN_RED, preferGog: true },
  { id: 'cargo', file: 36, gold: 3, frame: 0, tint: ROMAN_RED, preferGog: true },
  // Civilian professions (authentic 1998 DAT 11)
  { id: 'carrier', file: 11, gold: 2, frame: 0, tint: ROMAN_RED },
  { id: 'digger', file: 11, gold: 13, frame: 0, tint: ROMAN_RED },
  { id: 'builder', file: 11, gold: 21, frame: 0, tint: ROMAN_RED },
  { id: 'woodcutter', file: 11, gold: 29, frame: 0, tint: ROMAN_RED },
  { id: 'forester', file: 11, gold: 34, frame: 0, tint: ROMAN_RED },
  { id: 'stonecutter', file: 11, gold: 24, frame: 0, tint: ROMAN_RED },
  { id: 'farmer', file: 11, gold: 90, frame: 0, tint: ROMAN_RED },
  { id: 'fisher', file: 11, gold: 100, frame: 0, tint: ROMAN_RED },
  { id: 'smith', file: 11, gold: 47, frame: 0, tint: ROMAN_RED },
  { id: 'baker', file: 11, gold: 128, frame: 0, tint: ROMAN_RED },
  { id: 'miner', file: 11, gold: 202, frame: 0, tint: ROMAN_RED },
  { id: 'healer', file: 11, gold: 188, frame: 0, tint: ROMAN_RED },
  { id: 'waterworker', file: 11, gold: 156, frame: 0, tint: ROMAN_RED },
  { id: 'melter', file: 11, gold: 65, frame: 0, tint: ROMAN_RED },
  { id: 'miller', file: 11, gold: 69, frame: 0, tint: ROMAN_RED },
  { id: 'charcoal', file: 11, gold: 181, frame: 0, tint: ROMAN_RED },
  // Amazon-specific combat, specialists & ships (authentic 1998 DAT 41, 42, 46)
  { id: 'amazon-swordsman', file: 42, gold: 9, frame: 0, tint: AMAZON_GREEN },
  { id: 'amazon-pikeman', file: 42, gold: 15, frame: 0, tint: AMAZON_GREEN },
  { id: 'amazon-bowman', file: 42, gold: 21, frame: 0, tint: AMAZON_GREEN },
  { id: 'amazon-priest', file: 41, gold: 202, frame: 0, tint: AMAZON_GREEN },
  { id: 'amazon-geologist', file: 41, gold: 206, frame: 0, tint: AMAZON_GREEN },
  { id: 'amazon-pioneer', file: 41, gold: 211, frame: 0, tint: AMAZON_GREEN },
  { id: 'amazon-thief', file: 41, gold: 344, frame: 0, tint: AMAZON_GREEN },
  { id: 'amazon-ferry', file: 46, gold: 7, frame: 0, tint: AMAZON_GREEN },
  { id: 'amazon-cargo', file: 46, gold: 3, frame: 0, tint: AMAZON_GREEN },
  // Egyptian-specific combat, specialists & ships (authentic 1998 GOG DAT 21, 22, 36)
  { id: 'egyptian-swordsman', file: 22, gold: 14, frame: 0, tint: EGYPT_BLUE, preferGog: true },
  { id: 'egyptian-pikeman', file: 22, gold: 17, frame: 0, tint: EGYPT_BLUE, preferGog: true },
  { id: 'egyptian-bowman', file: 22, gold: 20, frame: 0, tint: EGYPT_BLUE, preferGog: true },
  { id: 'egyptian-priest', file: 21, gold: 183, frame: 0, tint: EGYPT_BLUE, preferGog: true },
  { id: 'egyptian-geologist', file: 21, gold: 37, frame: 0, tint: EGYPT_BLUE, preferGog: true },
  { id: 'egyptian-pioneer', file: 21, gold: 192, frame: 0, tint: EGYPT_BLUE, preferGog: true },
  { id: 'egyptian-thief', file: 21, gold: 220, frame: 0, tint: EGYPT_BLUE, preferGog: true },
  { id: 'egyptian-ferry', file: 36, gold: 15, frame: 0, tint: EGYPT_BLUE, preferGog: true },
  { id: 'egyptian-cargo', file: 36, gold: 11, frame: 0, tint: EGYPT_BLUE, preferGog: true },
  // Asian-specific combat, specialists & ships (authentic 1998 GOG DAT 31, 32, 36)
  { id: 'asian-swordsman', file: 32, gold: 9, frame: 0, tint: ASIAN_TEAL, preferGog: true },
  { id: 'asian-pikeman', file: 32, gold: 15, frame: 0, tint: ASIAN_TEAL, preferGog: true },
  { id: 'asian-bowman', file: 32, gold: 21, frame: 0, tint: ASIAN_TEAL, preferGog: true },
  { id: 'asian-priest', file: 31, gold: 201, frame: 0, tint: ASIAN_TEAL, preferGog: true },
  { id: 'asian-geologist', file: 31, gold: 37, frame: 0, tint: ASIAN_TEAL, preferGog: true },
  { id: 'asian-pioneer', file: 31, gold: 210, frame: 0, tint: ASIAN_TEAL, preferGog: true },
  { id: 'asian-thief', file: 31, gold: 238, frame: 0, tint: ASIAN_TEAL, preferGog: true },
  { id: 'asian-ferry', file: 36, gold: 19, frame: 0, tint: ASIAN_TEAL, preferGog: true },
  { id: 'asian-cargo', file: 36, gold: 23, frame: 0, tint: ASIAN_TEAL, preferGog: true },
]

function compositeBodyAndTorso(body: Sprite, torso: Sprite | null, tint: readonly [number, number, number]): { width: number, height: number, data: Uint8Array } {
  const minX = torso ? Math.min(body.offsetX, torso.offsetX) : body.offsetX
  const minY = torso ? Math.min(body.offsetY, torso.offsetY) : body.offsetY
  const maxX = torso ? Math.max(body.offsetX + body.width, torso.offsetX + torso.width) : body.offsetX + body.width
  const maxY = torso ? Math.max(body.offsetY + body.height, torso.offsetY + torso.height) : body.offsetY + body.height
  const w = Math.max(1, maxX - minX)
  const h = Math.max(1, maxY - minY)
  const out = new Uint8Array(w * h * 4)

  // Draw tinted torso first so opaque body pixels take authentic Settlers III precedence.
  if (torso) {
    const ox = torso.offsetX - minX
    const oy = torso.offsetY - minY
    for (let y = 0; y < torso.height; y++) {
      for (let x = 0; x < torso.width; x++) {
        const si = (y * torso.width + x) * 4
        const a = torso.data[si + 3]!
        if (!a) continue
        const shade = torso.data[si]! / 255
        const di = ((y + oy) * w + (x + ox)) * 4
        out[di] = Math.min(255, Math.round(tint[0] * shade * 1.15))
        out[di + 1] = Math.min(255, Math.round(tint[1] * shade * 1.15))
        out[di + 2] = Math.min(255, Math.round(tint[2] * shade * 1.15))
        out[di + 3] = 255
      }
    }
  }

  const bx = body.offsetX - minX
  const by = body.offsetY - minY
  for (let y = 0; y < body.height; y++) {
    for (let x = 0; x < body.width; x++) {
      const si = (y * body.width + x) * 4
      const a = body.data[si + 3]!
      if (!a) continue
      const di = ((y + by) * w + (x + bx)) * 4
      out[di] = body.data[si]!
      out[di + 1] = body.data[si + 1]!
      out[di + 2] = body.data[si + 2]!
      out[di + 3] = a
    }
  }
  return { width: w, height: h, data: out }
}

function renderPortraitTile(src: { width: number, height: number, data: Uint8Array }): Uint8Array {
  const SIZE = 48
  const out = new Uint8Array(SIZE * SIZE * 4)
  // Carved 1998 dark blue-slate plaque with subtle metallic gold bevel.
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4
      const border = x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1
      const innerBevel = x === 1 || y === 1 || x === SIZE - 2 || y === SIZE - 2
      if (border) {
        const hi = x === 0 || y === 0
        out[i] = hi ? 156 : 58
        out[i + 1] = hi ? 128 : 48
        out[i + 2] = hi ? 68 : 30
        out[i + 3] = 255
      }
      else if (innerBevel) {
        const hi = x === 1 || y === 1
        out[i] = hi ? 68 : 16
        out[i + 1] = hi ? 92 : 24
        out[i + 2] = hi ? 114 : 34
        out[i + 3] = 255
      }
      else {
        const t = y / SIZE
        const radial = Math.hypot((x - SIZE / 2) / (SIZE / 2), (y - SIZE / 2) / (SIZE / 2))
        const shade = Math.max(0.65, 1.08 - radial * 0.32)
        out[i] = Math.round((28 - t * 12) * shade)
        out[i + 1] = Math.round((44 - t * 16) * shade)
        out[i + 2] = Math.round((60 - t * 18) * shade)
        out[i + 3] = 255
      }
    }
  }

  // Aspect-fit sprite inside a 40×40 inner safe box (nearest-neighbor when upscaling small pixel sprites, box-averaged when downscaling large ships).
  const pad = 4
  const maxDim = SIZE - pad * 2
  const scale = Math.min(maxDim / src.width, maxDim / src.height, 1.35)
  const dstW = Math.max(1, Math.round(src.width * scale))
  const dstH = Math.max(1, Math.round(src.height * scale))
  const offX = Math.floor((SIZE - dstW) / 2)
  const offY = Math.floor((SIZE - dstH) / 2)

  for (let dy = 0; dy < dstH; dy++) {
    const sy0 = Math.floor((dy / dstH) * src.height)
    const sy1 = Math.max(sy0 + 1, Math.floor(((dy + 1) / dstH) * src.height))
    for (let dx = 0; dx < dstW; dx++) {
      const sx0 = Math.floor((dx / dstW) * src.width)
      const sx1 = Math.max(sx0 + 1, Math.floor(((dx + 1) / dstW) * src.width))
      let r = 0, g = 0, b = 0, a = 0, hits = 0, total = 0
      for (let sy = sy0; sy < sy1 && sy < src.height; sy++) {
        for (let sx = sx0; sx < sx1 && sx < src.width; sx++) {
          const si = (sy * src.width + sx) * 4
          total++
          const sa = src.data[si + 3]!
          if (sa > 0) {
            r += src.data[si]!
            g += src.data[si + 1]!
            b += src.data[si + 2]!
            a += sa
            hits++
          }
        }
      }
      if (!hits) continue
      const alpha = (a / Math.max(1, total)) / 255
      const sr = r / hits, sg = g / hits, sb = b / hits
      const di = ((dy + offY) * SIZE + (dx + offX)) * 4
      out[di] = Math.round(sr * alpha + out[di]! * (1 - alpha))
      out[di + 1] = Math.round(sg * alpha + out[di + 1]! * (1 - alpha))
      out[di + 2] = Math.round(sb * alpha + out[di + 2]! * (1 - alpha))
      out[di + 3] = 255
    }
  }
  return out
}

await mkdir(outDir, { recursive: true })
let totalBytes = 0
for (const spec of SPECS) {
  const { reader, fromGog } = await getDat(spec.file, !!spec.preferGog)
  const actual = fromGog ? spec.gold : (mappings[spec.file]?.settlersMapping?.[spec.gold] ?? spec.gold)
  if (actual < 0) throw new Error(`Missing unit portrait source for ${spec.id}`)
  const bodyAt = reader.frames(actual)[spec.frame]
  if (bodyAt === undefined) throw new Error(`Missing unit portrait frame for ${spec.id}`)
  const body = reader.decode(bodyAt)
  let torso: Sprite | null = null
  if (reader.has(actual, 0x3112)) {
    const tAt = reader.frames(actual, 0x3112)[spec.frame]
    if (tAt !== undefined) torso = reader.decode(tAt, 'torso')
  }
  const sprite = compositeBodyAndTorso(body, torso, spec.tint)
  const pixels = renderPortraitTile(sprite)
  const tmpPng = resolve(outDir, `.${spec.id}.tmp.png`)
  const tmp2xPng = resolve(outDir, `.${spec.id}.2x.tmp.png`)
  const outWebp = resolve(outDir, `${spec.id}.webp`)
  await Bun.write(tmpPng, png.sync.write({ width: 48, height: 48, data: Buffer.from(pixels) }))
  const up = Bun.spawnSync(['ffmpeg', '-y', '-loglevel', 'error', '-i', tmpPng, '-vf', 'format=rgb24,xbr=2', tmp2xPng], { stdout: 'inherit', stderr: 'inherit' })
  await rm(tmpPng, { force: true })
  if (up.exitCode !== 0) throw new Error(`ffmpeg xbr=2 failed for unit portrait ${spec.id}`)
  const enc = Bun.spawnSync(['cwebp', '-quiet', '-q', '90', '-m', '6', '-sharp_yuv', tmp2xPng, '-o', outWebp], { stdout: 'inherit', stderr: 'inherit' })
  await rm(tmp2xPng, { force: true })
  if (enc.exitCode !== 0) throw new Error(`cwebp failed for unit portrait ${spec.id}`)
  totalBytes += Bun.file(outWebp).size
}
console.log(`Built ${SPECS.length} authentic 1998 unit portraits in public/images/hud-hd/units/ (${(totalBytes / 1024).toFixed(1)} KB total)`)
