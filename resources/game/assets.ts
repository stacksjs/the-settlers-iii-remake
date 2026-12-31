import { REFERENCE_TERRAIN } from './reference-terrain'
import { materialKey } from './engine/landscapes'
import type { PlayerSlotCatalog } from './player-colors'
import { isPlayerSprite, validatePlayerSlotCatalog } from './player-colors'
import { geologistImages } from './geologist-images'
import { surveySigns } from './survey-signs'
import { borderPostImage } from './border-posts'
import { arrowImages } from './arrow-images'

export interface AtlasFrame { key: string, frame: number, x: number, y: number, width: number, height: number, offsetX: number, offsetY: number, torso?: string | null, shadow?: string | null }
export interface AtlasOverlay { image: CanvasImageSource, frames: Map<string, AtlasFrame[]> }
export interface Atlas { image: HTMLImageElement | ImageBitmap, frames: Map<string, AtlasFrame[]>, playerSlots: PlayerSlotCatalog, overlay?: AtlasOverlay | null, overlays?: AtlasOverlay[] }

interface PackedAtlasManifest {
  version: number
  format: 'columnar-v1'
  atlas: string
  width: number
  height: number
  playerSlots: unknown
  groups: (string | number)[][]
}

/** Unpacks a compact columnar runtime atlas index back into standard AtlasFrame records. */
export function unpackPackedAtlasIndex(packed: PackedAtlasManifest): AtlasFrame[] {
  const sprites: AtlasFrame[] = []
  const groups = packed.groups
  for (let g = 0; g < groups.length; g++) {
    const row = groups[g]!
    const key = row[0] as string
    const mode = row[1] as number
    const stride = mode === -1 ? 7 : 6
    const torsoName = `torso:${key}`
    const shadowName = `shadow:${key}`
    for (let i = 2, frame = 0; i < row.length; i += stride, frame++) {
      const flags = mode === -1 ? (row[i + 6] as number) : mode
      const entry: AtlasFrame = {
        key,
        frame,
        x: row[i] as number,
        y: row[i + 1] as number,
        width: row[i + 2] as number,
        height: row[i + 3] as number,
        offsetX: row[i + 4] as number,
        offsetY: row[i + 5] as number,
      }
      if (flags & 1) entry.torso = torsoName
      else if (flags & 2) entry.torso = null
      if (flags & 4) entry.shadow = shadowName
      else if (flags & 8) entry.shadow = null
      sprites.push(entry)
    }
  }
  return sprites
}
/** Index original layers once for the browser and build verifier. */
export function indexAtlasFrames(sprites: readonly AtlasFrame[], width: number, height: number): Map<string, AtlasFrame[]> {
  // Match the published PNG decoder's 256 MiB per-buffer RGBA ceiling.
  if (!Array.isArray(sprites) || sprites.length > 100000 || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width * height > 67_108_864) throw new Error('Invalid original atlas dimensions or frame count')
  const frames = new Map<string, AtlasFrame[]>()
  for (let i = 0; i < sprites.length; i++) {
    const frame = sprites[i]!
    if (!frame || typeof frame.key !== 'string' || !frame.key || frame.key.length > 128
      || !Number.isInteger(frame.frame) || frame.frame < 0
      || !Number.isInteger(frame.x) || !Number.isInteger(frame.y)
      || !Number.isInteger(frame.width) || !Number.isInteger(frame.height)
      || !Number.isInteger(frame.offsetX) || !Number.isInteger(frame.offsetY)
      || frame.x < 0 || frame.y < 0 || frame.width < 0 || frame.height < 0
      || !frame.width !== !frame.height
      || frame.x + frame.width > width || frame.y + frame.height > height
      || frame.offsetX < -32768 || frame.offsetX > 32767 || frame.offsetY < -32768 || frame.offsetY > 32767)
      throw new Error('Invalid original atlas frame bounds')
    let group = frames.get(frame.key)
    if (!group) { group = []; frames.set(frame.key, group) }
    group.push(frame)
  }
  for (const group of frames.values()) {
    group.sort((a, b) => a.frame - b.frame)
    for (let i = 0; i < group.length; i++) if (group[i]!.frame !== i) throw new Error('Original atlas frame sequence is ambiguous')
  }
  for (let i = 0; i < sprites.length; i++) {
    const frame = sprites[i]!, key = frame.key, index = frame.frame, playerSprite = isPlayerSprite(key)
    const torso = frame.torso
    if (playerSprite && torso === undefined) throw new Error('Original torso-layer metadata is missing')
    if (torso !== undefined && torso !== null) {
      if (typeof torso !== 'string' || torso !== `torso:${key}`) throw new Error('Invalid original torso reference')
      const mask = frames.get(torso)?.[index]
      if (!mask || mask.torso || mask.shadow) throw new Error('Original torso layer is missing')
    }
    if (key.startsWith('torso:')) {
      const body = frames.get(key.slice(6))?.[index]
      if (!body || body.torso !== key) throw new Error('Original torso layer has no matching body')
    }
    const shadow = frame.shadow
    if (playerSprite && shadow === undefined) throw new Error('Original shadow-layer metadata is missing')
    if (shadow !== undefined && shadow !== null) {
      if (typeof shadow !== 'string' || shadow !== `shadow:${key}`) throw new Error('Invalid original shadow reference')
      const mask = frames.get(shadow)?.[index]
      if (!mask || mask.torso || mask.shadow) throw new Error('Original shadow layer is missing')
    }
    if (key.startsWith('shadow:')) {
      const body = frames.get(key.slice(7))?.[index]
      if (!body || body.shadow !== key) throw new Error('Original shadow layer has no matching body')
    }
  }
  return frames
}
/**
 * Loads a secondary columnar-packed WebP overlay atlas (`specialists`, `world-vfx`,
 * or on-demand `amazon-extras`). Fails softly to `null` when unavailable so startup
 * and headless unit mocks never block.
 */
export async function loadPackedOverlay(indexUrl: string, lifetime?: AbortSignal): Promise<AtlasOverlay | null> {
  if (typeof fetch !== 'function') return null
  const deadline = AbortSignal.timeout(30000)
  const signal = lifetime ? AbortSignal.any([lifetime, deadline]) : deadline
  try {
    const idxRes = await fetch(indexUrl, { cache: 'no-cache', signal })
    if (!idxRes.ok) return null
    const packed = await idxRes.json() as PackedAtlasManifest
    if (packed?.format !== 'columnar-v1' || !Array.isArray(packed.groups) || !packed.width || !packed.height || !packed.atlas) return null
    const sprites = unpackPackedAtlasIndex(packed)
    const frames = new Map<string, AtlasFrame[]>()
    for (let i = 0; i < sprites.length; i++) {
      const f = sprites[i]!
      let group = frames.get(f.key)
      if (!group) { group = []; frames.set(f.key, group) }
      group.push(f)
    }
    const imgUrl = `/images/atlas/${packed.atlas}?v=${packed.width}x${packed.height}x${packed.groups.length}`
    const dimsMatch = (img: HTMLImageElement | ImageBitmap): boolean => {
      const w = 'naturalWidth' in img ? img.naturalWidth : img.width
      const h = 'naturalHeight' in img ? img.naturalHeight : img.height
      return w === packed.width && h === packed.height
    }
    let image: HTMLImageElement | ImageBitmap | null = null
    if (typeof createImageBitmap === 'function') {
      for (const mode of ['force-cache', 'reload'] as const) {
        try {
          const res = await fetch(imgUrl, { cache: mode, signal })
          if (!res.ok) continue
          const bitmap = await createImageBitmap(await res.blob())
          if (signal.aborted) { bitmap.close(); return null }
          if (dimsMatch(bitmap)) { image = bitmap; break }
          bitmap.close()
        }
        catch { image = null }
      }
    }
    if (!image && typeof Image !== 'undefined') {
      const img = new Image()
      img.src = imgUrl
      await img.decode()
      if (signal.aborted) return null
      if (dimsMatch(img)) image = img
    }
    if (!image) return null
    return { image, frames }
  }
  catch {
    return null
  }
}

export const loadSpecialistOverlay = (lifetime?: AbortSignal): Promise<AtlasOverlay | null> =>
  loadPackedOverlay('/images/atlas/specialists-index.packed.json', lifetime)

export const loadWorldVfxOverlay = (lifetime?: AbortSignal): Promise<AtlasOverlay | null> =>
  loadPackedOverlay('/images/atlas/world-vfx-index.packed.json', lifetime)

/** Loaded lazily only when a session includes an Amazon, Egyptian, or Asian civilization. */
export type LazyFactionId = 'amazon' | 'egyptian' | 'asian'
const cachedFactionOverlays = new Map<LazyFactionId, Promise<AtlasOverlay | null>>()
const FACTION_OVERLAY_URLS: Record<LazyFactionId, string> = {
  amazon: '/images/atlas/amazon-extras-index.packed.json',
  egyptian: '/images/atlas/egyptian-faction-index.packed.json',
  asian: '/images/atlas/asian-faction-index.packed.json',
}

export const loadFactionOverlay = (civ: LazyFactionId, lifetime?: AbortSignal): Promise<AtlasOverlay | null> => {
  let pending = cachedFactionOverlays.get(civ)
  if (!pending) {
    pending = loadPackedOverlay(FACTION_OVERLAY_URLS[civ], lifetime).then(ov => {
      if (!ov) cachedFactionOverlays.delete(civ)
      return ov
    })
    cachedFactionOverlays.set(civ, pending)
  }
  return pending
}

export const loadAmazonOverlay = (lifetime?: AbortSignal): Promise<AtlasOverlay | null> =>
  loadFactionOverlay('amazon', lifetime)

export const loadEgyptianOverlay = (lifetime?: AbortSignal): Promise<AtlasOverlay | null> =>
  loadFactionOverlay('egyptian', lifetime)

export const loadAsianOverlay = (lifetime?: AbortSignal): Promise<AtlasOverlay | null> =>
  loadFactionOverlay('asian', lifetime)

/** Warms HTTP cache & off-main-thread createImageBitmap() decode on button hover/focus for 0 ms civ switches. */
export function prefetchFactionOverlay(civ: string): void {
  if (civ === 'egyptian' || civ === 'asian' || civ === 'amazon') {
    void loadFactionOverlay(civ).catch(() => null)
  }
}

/** Original data is converted at build time. Missing assets are a visible startup error. */
export async function loadOriginalAssets(lifetime?: AbortSignal): Promise<Atlas> {
  const deadline = AbortSignal.timeout(60000)
  const signal = lifetime ? AbortSignal.any([lifetime, deadline]) : deadline
  const specialistPromise = loadSpecialistOverlay(lifetime).catch(() => null)
  const worldVfxPromise = loadWorldVfxOverlay(lifetime).catch(() => null)
  let manifest: { version: number, format?: string, atlas: string, width: number, height: number, sprites?: AtlasFrame[], groups?: (string | number)[][], playerSlots: unknown } | null = null
  for (const url of ['/images/atlas/atlas-index.packed.json', '/assets/settlers-original/atlas-index.json']) {
    const response = await fetch(url, { cache: url.includes('packed') ? 'force-cache' : 'no-cache', signal })
    if (!response.ok) continue
    manifest = await response.json()
    break
  }
  if (!manifest) throw new Error('Original game assets are missing. Run bun run assets:import before starting the game.')
  const sprites = manifest.format === 'columnar-v1' && Array.isArray(manifest.groups)
    ? unpackPackedAtlasIndex(manifest as PackedAtlasManifest)
    : manifest.sprites
  if (manifest?.version !== 3 || !/^sprites\.[a-f0-9]{64}\.png$/.test(manifest.atlas) || !Array.isArray(sprites)) throw new Error('The game asset manifest is invalid.')
  const frames = indexAtlasFrames(sprites, manifest.width, manifest.height)
  for (const key of REFERENCE_TERRAIN.positions.map((_, image) => materialKey(image))) if (!frames.get(key)?.some(frame => frame.width && frame.height)) throw new Error(`Original terrain material is missing: ${key}`)
  const playerSlots = validatePlayerSlotCatalog(manifest.playerSlots)
  signal.throwIfAborted()
  const atlasUrl = `/assets/settlers-original/${manifest.atlas}`
  const webpAtlasUrl = `/images/atlas/${manifest.atlas.slice(0, -4)}.webp`
  let image: HTMLImageElement | ImageBitmap | null = null
  let decodedWidth = 0
  let decodedHeight = 0
  if (typeof createImageBitmap === 'function') {
    for (const candidateUrl of [webpAtlasUrl, atlasUrl]) {
      const imgResponse = await fetch(candidateUrl, { cache: 'force-cache', signal })
      if (!imgResponse.ok) continue
      try {
        const blob = await imgResponse.blob()
        signal.throwIfAborted()
        const bitmap = await createImageBitmap(blob)
        if (signal.aborted) {
          bitmap.close()
          signal.throwIfAborted()
        }
        image = bitmap
        decodedWidth = bitmap.width
        decodedHeight = bitmap.height
        break
      }
      catch (err) {
        if (signal.aborted) throw err
        // Fall back to next format or HTMLImageElement decoding below.
        image = null
      }
    }
  }
  if (!image) {
    for (const candidateUrl of [webpAtlasUrl, atlasUrl]) {
      const img = new Image()
      const cancel = () => img.removeAttribute('src')
      signal.addEventListener('abort', cancel, { once: true })
      try {
        img.src = candidateUrl
        await img.decode()
        signal.throwIfAborted()
        image = img
        decodedWidth = img.naturalWidth
        decodedHeight = img.naturalHeight
        break
      }
      catch (err) {
        if (signal.aborted) throw err
        if (candidateUrl === atlasUrl) throw err
      }
      finally { signal.removeEventListener('abort', cancel) }
    }
  }
  if (!image) throw new Error('The game atlas could not be loaded.')
  if (decodedWidth !== manifest.width || decodedHeight !== manifest.height) {
    if ('close' in image && typeof image.close === 'function') image.close()
    throw new Error('The game atlas dimensions differ from its manifest.')
  }
  for (const expected of surveySigns) {
    const images = frames.get(expected.key)
    if (images?.length !== expected.frames || images.some((frame, index) => frame.frame !== index || frame.width !== 14 || frame.height !== 24 || frame.offsetX !== -8 || frame.offsetY !== -21))
      throw new Error(`Original survey images are missing or invalid: ${expected.key}`)
  }
  for (const expected of geologistImages) {
    const images = frames.get(expected.key)
    if (images?.length !== expected.frames || images.some((frame, index) => frame.frame !== index)) throw new Error(`Original geologist images are missing or invalid: ${expected.key}`)
  }
  const post = frames.get(borderPostImage.key)
  if (post?.length !== 1 || post[0]!.width !== 9 || post[0]!.height !== 12 || post[0]!.offsetX !== -3 || post[0]!.offsetY !== -8 || post[0]!.torso !== 'torso:border-post') throw new Error('Original territory border post is missing or invalid.')
  for (const expected of arrowImages) {
    const images = frames.get(expected.key)
    if (images?.length !== expected.frames || images.some((frame, index) => frame.frame !== index || frame.shadow !== `shadow:${expected.key}`)) throw new Error(`Original arrow images are missing or invalid: ${expected.key}`)
  }
  const [specialistOverlay, worldVfxOverlay] = await Promise.all([specialistPromise, worldVfxPromise])
  const overlays: AtlasOverlay[] = []
  if (specialistOverlay) overlays.push(specialistOverlay)
  if (worldVfxOverlay) overlays.push(worldVfxOverlay)
  return overlays.length
    ? { image, frames, playerSlots, overlay: specialistOverlay ?? overlays[0]!, overlays }
    : { image, frames, playerSlots }
}
