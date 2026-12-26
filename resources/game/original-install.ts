// Client-side JSettlers-style Original Settlers III Gold / History Edition folder loader.
// Decodes a player's own local Gfx/*.dat, Snd/Siedler3_00.dat, and Map/**/*.map files
// entirely on-device (never uploaded to any server) and persists them in IndexedDB on opt-in.
import type { AtlasFrame, AtlasOverlay } from './assets'
import type { Race } from './engine/faction-names'
import { ORIGINAL_BUILDINGS, ORIGINAL_FACTION_MOVABLES } from './original-catalog'
import { datColorFromName, datIndexFromName, decodeSndBank, type DecodedSprite, S3DatBrowser } from './s3-dat-browser'
import { shadowSequence } from './shadow-images'

export type OriginalMapCategory = 'tutorial' | 'mission' | 'single' | 'multi' | 'user'

export interface OriginalDiscoveredMap {
  id: string
  name: string
  path: string
  category: OriginalMapCategory
  bytes: Uint8Array
}

export interface OriginalInstallSummary {
  edition: string
  datCount: number
  egyptianBuildings: number
  asianBuildings: number
  amazonBuildings: number
  romanBuildings: number
  factionUnits: number
  shipsAndSiege: number
  soundCount: number
  mapCount: number
  spriteFrames: number
}

export interface OriginalInstallBundle {
  version: 1
  summary: OriginalInstallSummary
  atlasWidth: number
  atlasHeight: number
  atlasBlob: Blob | null
  /** Raw RGBA pixels retained for headless/test consumers when canvas encoding is unavailable. */
  atlasPixels?: Uint8ClampedArray
  frames: AtlasFrame[]
  sounds: Record<string, ArrayBuffer>
  maps: OriginalDiscoveredMap[]
}

export interface OriginalInstallStatus {
  ready: boolean
  saved: boolean
  busy: boolean
  problem: string | null
  summary: OriginalInstallSummary | null
  maps: readonly { id: string, name: string, path: string, category: OriginalMapCategory }[]
}

export interface InstallFileLike {
  name: string
  webkitRelativePath?: string
  size: number
  arrayBuffer: () => Promise<ArrayBuffer>
}

const MAX_DAT_BYTES = 64 * 1024 * 1024
const MAX_MAP_BYTES = 4 * 1024 * 1024
const MAX_MAPS = 240
const MAX_OVERLAY_WIDTH = 4096
const MAX_OVERLAY_HEIGHT = 4096

function classifyMapPath(rawPath: string): OriginalMapCategory {
  const lower = rawPath.toLowerCase().replace(/\\/g, '/')
  if (lower.includes('/tutorial/') || lower.startsWith('tutorial/')) return 'tutorial'
  if (lower.includes('/mission/') || lower.includes('/campaign/') || lower.startsWith('mission/')) return 'mission'
  if (lower.includes('/multi/') || lower.startsWith('multi/')) return 'multi'
  if (lower.includes('/single/') || lower.startsWith('single/')) return 'single'
  return 'user'
}

function displayMapTitle(path: string): string {
  const base = path.split(/[/\\]/).pop() ?? path
  return base.replace(/\.(?:map|s3m)$/i, '').replace(/[_-]+/g, ' ').trim() || base
}

interface PendingEntry {
  key: string
  frame: number
  sprite: DecodedSprite
  torso?: string | null
  shadow?: string | null
}

/** Shelf-pack decoded RGBA sprites into a single bounded atlas (<= 4096x4096). */
export function packOverlaySprites(entries: readonly PendingEntry[]): { width: number, height: number, pixels: Uint8ClampedArray, frames: AtlasFrame[] } {
  if (!entries.length) return { width: 0, height: 0, pixels: new Uint8ClampedArray(0), frames: [] }
  // Order tallest first to minimize shelf waste while preserving deterministic layout.
  const order = entries.map((entry, index) => ({ entry, index })).sort((a, b) => (b.entry.sprite.height - a.entry.sprite.height) || (b.entry.sprite.width - a.entry.sprite.width) || (a.index - b.index))
  const placed: { entry: PendingEntry, x: number, y: number }[] = []
  let x = 1, y = 1, rowH = 0, usedW = 0
  for (const { entry } of order) {
    const { width: w, height: h } = entry.sprite
    if (!w || !h) {
      placed.push({ entry, x: 0, y: 0 })
      continue
    }
    if (x + w + 1 > MAX_OVERLAY_WIDTH) {
      x = 1
      y += rowH + 2
      rowH = 0
    }
    if (y + h + 1 > MAX_OVERLAY_HEIGHT) break
    placed.push({ entry, x, y })
    usedW = Math.max(usedW, x + w + 1)
    rowH = Math.max(rowH, h)
    x += w + 2
  }
  // Drop any body sprite whose torso/shadow mask was skipped due to sheet capacity, and vice versa.
  const keptKeys = new Set(placed.map(p => `${p.entry.key}#${p.entry.frame}`))
  const clean = placed.filter(p => {
    if (p.entry.key.startsWith('torso:') && !keptKeys.has(`${p.entry.key.slice(6)}#${p.entry.frame}`)) return false
    if (p.entry.key.startsWith('shadow:') && !keptKeys.has(`${p.entry.key.slice(7)}#${p.entry.frame}`)) return false
    return true
  })
  const cleanSet = new Set(clean.map(p => `${p.entry.key}#${p.entry.frame}`))
  const width = Math.min(MAX_OVERLAY_WIDTH, Math.max(1, usedW))
  const height = Math.min(MAX_OVERLAY_HEIGHT, Math.max(1, y + rowH + 1))
  const pixels = new Uint8ClampedArray(width * height * 4)
  const frames: AtlasFrame[] = []
  for (const p of clean) {
    const { width: sw, height: sh, offsetX, offsetY, data } = p.entry.sprite
    for (let row = 0; row < sh; row++) {
      const srcStart = row * sw * 4
      const dstStart = ((p.y + row) * width + p.x) * 4
      pixels.set(data.subarray(srcStart, srcStart + sw * 4), dstStart)
    }
    const torso = p.entry.torso && cleanSet.has(`${p.entry.torso}#${p.entry.frame}`) ? p.entry.torso : (p.entry.torso !== undefined ? null : undefined)
    const shadow = p.entry.shadow && cleanSet.has(`${p.entry.shadow}#${p.entry.frame}`) ? p.entry.shadow : (p.entry.shadow !== undefined ? null : undefined)
    frames.push({
      key: p.entry.key,
      frame: p.entry.frame,
      x: p.x,
      y: p.y,
      width: sw,
      height: sh,
      offsetX,
      offsetY,
      ...(torso !== undefined ? { torso } : {}),
      ...(shadow !== undefined ? { shadow } : {}),
    })
  }
  // Ensure each key's frame list is contiguous starting at 0.
  const byKey = new Map<string, AtlasFrame[]>()
  for (const f of frames) {
    let list = byKey.get(f.key)
    if (!list) { list = []; byKey.set(f.key, list) }
    list.push(f)
  }
  const validFrames: AtlasFrame[] = []
  for (const list of byKey.values()) {
    list.sort((a, b) => a.frame - b.frame)
    let contiguous = true
    for (let i = 0; i < list.length; i++) if (list[i]!.frame !== i) { contiguous = false; break }
    if (contiguous) validFrames.push(...list)
  }
  return { width, height, pixels, frames: validFrames }
}

async function encodeRgbaToPngBlob(width: number, height: number, pixels: Uint8ClampedArray): Promise<Blob | null> {
  if (!width || !height) return null
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const img = ctx.createImageData(width, height)
      img.data.set(pixels)
      ctx.putImageData(img, 0, 0)
      return await canvas.convertToBlob({ type: 'image/png' })
    }
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const img = ctx.createImageData(width, height)
      img.data.set(pixels)
      ctx.putImageData(img, 0, 0)
      return await new Promise<Blob | null>(resolve => canvas.toBlob(blob => resolve(blob), 'image/png'))
    }
  }
  return null
}

/**
 * Inspect and decode a player's local Settlers III Gold / History Edition / Amazons Demo folder.
 * Runs 100% locally in memory; zero bytes leave the device.
 */
export async function importOriginalFolder(files: readonly InstallFileLike[], signal?: AbortSignal): Promise<OriginalInstallBundle> {
  signal?.throwIfAborted()
  const datReaders = new Map<number, S3DatBrowser>()
  let sndBytes: Uint8Array | null = null
  const maps: OriginalDiscoveredMap[] = []
  const seenMapPaths = new Set<string>()

  for (const file of files) {
    signal?.throwIfAborted()
    const rel = (file.webkitRelativePath || file.name).replace(/\\/g, '/')
    const lower = rel.toLowerCase()
    const baseName = rel.split('/').pop() ?? rel
    const lowerBase = baseName.toLowerCase()

    if (lowerBase === 'siedler3_00.dat' && (lower.includes('/snd/') || lower.startsWith('snd/') || file.size > 1_500_000)) {
      if (file.size <= MAX_DAT_BYTES) {
        const bytes = new Uint8Array(await file.arrayBuffer())
        if (bytes.length >= 0x100 && bytes[0] === 0x04 && bytes[1] === 0x13) {
          // DAT graphic file, not SND
        }
        else {
          sndBytes = bytes
        }
      }
      continue
    }

    const datIndex = datIndexFromName(baseName)
    if (datIndex !== null && file.size > 96 && file.size <= MAX_DAT_BYTES) {
      // Only decode DAT files relevant to buildings, units, ships, and siege.
      if ([10, 11, 12, 13, 20, 21, 22, 23, 30, 31, 32, 33, 36, 40, 41, 42, 43, 46].includes(datIndex)) {
        try {
          const bytes = new Uint8Array(await file.arrayBuffer())
          const reader = new S3DatBrowser(bytes, datColorFromName(baseName))
          datReaders.set(datIndex, reader)
        }
        catch { /* Skip non-matching or damaged DAT */ }
      }
      continue
    }

    if ((lowerBase.endsWith('.map') || lowerBase.endsWith('.s3m')) && file.size > 64 && file.size <= MAX_MAP_BYTES && maps.length < MAX_MAPS) {
      const normalized = rel.replace(/^[^/]+\//, '')
      if (seenMapPaths.has(normalized.toLowerCase())) continue
      seenMapPaths.add(normalized.toLowerCase())
      const bytes = new Uint8Array(await file.arrayBuffer())
      maps.push({
        id: `orig-${maps.length + 1}-${normalized.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}`,
        name: displayMapTitle(normalized),
        path: normalized,
        category: classifyMapPath(normalized),
        bytes,
      })
    }
  }

  if (!datReaders.size && !maps.length && !sndBytes) {
    throw new Error('No Settlers III Gfx (.dat), Snd (Siedler3_00.dat), or Map (.map/.s3m) files were found in that folder.')
  }

  maps.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))

  const entries: PendingEntry[] = []
  const buildingCounts: Record<Race, number> = { roman: 0, egyptian: 0, asian: 0, amazon: 0 }

  // 1. Decode faction buildings (prioritize Egyptian & Asian which are absent from the built-in demo atlas).
  const decodeBuildingSet = (race: Race, includeInOverlay: boolean): void => {
    const prefix = race === 'roman' ? '' : `${race}/`
    for (const [id, refs] of Object.entries(ORIGINAL_BUILDINGS[race])) {
      let decodedAny = false
      for (const [kind, list] of [['building', refs.final], ['site', refs.site]] as const) {
        let frameIndex = 0
        for (const [file, seq, frameNum] of list) {
          const reader = datReaders.get(file)
          if (!reader || !reader.has(seq, 0x106)) continue
          try {
            const starts = reader.frames(seq, 0x106)
            const offset = starts[frameNum]
            if (offset === undefined) continue
            const sprite = reader.decode(offset)
            if (includeInOverlay) entries.push({ key: `${kind}:${prefix}${id}`, frame: frameIndex++, sprite })
            if (kind === 'building') decodedAny = true
          }
          catch { /* Skip individual bad frame */ }
        }
      }
      if (decodedAny) buildingCounts[race]++
    }
  }

  decodeBuildingSet('egyptian', true)
  decodeBuildingSet('asian', true)
  decodeBuildingSet('amazon', false)
  decodeBuildingSet('roman', false)

  // 2. Decode ships, siege, and faction-specific movables (Egyptian, Asian, Amazon ranks 2-3 & strikes, Roman ships/catapult).
  let factionUnits = 0
  let shipsAndSiege = 0

  const addMovable = (key: string, file: number, seq: number, framesSpec: 'all' | readonly number[], playerColored: boolean): boolean => {
    const reader = datReaders.get(file)
    if (!reader || !reader.has(seq, 0x106)) return false
    try {
      const starts = reader.frames(seq, 0x106)
      const selected = framesSpec === 'all' ? starts.map((_, i) => i) : framesSpec
      if (!selected.length) return false
      const hasTorso = playerColored && reader.has(seq, 0x3112)
      const torsoStarts = hasTorso ? reader.frames(seq, 0x3112) : []
      let shadowSeq: number | null = null
      try { shadowSeq = playerColored ? shadowSequence(file, seq) : null } catch { shadowSeq = null }
      const hasShadow = shadowSeq !== null && reader.has(shadowSeq, 0x5982)
      const shadowStarts = hasShadow && shadowSeq !== null ? reader.frames(shadowSeq, 0x5982) : []

      let added = 0
      for (let i = 0; i < selected.length; i++) {
        const frameIdx = selected[i]!
        const bodyAt = starts[frameIdx]
        if (bodyAt === undefined) continue
        const sprite = reader.decode(bodyAt)
        const torsoAt = hasTorso ? torsoStarts[frameIdx] : undefined
        const shadowAt = hasShadow ? shadowStarts[frameIdx] : undefined
        const torsoKey = torsoAt !== undefined ? `torso:${key}` : null
        const shadowKey = shadowAt !== undefined ? `shadow:${key}` : null
        entries.push({
          key,
          frame: added,
          sprite,
          ...(playerColored ? { torso: torsoKey, shadow: shadowKey } : {}),
        })
        if (torsoAt !== undefined && torsoKey) {
          entries.push({ key: torsoKey, frame: added, sprite: reader.decode(torsoAt, 'torso') })
        }
        if (shadowAt !== undefined && shadowKey) {
          entries.push({ key: shadowKey, frame: added, sprite: reader.decode(shadowAt, 'shadow') })
        }
        added++
      }
      return added > 0
    }
    catch {
      return false
    }
  }

  // Prioritize ships & siege first so they always fit inside the overlay atlas.
  for (const race of ['roman', 'egyptian', 'asian', 'amazon'] as const) {
    for (const ref of ORIGINAL_FACTION_MOVABLES[race]) {
      if (!ref.key.startsWith('ship:') && !ref.key.startsWith('siege:')) continue
      if (addMovable(ref.key, ref.file, ref.sequence, ref.frames, false)) shipsAndSiege++
    }
  }
  // Then faction workers, carriers, priests, and rank-1 soldiers, then ranks 2-3 & strikes.
  const priorityMovables = (['egyptian', 'asian', 'amazon'] as const).flatMap(r => ORIGINAL_FACTION_MOVABLES[r]).filter(ref => !ref.key.startsWith('ship:') && !ref.key.startsWith('siege:'))
  const coreFirst = priorityMovables.filter(ref => !ref.key.includes('strike:') && !ref.key.endsWith('-2') && !ref.key.endsWith('-3'))
  const extended = priorityMovables.filter(ref => ref.key.includes('strike:') || ref.key.endsWith('-2') || ref.key.endsWith('-3'))
  for (const ref of [...coreFirst, ...extended]) {
    if (addMovable(ref.key, ref.file, ref.sequence, ref.frames, !!ref.playerColored)) factionUnits++
  }

  const packed = packOverlaySprites(entries)
  const atlasBlob = await encodeRgbaToPngBlob(packed.width, packed.height, packed.pixels)

  let sounds: Record<string, ArrayBuffer> = {}
  if (sndBytes) {
    try { sounds = decodeSndBank(sndBytes) } catch { sounds = {} }
  }

  const hasGoldFactions = buildingCounts.egyptian > 0 && buildingCounts.asian > 0
  const edition = hasGoldFactions
    ? 'Settlers III Gold / History Edition'
    : buildingCounts.amazon > 0
      ? 'Settlers III Amazons Demo'
      : maps.length > 0
        ? 'Original Settlers III Maps'
        : 'Partial Settlers III Files'

  const summary: OriginalInstallSummary = {
    edition,
    datCount: datReaders.size,
    egyptianBuildings: buildingCounts.egyptian,
    asianBuildings: buildingCounts.asian,
    amazonBuildings: buildingCounts.amazon,
    romanBuildings: buildingCounts.roman,
    factionUnits,
    shipsAndSiege,
    soundCount: Object.keys(sounds).length,
    mapCount: maps.length,
    spriteFrames: packed.frames.length,
  }

  return {
    version: 1,
    summary,
    atlasWidth: packed.width,
    atlasHeight: packed.height,
    atlasBlob,
    ...(atlasBlob ? {} : { atlasPixels: packed.pixels }),
    frames: packed.frames,
    sounds,
    maps,
  }
}

/** Decode a persisted or newly imported bundle's PNG Blob into a live browser AtlasOverlay. */
export async function bundleToAtlasOverlay(bundle: OriginalInstallBundle): Promise<AtlasOverlay | null> {
  if (!bundle.atlasBlob || !bundle.frames.length || typeof Image === 'undefined') return null
  const url = URL.createObjectURL(bundle.atlasBlob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const frames = new Map<string, AtlasFrame[]>()
    for (const f of bundle.frames) {
      let group = frames.get(f.key)
      if (!group) { group = []; frames.set(f.key, group) }
      group.push(f)
    }
    return { image, frames }
  }
  finally {
    URL.revokeObjectURL(url)
  }
}

function deviceInstallStorage(action: 'read' | 'keep' | 'remove', bundle?: OriginalInstallBundle): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('settlers-iii-original-install', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('install')
    open.onerror = () => reject(open.error)
    open.onblocked = () => reject(new Error('Device storage is busy in another tab.'))
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('install', action === 'read' ? 'readonly' : 'readwrite')
        const store = tx.objectStore('install')
        const req = action === 'read' ? store.get('gold') : action === 'keep' ? store.put(bundle, 'gold') : store.delete('gold')
        tx.oncomplete = () => resolve(req.result)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }
      catch (error) { reject(error) }
      finally { db.close() }
    }
  })
}

export function createOriginalInstallLibrary(
  publish: (status: OriginalInstallStatus) => void,
  onApplied: (overlay: AtlasOverlay | null, sounds: Record<string, ArrayBuffer> | null) => void,
  storage = deviceInstallStorage,
) {
  let bundle: OriginalInstallBundle | null = null
  let saved = false
  let busy = false
  let problem: string | null = null

  function update(): void {
    publish({
      ready: !!bundle,
      saved,
      busy,
      problem,
      summary: bundle?.summary ?? null,
      maps: (bundle?.maps ?? []).map(m => ({ id: m.id, name: m.name, path: m.path, category: m.category })),
    })
  }

  async function applyBundle(next: OriginalInstallBundle | null): Promise<void> {
    if (!next) {
      onApplied(null, null)
      return
    }
    const overlay = await bundleToAtlasOverlay(next)
    onApplied(overlay, Object.keys(next.sounds).length ? next.sounds : null)
  }

  async function run(op: () => Promise<void>): Promise<void> {
    if (busy) return
    busy = true
    problem = null
    update()
    try { await op() }
    catch (error) { problem = error instanceof Error ? error.message : 'Could not read those Settlers III files.' }
    finally {
      busy = false
      update()
    }
  }

  return {
    async restore(): Promise<void> {
      if (bundle || saved) return
      await run(async () => {
        const stored = await storage('read') as OriginalInstallBundle | undefined
        if (!stored || stored.version !== 1 || !stored.summary) return
        bundle = stored
        saved = true
        await applyBundle(stored)
      })
    },
    async openFolder(files: readonly InstallFileLike[], signal?: AbortSignal): Promise<void> {
      await run(async () => {
        const imported = await importOriginalFolder(files, signal)
        if (signal?.aborted) return
        bundle = imported
        saved = false
        await applyBundle(imported)
      })
    },
    selectMap(id: string): { bytes: Uint8Array, path: string } {
      const found = bundle?.maps.find(m => m.id === id)
      if (!found || busy) throw new Error('Choose your Settlers III folder again to open that map.')
      return { bytes: found.bytes.slice(), path: found.path }
    },
    async keep(): Promise<void> {
      if (!bundle || saved) return
      await run(async () => {
        await storage('keep', bundle!)
        saved = true
      })
    },
    async remove(): Promise<void> {
      await run(async () => {
        if (saved) await storage('remove')
        bundle = null
        saved = false
        await applyBundle(null)
      })
    },
  }
}
