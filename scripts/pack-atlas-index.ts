#!/usr/bin/env bun
/**
 * Packs public/assets/settlers-original/atlas-index.json (~1.9 MB verbose JSON)
 * into a lossless columnar runtime index at public/images/atlas/atlas-index.packed.json
 * (~320 KB raw, ~60 KB gzipped) for 5x faster JSON parse and smaller web/desktop transfers.
 *
 * The canonical provenance-checked public/assets/settlers-original/atlas-index.json
 * is left untouched.
 */
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { AtlasFrame } from '@stacksjs/ts-game-engine/rendering/assets'

export interface PackedAtlasIndex {
  version: number
  format: 'columnar-v1'
  atlas: string
  width: number
  height: number
  playerSlots: unknown
  /**
   * Each entry is [key, mode, ...ints].
   * mode >= 0: uniform layer flags across every frame in the group; 6 ints per frame [x, y, w, h, ox, oy].
   * mode === -1: per-frame flags; 7 ints per frame [x, y, w, h, ox, oy, frameFlags].
   * Flag bits: 1 = torso present (`torso:${key}`), 2 = torso explicitly null,
   *            4 = shadow present (`shadow:${key}`), 8 = shadow explicitly null.
   */
  groups: (string | number)[][]
}

function frameFlags(f: AtlasFrame): number {
  let flags = 0
  if (typeof f.torso === 'string') flags |= 1
  else if (f.torso === null) flags |= 2
  if (typeof f.shadow === 'string') flags |= 4
  else if (f.shadow === null) flags |= 8
  return flags
}

export function packAtlasIndex(manifest: {
  version: number
  atlas: string
  width: number
  height: number
  playerSlots: unknown
  sprites: readonly AtlasFrame[]
}): PackedAtlasIndex {
  const byKey = new Map<string, AtlasFrame[]>()
  for (let i = 0; i < manifest.sprites.length; i++) {
    const f = manifest.sprites[i]!
    let list = byKey.get(f.key)
    if (!list) { list = []; byKey.set(f.key, list) }
    list.push(f)
  }
  const groups: (string | number)[][] = []
  for (const [key, list] of byKey) {
    list.sort((a, b) => a.frame - b.frame)
    const firstFlag = frameFlags(list[0]!)
    let uniform = true
    for (let i = 1; i < list.length; i++) {
      if (frameFlags(list[i]!) !== firstFlag) { uniform = false; break }
    }
    const row: (string | number)[] = [key, uniform ? firstFlag : -1]
    if (uniform) {
      for (let i = 0; i < list.length; i++) {
        const f = list[i]!
        row.push(f.x, f.y, f.width, f.height, f.offsetX, f.offsetY)
      }
    }
    else {
      for (let i = 0; i < list.length; i++) {
        const f = list[i]!
        row.push(f.x, f.y, f.width, f.height, f.offsetX, f.offsetY, frameFlags(f))
      }
    }
    groups.push(row)
  }
  return {
    version: manifest.version,
    format: 'columnar-v1',
    atlas: manifest.atlas,
    width: manifest.width,
    height: manifest.height,
    playerSlots: manifest.playerSlots,
    groups,
  }
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, '..')
  const srcPath = resolve(root, 'public/assets/settlers-original/atlas-index.json')
  const outPath = resolve(root, 'public/images/atlas/atlas-index.packed.json')
  const raw = await Bun.file(srcPath).text()
  const manifest = JSON.parse(raw)
  const packed = JSON.stringify(packAtlasIndex(manifest))
  mkdirSync(dirname(outPath), { recursive: true })
  await Bun.write(outPath, packed)
  const rawGz = Bun.gzipSync(raw).byteLength
  const packedGz = Bun.gzipSync(packed).byteLength
  console.log(
    `Packed atlas-index: ${(raw.length / 1024).toFixed(1)} KB -> ${(packed.length / 1024).toFixed(1)} KB raw `
    + `(-${((1 - packed.length / raw.length) * 100).toFixed(1)}%), `
    + `${(rawGz / 1024).toFixed(1)} KB -> ${(packedGz / 1024).toFixed(1)} KB gz `
    + `(-${((1 - packedGz / rawGz) * 100).toFixed(1)}%)`,
  )
}
