import type { Atlas } from './assets'
import type { RulesProfile } from './engine'
import { applySourceTerrainFace } from './terrain-faces'
import { createTerrainMaterials } from './terrain-materials'

/** The land one player knows, as the terrain painter reads it. */
export interface TerrainLayer {
  width: number, height: number
  visible: ArrayLike<number>, explored: ArrayLike<number>
  heightAt: (tile: number) => number
  kindAt: (tile: number) => number
  /** Optional direct typed arrays to bypass closure calls inside tight chunk loops. */
  rawTerrain?: Uint8Array
  rawElevation?: Uint8Array
  memTerrain?: Uint8Array
  memElevation?: Uint8Array
  rules: RulesProfile
  source: object
  revision: string
}
export interface TerrainCamera { x: number, y: number, zoom: number }

const CHUNK = 16
const CACHE_BYTES = 64 * 1024 * 1024
const STAGING_BYTES = 8 * 1024 * 1024
const CHUNK_VERTS = (CHUNK + 1) * (CHUNK + 1)
const chunkX = new Float64Array(CHUNK_VERTS)
const chunkY = new Float64Array(CHUNK_VERTS)
const chunkU = new Float64Array(CHUNK_VERTS)
const chunkV = new Float64Array(CHUNK_VERTS)
const chunkLight = new Float64Array(CHUNK_VERTS)
const chunkKind = new Uint8Array(CHUNK_VERTS)
const scratchVa = { x: 0, y: 0, u: 0, v: 0, light: 0 }
const scratchVb = { x: 0, y: 0, u: 0, v: 0, light: 0 }
const scratchVc = { x: 0, y: 0, u: 0, v: 0, light: 0 }

interface Bounds { x0: number, y0: number, x1: number, y1: number, left: number, right: number, realTop: number, bottom: number, sLeft: number, sRight: number, sTop: number, sBottom: number }
/** What a chunk looks like now. Kept for every chunk on screen, including those whose raster was evicted. */
interface Ground { key: number, bounds: Bounds, inputs: Uint8Array, revision: string, allUnexplored: boolean }
interface Raster { canvas: HTMLCanvasElement, left: number, top: number, bytes: number, inputs: Uint8Array }

/**
 * Paints the ground beneath everything else.
 *
 * Triangles are rasterized once per chunk. The chunks on screen are composed
 * into a retained picture of the whole view, so a still camera copies one
 * image, a moving camera composes only the edge it uncovered, and a change in
 * sight or land recomposes only the chunks it touched.
 */
export function createTerrainView(document: Document) {
  let atlas: Atlas | null = null
  let materials: ReturnType<typeof createTerrainMaterials> | null = null
  const rasters = new Map<number, Raster>()
  const canvasPool: HTMLCanvasElement[] = []
  const imagePool = new Map<number, { image: ImageData, pixels: Uint32Array }>()
  let grounds = new Map<number, Ground>()
  let nextGrounds = new Map<number, Ground>()
  const groundList: Ground[] = []
  const rowGrounds: Ground[] = []
  const rowRasters: Raster[] = []
  const dirtyBounds: Bounds[] = []
  let rasterBytes = 0, inputBytes = 0, drawnBytes = 0, builds = 0
  let source: object | null = null, player = 0, scale = 2
  const surface = (): HTMLCanvasElement => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 0
    return canvas
  }
  const staging = surface(), stagingContext = staging.getContext('2d')!
  const view = surface(), viewContext = view.getContext('2d')!
  const nativeView = surface(), nativeContext = nativeView.getContext('2d')!
  // The camera and land the retained view was composed for. Empty while the view holds nothing usable.
  let composed: { x: number, y: number, zoom: number, ratio: number, revision: string } | null = null
  let nativeComposed: { originX: number, originY: number, scale: number, revision: string } | null = null
  let viewRingX = 0, viewRingY = 0

  function retire(key: number): void {
    const raster = rasters.get(key)
    if (!raster) return
    rasterBytes -= raster.bytes
    inputBytes -= raster.inputs.byteLength
    raster.canvas.width = raster.canvas.height = 0
    if (canvasPool.length < 16) canvasPool.push(raster.canvas)
    rasters.delete(key)
  }
  function clear(): void {
    for (const key of rasters.keys()) retire(key)
    grounds.clear()
    nextGrounds.clear()
    groundList.length = 0
    staging.width = staging.height = view.width = view.height = nativeView.width = nativeView.height = 0
    composed = null
    nativeComposed = null
    viewRingX = 0
    viewRingY = 0
  }
  function reserve(bytes: number): void {
    while (rasters.size && rasterBytes + bytes > CACHE_BYTES) retire(rasters.keys().next().value!)
  }

  // Push a single union bounds when old & new chunk bounds match or overlap,
  // avoiding composing the exact same dirty chunk rectangle twice on fog updates.
  function pushDirtyUnion(dirty: Bounds[], a: Bounds, b: Bounds): void {
    if (a.left === b.left && a.right === b.right && a.realTop === b.realTop && a.bottom === b.bottom) {
      dirty.push(b)
      return
    }
    dirty.push({
      x0: Math.min(a.x0, b.x0),
      y0: Math.min(a.y0, b.y0),
      x1: Math.max(a.x1, b.x1),
      y1: Math.max(a.y1, b.y1),
      left: Math.min(a.left, b.left),
      right: Math.max(a.right, b.right),
      realTop: Math.min(a.realTop, b.realTop),
      bottom: Math.max(a.bottom, b.bottom),
      sLeft: Math.min(a.sLeft, b.sLeft),
      sRight: Math.max(a.sRight, b.sRight),
      sTop: Math.min(a.sTop, b.sTop),
      sBottom: Math.max(a.sBottom, b.sBottom),
    })
  }

  // Fused single-pass bounds + inputs computation (avoids reading 289 chunk
  // heights twice on every visibility or navigation revision). When `previous`
  // is supplied and every byte matches, returns `null` (zero allocations).
  function boundsAndInputsOf(map: TerrainLayer, cx: number, cy: number, previous?: Uint8Array, hasExistingBounds = false, wasAllUnexplored = false): { bounds: Bounds, inputs: Uint8Array, allUnexplored: boolean } | null {
    const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(map.width - 1, x0 + CHUNK), y1 = Math.min(map.height - 1, y0 + CHUNK)
    const haloY0 = Math.max(0, y0 - 1), columns = x1 - x0 + 1
    const length = columns * (y1 - haloY0 + 1) * 3
    const { width, explored, visible, kindAt, heightAt, rawTerrain, rawElevation, memTerrain, memElevation } = map
    // Fast-skip completely dark chunks when explored stays 0 across the chunk + 1-row halo.
    if (wasAllUnexplored && hasExistingBounds && previous?.length === length) {
      let stillDark = true
      for (let y = haloY0; y <= y1; y++) {
        for (let t = y * width + x0, end = y * width + x1; t <= end; t++) {
          if (explored[t] !== 0) { stillDark = false; break }
        }
        if (!stillDark) break
      }
      if (stillDark) return null
    }
    let value: Uint8Array | null = previous?.length === length ? null : new Uint8Array(length)
    let minY = Infinity, maxY = -Infinity
    let anyExplored = false
    if (rawTerrain && rawElevation) {
      if (!value && hasExistingBounds) {
        // Fast unchanged check: skip minY/maxY tracking until a byte actually differs.
        for (let y = haloY0, index = 0; y <= y1; y++) {
          for (let t = y * width + x0, end = y * width + x1; t <= end; t++, index += 3) {
            const ex = explored[t]!, vi = visible[t]!, sight = ex | (vi << 1)
            const useMem = memTerrain !== undefined && ex === 1 && vi === 0
            const kind = useMem ? memTerrain[t]! : rawTerrain[t]!
            const height = useMem ? memElevation![t]! : rawElevation[t]!
            if (previous![index] !== kind || previous![index + 1] !== height || previous![index + 2] !== sight) {
              value = previous!.slice()
              break
            }
          }
          if (value) break
        }
        if (!value) return null
      }
      for (let y = haloY0, index = 0; y <= y1; y++) {
        const inChunk = y >= y0
        const baseViewY = y * 9
        for (let t = y * width + x0, end = y * width + x1; t <= end; t++, index += 3) {
          const ex = explored[t]!, vi = visible[t]!, sight = ex | (vi << 1)
          const useMem = memTerrain !== undefined && ex === 1 && vi === 0
          const kind = useMem ? memTerrain[t]! : rawTerrain[t]!
          const height = useMem ? memElevation![t]! : rawElevation[t]!
          if (inChunk) {
            if (ex !== 0) anyExplored = true
            const viewY = baseViewY - height * 2
            if (viewY < minY) minY = viewY
            if (viewY > maxY) maxY = viewY
          }
          if (!value) {
            if (previous![index] === kind && previous![index + 1] === height && previous![index + 2] === sight) continue
            value = previous!.slice()
          }
          value[index] = kind; value[index + 1] = height; value[index + 2] = sight
        }
      }
    }
    else {
      for (let y = haloY0, index = 0; y <= y1; y++) {
        const inChunk = y >= y0
        const baseViewY = y * 9
        for (let t = y * width + x0, end = y * width + x1; t <= end; t++, index += 3) {
          const ex = explored[t]!, kind = kindAt(t), height = heightAt(t), sight = ex | visible[t]! << 1
          if (inChunk) {
            if (ex !== 0) anyExplored = true
            const viewY = baseViewY - height * 2
            if (viewY < minY) minY = viewY
            if (viewY > maxY) maxY = viewY
          }
          if (!value) {
            if (previous![index] === kind && previous![index + 1] === height && previous![index + 2] === sight) continue
            value = previous!.slice()
          }
          value[index] = kind; value[index + 1] = height; value[index + 2] = sight
        }
      }
    }
    if (!value && hasExistingBounds) return null
    const left = x0 * 16 - y1 * 8 - 16, right = x1 * 16 - y0 * 8 + 16
    const realTop = Math.floor((minY - 16) * scale) / scale, bottom = Math.ceil((maxY + 16) * scale) / scale
    const bounds: Bounds = { x0, y0, x1, y1, left, right, realTop, bottom, sLeft: left * scale, sRight: right * scale, sTop: realTop * scale, sBottom: bottom * scale }
    return { bounds, inputs: value ?? previous!, allUnexplored: !anyExplored }
  }

  function acquireImage(width: number, height: number): { image: ImageData, pixels: Uint32Array } {
    const dimKey = width * 65536 + height
    const hit = imagePool.get(dimKey)
    if (hit) {
      hit.pixels.fill(0)
      return hit
    }
    const image = new ImageData(width, height)
    const entry = { image, pixels: new Uint32Array(image.data.buffer) }
    if (imagePool.size >= 8) imagePool.delete(imagePool.keys().next().value!)
    imagePool.set(dimKey, entry)
    return entry
  }

  function rasterize(map: TerrainLayer, ground: Ground): Raster {
    const { x0, y0, x1, y1, left, right, realTop, bottom } = ground.bounds
    const width = Math.ceil((right - left) * scale), height = Math.ceil((bottom - realTop) * scale), bytes = width * height * 4
    reserve(bytes)
    const canvas = canvasPool.pop() ?? document.createElement('canvas')
    let complete = false
    try {
      canvas.width = width; canvas.height = height
      const context = canvas.getContext('2d')!
      const { image, pixels } = acquireImage(width, height)
      const mapWidth = map.width, mapHeight = map.height, terrains = map.rules.terrain
      const { explored, visible, heightAt, kindAt, rawTerrain, rawElevation, memTerrain, memElevation } = map
      const maxInteriorX = mapWidth - 2, maxInteriorY = mapHeight - 2
      const va = scratchVa, vb = scratchVb, vc = scratchVc
      const cols = x1 - x0 + 1
      if (ground.allUnexplored) {
        // Fast shroud path: compute only vertex screen XY (skip UV, terrain kind,
        // explored/visible flags, and neighbor elevation lighting completely).
        if (rawElevation) {
          for (let y = y0; y <= y1; y++) {
            const dy = (y - y0) * cols, row = y * mapWidth, vyBase = y * 9
            for (let x = x0; x <= x1; x++) {
              const vi = dy + (x - x0)
              chunkX[vi] = (x * 16 - y * 8 - left) * scale
              chunkY[vi] = (vyBase - rawElevation[row + x]! * 2 - realTop) * scale
            }
          }
        }
        else {
          for (let y = y0; y <= y1; y++) {
            const dy = (y - y0) * cols, row = y * mapWidth, vyBase = y * 9
            for (let x = x0; x <= x1; x++) {
              const vi = dy + (x - x0)
              chunkX[vi] = (x * 16 - y * 8 - left) * scale
              chunkY[vi] = (vyBase - heightAt(row + x) * 2 - realTop) * scale
            }
          }
        }
        const paintDark = materials!.paintDarkTrusted
        for (let y = y0; y < y1; y++) {
          const r0 = (y - y0) * cols, r1 = r0 + cols
          for (let x = x0; x < x1; x++) {
            const dx = x - x0, tl = r0 + dx, bl = r1 + dx
            va.x = chunkX[tl]!; va.y = chunkY[tl]!
            vb.x = chunkX[bl + 1]!; vb.y = chunkY[bl + 1]!
            vc.x = chunkX[bl]!; vc.y = chunkY[bl]!
            paintDark(pixels, width, height, va, vb, vc)
            vb.x = chunkX[tl + 1]!; vb.y = chunkY[tl + 1]!
            vc.x = chunkX[bl + 1]!; vc.y = chunkY[bl + 1]!
            paintDark(pixels, width, height, va, vb, vc)
          }
        }
        context.putImageData(image, 0, 0)
        complete = true
        return { canvas, left, top: realTop, bytes, inputs: ground.inputs }
      }
      // Precompute each vertex once per chunk instead of six times across shared triangles.
      if (rawTerrain && rawElevation) {
        for (let y = y0; y <= y1; y++) {
          const dy = (y - y0) * cols, row = y * mapWidth
          const interiorY = y > 0 && y < maxInteriorY
          const vyBase = y * 9, vCoord = y * 16
          for (let x = x0; x <= x1; x++) {
            const vi = dy + (x - x0), t = row + x
            const ex = explored[t]!, vis = visible[t]!
            const useMem = memTerrain !== undefined && ex === 1 && vis === 0
            const h = useMem ? memElevation![t]! : rawElevation[t]!
            const vx = x * 16 - y * 8, vy = vyBase - h * 2
            chunkX[vi] = (vx - left) * scale
            chunkY[vi] = (vy - realTop) * scale
            chunkU[vi] = vx + 8
            chunkV[vi] = vCoord
            chunkKind[vi] = useMem ? memTerrain[t]! : rawTerrain[t]!
            if (interiorY && x > 0 && x < maxInteriorX && ex) {
              const tn = t - mapWidth
              const nh = memElevation !== undefined && explored[tn] === 1 && visible[tn] === 0 ? memElevation[tn]! : rawElevation[tn]!
              chunkLight[vi] = Math.max(0.4, 0.875 + (nh - h) * 0.125) * (vis ? 1 : 0.5)
            }
            else {
              chunkLight[vi] = 0
            }
          }
        }
      }
      else {
        for (let y = y0; y <= y1; y++) {
          const dy = (y - y0) * cols, row = y * mapWidth
          const interiorY = y > 0 && y < maxInteriorY
          const vyBase = y * 9, vCoord = y * 16
          for (let x = x0; x <= x1; x++) {
            const vi = dy + (x - x0), t = row + x, h = heightAt(t)
            const vx = x * 16 - y * 8, vy = vyBase - h * 2
            chunkX[vi] = (vx - left) * scale
            chunkY[vi] = (vy - realTop) * scale
            chunkU[vi] = vx + 8
            chunkV[vi] = vCoord
            chunkKind[vi] = kindAt(t)
            chunkLight[vi] = interiorY && x > 0 && x < maxInteriorX && explored[t]
              ? Math.max(0.4, 0.875 + (heightAt(t - mapWidth) - h) * 0.125) * (visible[t] ? 1 : 0.5) : 0
          }
        }
      }
      const paint = materials!.paintTrusted
      // Background.addTrianglesToGeometry emits the upward face first.
      for (let y = y0; y < y1; y++) {
        const r0 = (y - y0) * cols, r1 = r0 + cols
        for (let x = x0; x < x1; x++) {
          const dx = x - x0, tl = r0 + dx, bl = r1 + dx
          // Upward face: (tl, bl + 1, bl)
          {
            const aKind = terrains[chunkKind[tl]!]!, bKind = terrains[chunkKind[bl + 1]!]!, cKind = terrains[chunkKind[bl]!]!
            const la = chunkLight[tl]!, lb = chunkLight[bl + 1]!, lc = chunkLight[bl]!
            va.x = chunkX[tl]!; va.y = chunkY[tl]!; va.u = chunkU[tl]!; va.v = chunkV[tl]!; va.light = la
            vb.x = chunkX[bl + 1]!; vb.y = chunkY[bl + 1]!; vb.u = chunkU[bl + 1]!; vb.v = chunkV[bl + 1]!; vb.light = lb
            vc.x = chunkX[bl]!; vc.y = chunkY[bl]!; vc.u = chunkU[bl]!; vc.v = chunkV[bl]!; vc.light = lc
            let art: number | undefined
            if ((la !== 0 || lb !== 0 || lc !== 0) && cKind.landscape && aKind.landscape && bKind.landscape)
              art = applySourceTerrainFace(cKind.landscape, aKind.landscape, bKind.landscape, x, y, true, va, vb, vc)
            paint(pixels, width, height, art === undefined ? aKind : cKind, va, vb, vc, art)
          }
          // Downward face: (tl, tl + 1, bl + 1)
          {
            const aKind = terrains[chunkKind[tl]!]!, bKind = terrains[chunkKind[tl + 1]!]!, cKind = terrains[chunkKind[bl + 1]!]!
            const la = chunkLight[tl]!, lb = chunkLight[tl + 1]!, lc = chunkLight[bl + 1]!
            va.x = chunkX[tl]!; va.y = chunkY[tl]!; va.u = chunkU[tl]!; va.v = chunkV[tl]!; va.light = la
            vb.x = chunkX[tl + 1]!; vb.y = chunkY[tl + 1]!; vb.u = chunkU[tl + 1]!; vb.v = chunkV[tl + 1]!; vb.light = lb
            vc.x = chunkX[bl + 1]!; vc.y = chunkY[bl + 1]!; vc.u = chunkU[bl + 1]!; vc.v = chunkV[bl + 1]!; vc.light = lc
            let art: number | undefined
            if ((la !== 0 || lb !== 0 || lc !== 0) && aKind.landscape && cKind.landscape && bKind.landscape)
              art = applySourceTerrainFace(aKind.landscape, cKind.landscape, bKind.landscape, x, y, false, va, vb, vc)
            paint(pixels, width, height, aKind, va, vb, vc, art)
          }
        }
      }
      context.putImageData(image, 0, 0)
      complete = true
      return { canvas, left, top: realTop, bytes, inputs: ground.inputs }
    }
    finally { if (!complete) canvas.width = canvas.height = 0 }
  }
  function rasterOf(map: TerrainLayer, ground: Ground): Raster {
    const { key } = ground
    let raster = rasters.get(key)
    if (raster && raster.inputs === ground.inputs) {
      rasters.delete(key); rasters.set(key, raster)
      return raster
    }
    retire(key)
    raster = rasterize(map, ground)
    builds++
    rasters.set(key, raster)
    rasterBytes += raster.bytes
    inputBytes += raster.inputs.byteLength
    return raster
  }

  /** Whether every device pixel covers a whole number of raster texels, so its sample does not depend on the pan. */
  const sampledExactly = (zoom: number, ratio: number): boolean => Number.isInteger(scale / (zoom * ratio))

  /**
   * The camera to sample one axis with. At exact zooms every pixel centre can fall right between two texels,
   * where rounding picks a side that depends on the tile being painted. A fiftieth of a texel settles it for all.
   */
  function settled(at: number, zoom: number, ratio: number): number {
    if (!sampledExactly(zoom, ratio)) return at
    const texel = (0.5 / ratio - at) / zoom * scale
    return Math.abs(texel - Math.round(texel)) < 0.01 ? at + 0.02 * zoom / scale : at
  }

  /**
   * Composes a rectangle of device pixels. Neighbours are assembled on one
   * sampling grid, in tiles with disjoint integer clips. The gutter copies
   * actual neighbouring raster data without enlarging any triangle or painting
   * across its edges.
   */
  function composeExactRect(map: TerrainLayer, camX: number, camY: number, zoom: number, ratio: number, rawFactor: number, intFactor: number, sx0: number, sy0: number, rx0: number, ry0: number, rw: number, rh: number): void {
    viewContext.setTransform(1, 0, 0, 1, 0, 0)
    viewContext.fillStyle = '#0d1714'; viewContext.fillRect(rx0, ry0, rw, rh)
    const left = Math.floor((sx0 / ratio - camX) / zoom * scale) - 2
    const top = Math.floor((sy0 / ratio - camY) / zoom * scale) - 2
    const right = Math.ceil(((sx0 + rw) / ratio - camX) / zoom * scale) + 2
    const bottom = Math.ceil(((sy0 + rh) / ratio - camY) / zoom * scale) + 2
    const ox = camX * ratio + (rx0 - sx0), oy = camY * ratio + (ry0 - sy0)
    const needClip = rx0 !== 0 || ry0 !== 0 || rw !== view.width || rh !== view.height
    if (needClip) {
      viewContext.save()
      viewContext.beginPath()
      viewContext.rect(rx0, ry0, rw, rh)
      viewContext.clip()
    }
    viewContext.imageSmoothingEnabled = false
    if (intFactor === 1 && Math.abs(rawFactor - 1) < 1e-9) {
      for (let gi = 0; gi < groundList.length; gi++) {
        const ground = groundList[gi]!
        const { bounds } = ground
        if (bounds.sRight < left || bounds.sLeft > right || bounds.sBottom < top || bounds.sTop > bottom) continue
        const raster = rasterOf(map, ground)
        drawnBytes += raster.bytes
        viewContext.drawImage(raster.canvas, ox + bounds.sLeft, oy + bounds.sTop)
      }
    }
    else {
      const dstScale = rawFactor
      for (let gi = 0; gi < groundList.length; gi++) {
        const ground = groundList[gi]!
        const { bounds } = ground
        if (bounds.sRight < left || bounds.sLeft > right || bounds.sBottom < top || bounds.sTop > bottom) continue
        const raster = rasterOf(map, ground)
        drawnBytes += raster.bytes
        viewContext.drawImage(
          raster.canvas,
          ox + bounds.sLeft * dstScale,
          oy + bounds.sTop * dstScale,
          raster.canvas.width * dstScale,
          raster.canvas.height * dstScale,
        )
      }
    }
    if (needClip) viewContext.restore()
  }

  function compose(map: TerrainLayer, camera: TerrainCamera, ratio: number, x0: number, y0: number, x1: number, y1: number): void {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(view.width, x1); y1 = Math.min(view.height, y1)
    if (x0 >= x1 || y0 >= y1) return
    const { zoom } = camera, camX = settled(camera.x, zoom, ratio), camY = settled(camera.y, zoom, ratio)
    // When device pixels map to an exact integer multiple (or exact integer divisor)
    // of raster texels (e.g. 100% at DPR 1 or 2, 50% at DPR 1, 200% at DPR 1),
    // every chunk aligns on the exact same destination grid — draw directly into
    // the toroidal ring view without staging or full-canvas scroll copies.
    // Test origin alignment BEFORE settled()'s 0.01px tie-break offset so exact
    // integer zooms at DPR 1 (scale=2, zoom=1) still hit the ring-scroll fast path.
    const rawFactor = (zoom * ratio) / scale
    const intFactor = Math.round(rawFactor)
    const invRaw = scale / (zoom * ratio)
    const invFactor = Math.round(invRaw)
    const oxUnsettled = camera.x * ratio, oyUnsettled = camera.y * ratio
    const alignedOrigin = Math.abs(oxUnsettled - Math.round(oxUnsettled)) < 1e-6 && Math.abs(oyUnsettled - Math.round(oyUnsettled)) < 1e-6
    if (alignedOrigin && ((intFactor >= 1 && Math.abs(rawFactor - intFactor) < 1e-9)
      || (invFactor >= 2 && Math.abs(invRaw - invFactor) < 1e-9 && Number.isInteger(scale)))) {
      const vw = view.width, vh = view.height
      const rxStart = (viewRingX + x0) % vw
      const ryStart = (viewRingY + y0) % vh
      const spanW = x1 - x0, spanH = y1 - y0
      const wA = Math.min(spanW, vw - rxStart), wB = spanW - wA
      const hA = Math.min(spanH, vh - ryStart), hB = spanH - hA
      composeExactRect(map, camX, camY, zoom, ratio, rawFactor, intFactor, x0, y0, rxStart, ryStart, wA, hA)
      if (wB > 0) composeExactRect(map, camX, camY, zoom, ratio, rawFactor, intFactor, x0 + wA, y0, 0, ryStart, wB, hA)
      if (hB > 0) composeExactRect(map, camX, camY, zoom, ratio, rawFactor, intFactor, x0, y0 + hA, rxStart, 0, wA, hB)
      if (wB > 0 && hB > 0) composeExactRect(map, camX, camY, zoom, ratio, rawFactor, intFactor, x0 + wA, y0 + hA, 0, 0, wB, hB)
      return
    }
    viewContext.setTransform(1, 0, 0, 1, 0, 0)
    viewContext.fillStyle = '#0d1714'; viewContext.fillRect(x0, y0, x1 - x0, y1 - y0)
    const tile = Math.max(1, Math.floor(256 * ratio)), size = Math.ceil(tile / ratio / zoom * scale) + 6
    if (size * size * 4 > STAGING_BYTES) throw new RangeError('Terrain staging raster exceeds its supported capacity')
    if (staging.width !== size || staging.height !== size) {
      staging.width = staging.height = 0
      staging.width = staging.height = size
    }
    stagingContext.imageSmoothingEnabled = false
    // Between exact zooms the nearest texel depends on where its tile starts, so a
    // partial repaint keeps the tiles of a whole one and only narrows the clip.
    const exact = sampledExactly(zoom, ratio), startX = exact ? x0 : x0 - x0 % tile, startY = exact ? y0 : y0 - y0 % tile
    const invZoomRatio = scale / (zoom * ratio)
    const dstScale = (zoom * ratio) / scale
    const ox = camX * ratio, oy = camY * ratio
    viewContext.imageSmoothingEnabled = false
    for (let py = startY; py < y1; py += tile) {
      const ph = Math.min(tile, (exact ? y1 : view.height) - py)
      const top = Math.floor((py / ratio - camY) / zoom * scale) - 2
      const bottom = Math.ceil(((py + ph) / ratio - camY) / zoom * scale) + 2
      rowGrounds.length = 0
      rowRasters.length = 0
      for (let gi = 0; gi < groundList.length; gi++) {
        const ground = groundList[gi]!
        if (ground.bounds.sBottom >= top && ground.bounds.sTop <= bottom) {
          rowGrounds.push(ground)
          rowRasters.push(rasterOf(map, ground))
        }
      }
      if (!rowGrounds.length) continue
      const clipY0 = py > y0 ? py : y0, clipH = (py + ph < y1 ? py + ph : y1) - clipY0
      const sy = (clipY0 - oy) * invZoomRatio - top
      const sh = clipH * invZoomRatio
      for (let px = startX; px < x1; px += tile) {
        const pw = Math.min(tile, (exact ? x1 : view.width) - px)
        const left = Math.floor((px / ratio - camX) / zoom * scale) - 2
        const right = Math.ceil(((px + pw) / ratio - camX) / zoom * scale) + 2
        const clipX0 = px > x0 ? px : x0, clipW = (px + pw < x1 ? px + pw : x1) - clipX0
        const sx = (clipX0 - ox) * invZoomRatio - left
        const sw = clipW * invZoomRatio
        // Single-chunk fast path: if exactly one chunk overlaps this tile and fully covers its source rect,
        // blit directly from the chunk raster to viewContext (zero staging clearRect or copy).
        let overlapCount = 0
        let soleIndex = -1
        for (let gi = 0; gi < rowGrounds.length; gi++) {
          const { bounds } = rowGrounds[gi]!
          if (bounds.sRight < left || bounds.sLeft > right) continue
          overlapCount++
          soleIndex = gi
          if (overlapCount > 1) break
        }
        if (overlapCount === 0) continue
        if (overlapCount === 1) {
          const bounds = rowGrounds[soleIndex]!.bounds
          const raster = rowRasters[soleIndex]!
          const csx = sx - (bounds.sLeft - left)
          const csy = sy - (bounds.sTop - top)
          if (csx >= 0 && csy >= 0 && csx + sw <= raster.canvas.width && csy + sh <= raster.canvas.height) {
            drawnBytes += raster.bytes
            viewContext.drawImage(raster.canvas, csx, csy, sw, sh, clipX0, clipY0, clipW, clipH)
            continue
          }
        }
        const clearW = Math.min(size, right - left), clearH = Math.min(size, bottom - top)
        stagingContext.clearRect(0, 0, clearW, clearH)
        for (let gi = 0; gi < rowGrounds.length; gi++) {
          const { bounds } = rowGrounds[gi]!
          if (bounds.sRight < left || bounds.sLeft > right) continue
          const raster = rowRasters[gi]!
          drawnBytes += raster.bytes
          stagingContext.drawImage(raster.canvas, bounds.sLeft - left, bounds.sTop - top)
        }
        // Direct sub-rect draw from staging avoids per-tile save/beginPath/rect/clip/restore
        // while keeping exact texel coordinates via dstScale = (zoom * ratio) / scale.
        if (sx >= 0 && sy >= 0 && sx + sw <= size && sy + sh <= size) {
          viewContext.drawImage(staging, sx, sy, sw, sh, clipX0, clipY0, clipW, clipH)
        }
        else {
          viewContext.save()
          viewContext.beginPath()
          viewContext.rect(clipX0, clipY0, clipW, clipH); viewContext.clip()
          viewContext.drawImage(staging, 0, 0, right - left, bottom - top, ox + left * dstScale, oy + top * dstScale, (right - left) * dstScale, (bottom - top) * dstScale)
          viewContext.restore()
        }
      }
    }
  }

  function composeNativeRect(map: TerrainLayer, wx0: number, wy0: number, rx0: number, ry0: number, rw: number, rh: number): void {
    nativeContext.setTransform(1, 0, 0, 1, 0, 0)
    nativeContext.fillStyle = '#0d1714'
    nativeContext.fillRect(rx0, ry0, rw, rh)
    const left = wx0 - 2, top = wy0 - 2, right = wx0 + rw + 2, bottom = wy0 + rh + 2
    const needClip = rx0 !== 0 || ry0 !== 0 || rw !== nativeView.width || rh !== nativeView.height
    if (needClip) {
      nativeContext.save()
      nativeContext.beginPath()
      nativeContext.rect(rx0, ry0, rw, rh)
      nativeContext.clip()
    }
    nativeContext.imageSmoothingEnabled = false
    for (let gi = 0; gi < groundList.length; gi++) {
      const ground = groundList[gi]!
      const { bounds } = ground
      if (bounds.sRight < left || bounds.sLeft > right || bounds.sBottom < top || bounds.sTop > bottom) continue
      const raster = rasterOf(map, ground)
      drawnBytes += raster.bytes
      nativeContext.drawImage(raster.canvas, rx0 + (bounds.sLeft - wx0), ry0 + (bounds.sTop - wy0))
    }
    if (needClip) nativeContext.restore()
  }

  /** Paints world-texel rectangle [wx0, wx1) x [wy0, wy1) into toroidal nativeView (zero self-blits on pan). */
  function composeNativeWorld(map: TerrainLayer, wx0: number, wy0: number, wx1: number, wy1: number): void {
    if (wx0 >= wx1 || wy0 >= wy1) return
    const nW = nativeView.width, nH = nativeView.height
    const spanW = Math.min(nW, wx1 - wx0), spanH = Math.min(nH, wy1 - wy0)
    const rx0 = ((wx0 % nW) + nW) % nW, ry0 = ((wy0 % nH) + nH) % nH
    const wA = Math.min(spanW, nW - rx0), wB = spanW - wA
    const hA = Math.min(spanH, nH - ry0), hB = spanH - hA
    composeNativeRect(map, wx0, wy0, rx0, ry0, wA, hA)
    if (wB > 0) composeNativeRect(map, wx0 + wA, wy0, 0, ry0, wB, hA)
    if (hB > 0) composeNativeRect(map, wx0, wy0 + hA, rx0, 0, wA, hB)
    if (wB > 0 && hB > 0) composeNativeRect(map, wx0 + wA, wy0 + hA, 0, 0, wB, hB)
  }

  const nativeSlicesX: { s0: number, sw: number, d0: number, dw: number }[] = [
    { s0: 0, sw: 0, d0: 0, dw: 0 },
    { s0: 0, sw: 0, d0: 0, dw: 0 },
    { s0: 0, sw: 0, d0: 0, dw: 0 },
  ]
  const nativeSlicesY: { s0: number, sw: number, d0: number, dw: number }[] = [
    { s0: 0, sw: 0, d0: 0, dw: 0 },
    { s0: 0, sw: 0, d0: 0, dw: 0 },
    { s0: 0, sw: 0, d0: 0, dw: 0 },
  ]
  function buildRingSlices(
    out: { s0: number, sw: number, d0: number, dw: number }[],
    rStart: number,
    srcSpan: number,
    ringSize: number,
    dstSize: number,
  ): number {
    if (rStart + srcSpan <= ringSize) {
      const s = out[0]!
      s.s0 = rStart; s.sw = srcSpan; s.d0 = 0; s.dw = dstSize
      return 1
    }
    const step = srcSpan / dstSize
    const split = Math.floor((ringSize - rStart) / step)
    let count = 0
    if (split > 0) {
      const s = out[count++]!
      s.s0 = rStart; s.sw = split * step; s.d0 = 0; s.dw = split
    }
    // Single 1px seam slice samples the exact nearest-neighbor texel at pixel center (split + 0.5).
    if (split < dstSize) {
      const center = rStart + (split + 0.5) * step
      const wrapped = Math.floor(((center % ringSize) + ringSize) % ringSize)
      const s = out[count++]!
      s.s0 = wrapped; s.sw = 1; s.d0 = split; s.dw = 1
    }
    const nextDst = split + 1
    if (nextDst < dstSize) {
      const s = out[count++]!
      s.s0 = rStart + nextDst * step - ringSize
      s.sw = (dstSize - nextDst) * step
      s.d0 = nextDst
      s.dw = dstSize - nextDst
    }
    return count
  }

  return {
    setAssets(value: Atlas): void { materials?.dispose(); atlas = value; materials = createTerrainMaterials(document, value); clear() },
    clear,
    /** Paints the ground over the whole canvas. The context's transform is left as it was. */
    draw(context: CanvasRenderingContext2D, map: TerrainLayer, forPlayer: number, camera: TerrainCamera, ratio: number): void {
      drawnBytes = 0; builds = 0
      const { width, height } = context.canvas, { x: camX, y: camY, zoom } = camera
      if (!atlas || !width || !height) {
        context.save(); context.setTransform(1, 0, 0, 1, 0, 0)
        context.fillStyle = '#0d1714'; context.fillRect(0, 0, width, height)
        context.restore()
        return
      }
      // Retain at least one raster sample per displayed device pixel when
      // zooming out. Original 100% rendering keeps its existing 2x backing grid.
      const nextScale = Math.max(0.5, Math.min(2, 2 ** Math.ceil(Math.log2(zoom * 2))))
      if (source !== map.source || player !== forPlayer || scale !== nextScale) { clear(); source = map.source; player = forPlayer; scale = nextScale }

      // Fractional zoom fast path: keep a 1:1 native-texel retained scroll canvas
      // so panning at non-integer zooms (e.g. 1.15x, 1.35x, 0.85x) shifts the buffer
      // in one drawImage and paints only the narrow newly-exposed strips instead of
      // recomposing 24 tiled staging passes every frame.
      const rawFactor = (zoom * ratio) / scale
      const intFactor = Math.round(rawFactor)
      const invRaw = scale / (zoom * ratio)
      const invFactor = Math.round(invRaw)
      const isExactScale = (intFactor >= 1 && Math.abs(rawFactor - intFactor) < 1e-9)
        || (invFactor >= 2 && Math.abs(invRaw - invFactor) < 1e-9 && Number.isInteger(scale))
      const nW = Math.ceil((width / (zoom * ratio)) * scale) + 6
      const nH = Math.ceil((height / (zoom * ratio)) * scale) + 6
      if (!isExactScale && nW * nH * 4 <= 24 * 1024 * 1024) {
        if (view.width || view.height) { view.width = view.height = 0; composed = null }
        if (nativeView.width !== nW || nativeView.height !== nH) {
          nativeView.width = nW; nativeView.height = nH; nativeComposed = null
        }
        const originX = Math.floor((-camX / zoom) * scale) - 2
        const originY = Math.floor((-camY / zoom) * scale) - 2
        const dx = nativeComposed ? nativeComposed.originX - originX : 0
        const dy = nativeComposed ? nativeComposed.originY - originY : 0
        if (nativeComposed && (nativeComposed.scale !== scale || Math.abs(dx) >= nW || Math.abs(dy) >= nH)) nativeComposed = null
        if (!nativeComposed || dx || dy || nativeComposed.revision !== map.revision) {
          const cssWidth = width / ratio, cssHeight = height / ratio, { revision } = map
          dirtyBounds.length = 0
          const dirty = dirtyBounds
          nextGrounds.clear()
          groundList.length = 0
          const maxCy = Math.floor((map.height - 2) / CHUNK)
          const maxCx = Math.floor((map.width - 2) / CHUNK)
          const cyStart = Math.max(0, Math.floor(((-camY / zoom - 16) / 9 - CHUNK) / CHUNK))
          const cyEnd = Math.min(maxCy, Math.ceil((((cssHeight - camY) / zoom + 520) / 9) / CHUNK))
          for (let cy = cyStart; cy <= cyEnd; cy++) {
            const y0Tile = cy * CHUNK
            const y1 = Math.min(map.height - 1, y0Tile + CHUNK)
            if (camY + (y1 * 9 + 16) * zoom < 0 || camY + (y0Tile * 9 - 520) * zoom > cssHeight) continue
            const cxStart = Math.max(0, Math.floor(((-camX / zoom + y0Tile * 8 - 16) / 16 - CHUNK) / CHUNK))
            const cxEnd = Math.min(maxCx, Math.ceil((((cssWidth - camX) / zoom + y1 * 8 + 16) / 16) / CHUNK))
            for (let cx = cxStart; cx <= cxEnd; cx++) {
              const x0Tile = cx * CHUNK
              const x1 = Math.min(map.width - 1, x0Tile + CHUNK)
              if (camX + (x1 * 16 - y0Tile * 8 + 16) * zoom < 0 || camX + (x0Tile * 16 - y1 * 8 - 16) * zoom > cssWidth) continue
              const key = cy * 4096 + cx
              let ground = grounds.get(key)
              if (!ground || ground.revision !== revision) {
                const updated = boundsAndInputsOf(map, cx, cy, ground?.inputs ?? rasters.get(key)?.inputs, !!ground, !!ground?.allUnexplored)
                if (!updated) {
                  ground!.revision = revision
                }
                else if (ground && updated.inputs === ground.inputs) {
                  ground.revision = revision
                }
                else {
                  if (ground) pushDirtyUnion(dirty, ground.bounds, updated.bounds)
                  ground = { key, bounds: updated.bounds, inputs: updated.inputs, revision, allUnexplored: updated.allUnexplored }
                }
              }
              if (ground) {
                nextGrounds.set(key, ground)
                groundList.push(ground)
              }
            }
          }
          const prevGrounds = grounds
          grounds = nextGrounds
          nextGrounds = prevGrounds
          let whole = !nativeComposed
          if (!whole) {
            let area = Math.abs(dx) * nH + Math.abs(dy) * nW
            for (let i = 0; i < dirty.length; i++) area += (dirty[i]!.sRight - dirty[i]!.sLeft) * (dirty[i]!.sBottom - dirty[i]!.sTop)
            whole = area > nW * nH * 0.7
          }
          if (whole) composeNativeWorld(map, originX, originY, originX + nW, originY + nH)
          else {
            if (dx || dy) {
              const prevX = nativeComposed!.originX, prevY = nativeComposed!.originY
              if (dx > 0) composeNativeWorld(map, originX, originY, prevX, originY + nH)
              else if (dx < 0) composeNativeWorld(map, prevX + nW, originY, originX + nW, originY + nH)
              const wxMid0 = dx > 0 ? prevX : originX
              const wxMid1 = dx < 0 ? prevX + nW : originX + nW
              if (dy > 0) composeNativeWorld(map, wxMid0, originY, wxMid1, prevY)
              else if (dy < 0) composeNativeWorld(map, wxMid0, prevY + nH, wxMid1, originY + nH)
            }
            for (const b of dirty) {
              const cx0 = Math.max(originX, Math.floor(b.sLeft) - 1)
              const cy0 = Math.max(originY, Math.floor(b.sTop) - 1)
              const cx1 = Math.min(originX + nW, Math.ceil(b.sRight) + 1)
              const cy1 = Math.min(originY + nH, Math.ceil(b.sBottom) + 1)
              composeNativeWorld(map, cx0, cy0, cx1, cy1)
            }
          }
          nativeComposed = { originX, originY, scale, revision }
        }
        const wxStart = (-camX / zoom) * scale
        const wyStart = (-camY / zoom) * scale
        const sw = (width / (zoom * ratio)) * scale
        const sh = (height / (zoom * ratio)) * scale
        const rxStart = ((wxStart % nW) + nW) % nW
        const ryStart = ((wyStart % nH) + nH) % nH
        const xCount = buildRingSlices(nativeSlicesX, rxStart, sw, nW, width)
        const yCount = buildRingSlices(nativeSlicesY, ryStart, sh, nH, height)
        context.save()
        context.setTransform(1, 0, 0, 1, 0, 0)
        context.globalCompositeOperation = xCount === 1 && yCount === 1 ? 'copy' : 'source-over'
        context.imageSmoothingEnabled = false
        for (let yi = 0; yi < yCount; yi++) {
          const ys = nativeSlicesY[yi]!
          for (let xi = 0; xi < xCount; xi++) {
            const xs = nativeSlicesX[xi]!
            context.drawImage(nativeView, xs.s0, ys.s0, xs.sw, ys.sw, xs.d0, ys.d0, xs.dw, ys.dw)
          }
        }
        context.restore()
        return
      }
      if (nativeView.width || nativeView.height) { nativeView.width = nativeView.height = 0; nativeComposed = null }
      if (view.width !== width || view.height !== height) { view.width = width; view.height = height; composed = null }
      if (composed && (composed.zoom !== zoom || composed.ratio !== ratio)) composed = null
      // Whole device pixels of travel since the retained view was composed.
      const shiftX = composed ? Math.round((camX - composed.x) * ratio) : 0, shiftY = composed ? Math.round((camY - composed.y) * ratio) : 0
      if (composed && (Math.abs((camX - composed.x) * ratio - shiftX) > 1e-3 || Math.abs((camY - composed.y) * ratio - shiftY) > 1e-3
        || Math.abs(shiftX) >= width || Math.abs(shiftY) >= height || ((shiftX || shiftY) && !sampledExactly(zoom, ratio)))) composed = null

      if (!composed || shiftX || shiftY || composed.revision !== map.revision) {
        const cssWidth = width / ratio, cssHeight = height / ratio, { revision } = map
        dirtyBounds.length = 0
        const dirty = dirtyBounds
        // Neighbours overlap where the land folds, so chunks are kept and painted in map order.
        nextGrounds.clear()
        groundList.length = 0
        const maxCy = Math.floor((map.height - 2) / CHUNK)
        const maxCx = Math.floor((map.width - 2) / CHUNK)
        const cyStart = Math.max(0, Math.floor(((-camY / zoom - 16) / 9 - CHUNK) / CHUNK))
        const cyEnd = Math.min(maxCy, Math.ceil((((cssHeight - camY) / zoom + 520) / 9) / CHUNK))
        for (let cy = cyStart; cy <= cyEnd; cy++) {
          const y0Tile = cy * CHUNK
          const y1 = Math.min(map.height - 1, y0Tile + CHUNK)
          if (camY + (y1 * 9 + 16) * zoom < 0 || camY + (y0Tile * 9 - 520) * zoom > cssHeight) continue
          const cxStart = Math.max(0, Math.floor(((-camX / zoom + y0Tile * 8 - 16) / 16 - CHUNK) / CHUNK))
          const cxEnd = Math.min(maxCx, Math.ceil((((cssWidth - camX) / zoom + y1 * 8 + 16) / 16) / CHUNK))
          for (let cx = cxStart; cx <= cxEnd; cx++) {
            const x0Tile = cx * CHUNK
            const x1 = Math.min(map.width - 1, x0Tile + CHUNK)
            if (camX + (x1 * 16 - y0Tile * 8 + 16) * zoom < 0 || camX + (x0Tile * 16 - y1 * 8 - 16) * zoom > cssWidth) continue
            const key = cy * 4096 + cx
            let ground = grounds.get(key)
            if (!ground || ground.revision !== revision) {
              const updated = boundsAndInputsOf(map, cx, cy, ground?.inputs ?? rasters.get(key)?.inputs, !!ground, !!ground?.allUnexplored)
              if (!updated) {
                ground!.revision = revision
              }
              else if (ground && updated.inputs === ground.inputs) {
                ground.revision = revision
              }
              else {
                if (ground) pushDirtyUnion(dirty, ground.bounds, updated.bounds)
                ground = { key, bounds: updated.bounds, inputs: updated.inputs, revision, allUnexplored: updated.allUnexplored }
              }
            }
            if (ground) {
              if (ground) {
                nextGrounds.set(key, ground)
                groundList.push(ground)
              }
            }
          }
        }
        const prevGrounds = grounds
        grounds = nextGrounds
        nextGrounds = prevGrounds
        const at = composed ? { x: composed.x + shiftX / ratio, y: composed.y + shiftY / ratio, zoom } : { x: camX, y: camY, zoom }
        const atX = at.x * ratio
        const atY = at.y * ratio
        const useRingScroll = isExactScale && Math.abs(atX - Math.round(atX)) < 1e-6 && Math.abs(atY - Math.round(atY)) < 1e-6
        let whole = !composed || (!useRingScroll && (viewRingX !== 0 || viewRingY !== 0))
        if (!whole) {
          let area = Math.abs(shiftX) * height + Math.abs(shiftY) * width
          for (let i = 0; i < dirty.length; i++) area += (dirty[i]!.right - dirty[i]!.left) * (dirty[i]!.bottom - dirty[i]!.realTop) * (zoom * ratio) ** 2
          whole = area > width * height * 0.7
        }
        if (whole) { viewRingX = 0; viewRingY = 0; compose(map, at, ratio, 0, 0, width, height) }
        else {
          if (shiftX || shiftY) {
            if (useRingScroll) {
              viewRingX = ((viewRingX - shiftX) % width + width) % width
              viewRingY = ((viewRingY - shiftY) % height + height) % height
            }
            else {
              viewContext.setTransform(1, 0, 0, 1, 0, 0)
              viewContext.globalCompositeOperation = 'copy'
              viewContext.drawImage(view, shiftX, shiftY)
              viewContext.globalCompositeOperation = 'source-over'
            }
            if (shiftX > 0) compose(map, at, ratio, 0, 0, shiftX, height)
            else if (shiftX < 0) compose(map, at, ratio, width + shiftX, 0, width, height)
            const yStripX0 = shiftX > 0 ? shiftX : 0
            const yStripX1 = shiftX < 0 ? width + shiftX : width
            if (shiftY > 0) compose(map, at, ratio, yStripX0, 0, yStripX1, shiftY)
            else if (shiftY < 0) compose(map, at, ratio, yStripX0, height + shiftY, yStripX1, height)
          }
          for (const { left, right, realTop, bottom } of dirty) {
            compose(map, at, ratio,
              Math.floor((at.x + left * zoom) * ratio) - 1, Math.floor((at.y + realTop * zoom) * ratio) - 1,
              Math.ceil((at.x + right * zoom) * ratio) + 1, Math.ceil((at.y + bottom * zoom) * ratio) + 1)
          }
        }
        composed = { x: at.x, y: at.y, zoom, ratio, revision }
      }
      context.save()
      context.setTransform(1, 0, 0, 1, 0, 0)
      if (viewRingX === 0 && viewRingY === 0) {
        context.globalCompositeOperation = 'copy'
        context.drawImage(view, 0, 0)
      }
      else {
        context.globalCompositeOperation = 'source-over'
        const w1 = width - viewRingX, h1 = height - viewRingY
        context.drawImage(view, viewRingX, viewRingY, w1, h1, 0, 0, w1, h1)
        if (viewRingX > 0) context.drawImage(view, 0, viewRingY, viewRingX, h1, w1, 0, viewRingX, h1)
        if (viewRingY > 0) context.drawImage(view, viewRingX, 0, w1, viewRingY, 0, h1, w1, viewRingY)
        if (viewRingX > 0 && viewRingY > 0) context.drawImage(view, 0, 0, viewRingX, viewRingY, w1, h1, viewRingX, viewRingY)
      }
      context.restore()
    },
    /** Retained capacity and summed raster bytes drawn this frame, not RSS/GPU memory. */
    cacheMemory: () => ({ entries: rasters.size, bytes: rasterBytes, inputBytes, frameBytes: drawnBytes, rebuiltChunks: builds, viewBytes: (view.width * view.height + nativeView.width * nativeView.height) * 4, limit: CACHE_BYTES }),
    frameMemory: () => ({ bytes: staging.width * staging.height * 4, limit: STAGING_BYTES }),
    materialMemory: () => materials?.memory() ?? { bytes: 0, limit: 2 * 1024 * 1024, entries: 0 },
    dispose(): void { clear(); materials?.dispose(); materials = null; atlas = null; source = null },
  }
}
