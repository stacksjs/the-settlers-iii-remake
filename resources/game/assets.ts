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
export interface Atlas { image: HTMLImageElement | ImageBitmap, frames: Map<string, AtlasFrame[]>, playerSlots: PlayerSlotCatalog, overlay?: AtlasOverlay | null }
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
/** Original data is converted at build time. Missing assets are a visible startup error. */
export async function loadOriginalAssets(lifetime?: AbortSignal): Promise<Atlas> {
  const deadline = AbortSignal.timeout(60000)
  const signal = lifetime ? AbortSignal.any([lifetime, deadline]) : deadline
  const response = await fetch('/assets/settlers-original/atlas-index.json', { cache: 'no-cache', signal })
  if (!response.ok) throw new Error('Original game assets are missing. Run bun run assets:import before starting the game.')
  const manifest = await response.json() as { version: number, atlas: string, width: number, height: number, sprites: AtlasFrame[], playerSlots: unknown }
  if (manifest?.version !== 3 || !/^sprites\.[a-f0-9]{64}\.png$/.test(manifest.atlas) || !Array.isArray(manifest.sprites)) throw new Error('The game asset manifest is invalid.')
  const frames = indexAtlasFrames(manifest.sprites, manifest.width, manifest.height)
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
      try {
        const imgResponse = await fetch(candidateUrl, { cache: 'force-cache', signal })
        if (!imgResponse.ok) continue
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
  return { image, frames, playerSlots }
}
