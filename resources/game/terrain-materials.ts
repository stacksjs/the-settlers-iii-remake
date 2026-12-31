import { REFERENCE_TERRAIN } from './reference-terrain'
import type { TerrainRule } from './engine/rules'
import { materialKey } from './engine/landscapes'
import type { Atlas } from './assets'

const FILL: Record<string, string> = { grass: '#6f9452', mountain: '#8b8a7f', sand: '#b8ad78', desert: '#c9b783', moor: '#6b6447', snow: '#e8ecef', swamp: '#5d7347', water: '#3c7f8a' }
const TEXTURE: Record<string, string> = { grass: 'terrain-grass', mountain: 'terrain-rock', sand: 'terrain-sand', desert: 'terrain-sand', water: 'terrain-water' }
const MATERIAL_CACHE_BYTES = 2 * 1024 * 1024
const shifts = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1 ? [0, 8, 16, 24] : [24, 16, 8, 0]
const SHIFT0 = shifts[0]!, SHIFT1 = shifts[1]!, SHIFT2 = shifts[2]!, OPAQUE = (255 << shifts[3]!) >>> 0
const MAX_COORD = 2 ** 24
const validNum = (n: number): boolean => Number.isFinite(n) && n >= -MAX_COORD && n <= MAX_COORD
const validVertex = (p: TerrainVertex): boolean => validNum(p.x) && validNum(p.y) && validNum(p.u) && validNum(p.v) && validNum(p.light)
interface Material { width: number, height: number, pixels: Uint32Array }
export interface TerrainVertex { x: number, y: number, u: number, v: number, light: number }

const IMAGE_KEYS: string[] = []
function imageKey(image: number): string {
  return IMAGE_KEYS[image] ?? (IMAGE_KEYS[image] = materialKey(image))
}

const LIGHT_LUTS = new Map<number, Uint8Array>()
function flatLightLut(light: number): Uint8Array {
  let lut = LIGHT_LUTS.get(light)
  if (!lut) {
    lut = new Uint8Array(256)
    for (let c = 0; c < 256; c++) {
      const v = Math.round(c * light)
      lut[c] = v > 255 ? 255 : v
    }
    if (LIGHT_LUTS.size >= 64) LIGHT_LUTS.delete(LIGHT_LUTS.keys().next().value!)
    LIGHT_LUTS.set(light, lut)
  }
  return lut
}

function fillOpaqueDarkTriangle(
  data: Uint32Array, width: number,
  minX: number, maxX: number, minY: number, maxY: number,
  dx0: number, dy0: number, c0: number, inc0: boolean, invDy0: number,
  dx1: number, dy1: number, c1: number, inc1: boolean, invDy1: number,
  dx2: number, dy2: number, c2: number, inc2: boolean, invDy2: number,
): void {
  for (let y = minY; y <= maxY; y++) {
    const yc = y + 0.5
    let left = minX, right = maxX

    const n0 = dx0 * yc + c0
    if (dy0 < 0) { const v = Math.ceil(n0 * invDy0 - 0.5); if (v > left) left = v }
    else if (dy0 > 0) { const v = Math.ceil(n0 * invDy0 - 0.5) - 1; if (v < right) right = v }
    else if (n0 < 0 || (n0 === 0 && !inc0)) continue

    const n1 = dx1 * yc + c1
    if (dy1 < 0) { const v = Math.ceil(n1 * invDy1 - 0.5); if (v > left) left = v }
    else if (dy1 > 0) { const v = Math.ceil(n1 * invDy1 - 0.5) - 1; if (v < right) right = v }
    else if (n1 < 0 || (n1 === 0 && !inc1)) continue

    const n2 = dx2 * yc + c2
    if (dy2 < 0) { const v = Math.ceil(n2 * invDy2 - 0.5); if (v > left) left = v }
    else if (dy2 > 0) { const v = Math.ceil(n2 * invDy2 - 0.5) - 1; if (v < right) right = v }
    else if (n2 < 0 || (n2 === 0 && !inc2)) continue

    if (left > right) continue
    const index = y * width + left
    data.fill(OPAQUE, index, index + right - left + 1)
  }
}

/** Native Canvas supplies the unchanged source colors.
 * Mesh coverage is separate: source pixels never inherit path antialiasing.
 */
export function createTerrainMaterials(document: Document, atlas: Atlas) {
  const materials = new Map<string, Material>()
  const hasImageFrame = new Map<number, boolean>()
  let bytes = 0, owners: Int16Array | null = null
  let lastMatKey = '', lastMat: Material | null = null
  // Reuse a single software-backed scratch canvas with willReadFrequently to
  // avoid up to 32 GPU->CPU readback stalls when loading terrain textures.
  let scratchCanvas: HTMLCanvasElement | null = null
  let scratchContext: CanvasRenderingContext2D | null = null
  const acquireScratch = (width: number, height: number): { canvas: HTMLCanvasElement, context: CanvasRenderingContext2D } => {
    if (!scratchCanvas) {
      scratchCanvas = document.createElement('canvas')
      scratchContext = scratchCanvas.getContext('2d', { willReadFrequently: true }) ?? scratchCanvas.getContext('2d')!
    }
    if (scratchCanvas.width !== width) scratchCanvas.width = width
    if (scratchCanvas.height !== height) scratchCanvas.height = height
    return { canvas: scratchCanvas, context: scratchContext! }
  }
  const release = (key: string): void => {
    if (key === lastMatKey) { lastMatKey = ''; lastMat = null }
    bytes -= materials.get(key)!.pixels.byteLength
    materials.delete(key)
  }
  const hasRefImage = (image: number): boolean => {
    let ok = hasImageFrame.get(image)
    if (ok === undefined) { ok = atlas.frames.has(imageKey(image)); hasImageFrame.set(image, ok) }
    return ok
  }
  function material(terrain: TerrainRule, image = terrain.landscape?.image): Material {
    const kind = terrain.id, selector = image !== undefined ? imageKey(image) : TEXTURE[kind] ?? kind
    if (selector === lastMatKey && lastMat) return lastMat
    const cachedDirect = materials.get(selector)
    if (cachedDirect) {
      if (materials.size >= 32) { materials.delete(selector); materials.set(selector, cachedDirect) }
      lastMatKey = selector; lastMat = cachedDirect
      return cachedDirect
    }
    const frame = atlas.frames.get(selector)?.[0], key = frame ? selector : `fallback:${terrain.landscape?.color ?? kind}`, cached = materials.get(key)
    if (cached) {
      if (materials.size >= 32) { materials.delete(key); materials.set(key, cached) }
      lastMatKey = key; lastMat = cached
      return cached
    }
    let width = 1, height = 1
    let data: Uint8ClampedArray
    if (frame?.width && frame.height) {
      width = frame.width; height = frame.height
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width * height > 65536) throw new RangeError('Terrain material exceeds its supported raster capacity')
      const { context } = acquireScratch(width, height)
      // TextureHandle defaults to NEAREST_FILTER in the pinned reference;
      // retain raw texels and select the nearest one after UV interpolation.
      context.drawImage(atlas.image, frame.x, frame.y, width, height, 0, 0, width, height)
      data = context.getImageData(0, 0, width, height).data
    }
    else {
      const { context } = acquireScratch(1, 1)
      context.fillStyle = terrain.landscape?.color ?? (Object.hasOwn(FILL, kind) ? FILL[kind]! : FILL.grass!)
      context.fillRect(0, 0, 1, 1)
      data = context.getImageData(0, 0, 1, 1).data
    }
    // The converted original terrain sources are opaque rectangular tiles.
    // Reject unsupported alpha instead of inventing ground beneath holes.
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) throw new Error('Terrain material must preserve opaque source coverage')
    const value = { width, height, pixels: new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4) }
    while (materials.size && (bytes + (owners?.byteLength ?? 0) + data.byteLength > MATERIAL_CACHE_BYTES || materials.size >= 32)) release(materials.keys().next().value!)
    materials.set(key, value); bytes += data.byteLength
    lastMatKey = key; lastMat = value
    return value
  }
  function ensureOwners(): Int16Array {
    if (!owners) {
      owners = new Int16Array(32 * 32).fill(-1)
      REFERENCE_TERRAIN.positions.forEach(([x, y, size], index) => {
        for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) owners![(y + dy) * 32 + x + dx] = index
      })
      while (materials.size && bytes + owners.byteLength > MATERIAL_CACHE_BYTES) release(materials.keys().next().value!)
    }
    return owners
  }
  function referenceSampler(terrain: TerrainRule, image: number): (u: number, v: number) => number {
    const ownerGrid = ensureOwners()
    let lastImage = image, source = material(terrain, image)
    let pos = REFERENCE_TERRAIN.positions[image]!, px0 = pos[0] * 32, py0 = pos[1] * 32
    let sw = source.width, sh = source.height, sp = source.pixels
    return (u, v) => {
      // LWJGLDrawContext uses CLAMP_TO_EDGE, not tile-local wrapping. The
      // reference writes images in index order, so image105 owns image98's
      // shared cell. Empty atlas cells preserve transparent source coverage.
      if (u < 0) u = 0; else if (u > 1023) u = 1023
      if (v < 0) v = 0; else if (v > 1023) v = 1023
      const owner = ownerGrid[(v >> 5) * 32 + (u >> 5)]!
      if (owner < 0) return 0
      if (owner !== lastImage) {
        source = material(terrain, owner); lastImage = owner
        pos = REFERENCE_TERRAIN.positions[owner]!; px0 = pos[0] * 32; py0 = pos[1] * 32
        sw = source.width; sh = source.height; sp = source.pixels
      }
      return sp[((v - py0) % sh) * sw + ((u - px0) % sw)]!
    }
  }
  return {
    sampler(terrain: TerrainRule, a: TerrainVertex, b: TerrainVertex, c: TerrainVertex, image?: number): (x: number, y: number) => number {
      if (typeof terrain.id !== 'string' || !validVertex(a) || !validVertex(b) || !validVertex(c)) throw new RangeError('Invalid terrain material sampling')
      const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y, area = bx * cy - by * cx
      // The raster skips collapsed faces. Do not divide by zero or allocate
      // materials for geometry with no coverage.
      if (area === 0) return () => 0
      const ux = (b.u - a.u) * cy - (c.u - a.u) * by, uy = (c.u - a.u) * bx - (b.u - a.u) * cx
      const vx = (b.v - a.v) * cy - (c.v - a.v) * by, vy = (c.v - a.v) * bx - (b.v - a.v) * cx
      const u0 = a.u * area - ux * (a.x - 0.5) - uy * (a.y - 0.5), v0 = a.v * area - vx * (a.x - 0.5) - vy * (a.y - 0.5)
      const lx = (b.light - a.light) * cy - (c.light - a.light) * by, ly = (c.light - a.light) * bx - (b.light - a.light) * cx
      const l0 = a.light * area - lx * (a.x - 0.5) - ly * (a.y - 0.5)
      const reference = image !== undefined && hasRefImage(image) ? referenceSampler(terrain, image) : null
      const source = reference ? null : material(terrain, image)
      const sw = source?.width ?? 0, sh = source?.height ?? 0, sp = source?.pixels
      return (x, y) => {
        const u = Math.floor((u0 + ux * x + uy * y) / area), v = Math.floor((v0 + vx * x + vy * y) / area)
        const pixel = reference ? reference(u, v) : sp![((v % sh + sh) % sh) * sw + ((u % sw + sw) % sw)]!
        if (pixel === 0) return 0
        // Match the reference fragment shader: interpolate light first, then
        // multiply source RGB. Saturate only the final RGBA8 channels.
        const light = Math.max(0, (l0 + lx * x + ly * y) / area)
        if (light === 0) return OPAQUE
        return OPAQUE | Math.min(255, Math.round((pixel >>> SHIFT0 & 255) * light)) << SHIFT0
          | Math.min(255, Math.round((pixel >>> SHIFT1 & 255) * light)) << SHIFT1
          | Math.min(255, Math.round((pixel >>> SHIFT2 & 255) * light)) << SHIFT2
      }
    },
    /** Fused triangle rasterizer and material sampler matching paintTriangle + sampler bit-for-bit. */
    paint(data: Uint32Array, width: number, height: number, terrain: TerrainRule, a: TerrainVertex, b: TerrainVertex, c: TerrainVertex, image?: number): void {
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width * height !== data.length) throw new RangeError('Invalid terrain raster dimensions')
      if (typeof terrain.id !== 'string' || !validVertex(a) || !validVertex(b) || !validVertex(c)) throw new RangeError('Invalid terrain material sampling')
      this.paintTrusted(data, width, height, terrain, a, b, c, image)
    },
    /** Dedicated zero-material fast path for completely unexplored shroud triangles. */
    paintDarkTrusted(data: Uint32Array, width: number, height: number, a: TerrainVertex, b: TerrainVertex, c: TerrainVertex): void {
      const ax = a.x, ay = a.y, bx0 = b.x - ax, by0 = b.y - ay, cx0 = c.x - ax, cy0 = c.y - ay
      const area = bx0 * cy0 - by0 * cx0
      if (area === 0) return

      let px1 = b.x, py1 = b.y, px2 = c.x, py2 = c.y
      if (area < 0) { const tx = px1, ty = py1; px1 = px2; py1 = py2; px2 = tx; py2 = ty }

      const dx0 = px1 - ax, dy0 = py1 - ay, c0 = dy0 * ax - dx0 * ay, inc0 = dy0 < 0 || (dy0 === 0 && dx0 > 0)
      const dx1 = px2 - px1, dy1 = py2 - py1, c1 = dy1 * px1 - dx1 * py1, inc1 = dy1 < 0 || (dy1 === 0 && dx1 > 0)
      const dx2 = ax - px2, dy2 = ay - py2, c2 = dy2 * px2 - dx2 * py2, inc2 = dy2 < 0 || (dy2 === 0 && dx2 > 0)

      const minX = Math.max(0, Math.ceil((ax < px1 ? (ax < px2 ? ax : px2) : (px1 < px2 ? px1 : px2)) - 0.5))
      const maxX = Math.min(width - 1, Math.floor((ax > px1 ? (ax > px2 ? ax : px2) : (px1 > px2 ? px1 : px2)) - 0.5))
      const minY = Math.max(0, Math.ceil((ay < py1 ? (ay < py2 ? ay : py2) : (py1 < py2 ? py1 : py2)) - 0.5))
      const maxY = Math.min(height - 1, Math.floor((ay > py1 ? (ay > py2 ? ay : py2) : (py1 > py2 ? py1 : py2)) - 0.5))
      if (minX > maxX || minY > maxY) return

      fillOpaqueDarkTriangle(
        data, width, minX, maxX, minY, maxY,
        dx0, dy0, c0, inc0, dy0 !== 0 ? 1 / dy0 : 0,
        dx1, dy1, c1, inc1, dy1 !== 0 ? 1 / dy1 : 0,
        dx2, dy2, c2, inc2, dy2 !== 0 ? 1 / dy2 : 0,
      )
    },
    /** Fast-path rasterizer for callers (e.g. terrain-view.ts) that pre-validate chunk dimensions and vertices. */
    paintTrusted(data: Uint32Array, width: number, height: number, terrain: TerrainRule, a: TerrainVertex, b: TerrainVertex, c: TerrainVertex, image?: number): void {
      const ax = a.x, ay = a.y, bx0 = b.x - ax, by0 = b.y - ay, cx0 = c.x - ax, cy0 = c.y - ay
      const area = bx0 * cy0 - by0 * cx0
      if (area === 0) return

      let px1 = b.x, py1 = b.y, px2 = c.x, py2 = c.y
      if (area < 0) { const tx = px1, ty = py1; px1 = px2; py1 = py2; px2 = tx; py2 = ty }

      const dx0 = px1 - ax, dy0 = py1 - ay, c0 = dy0 * ax - dx0 * ay, inc0 = dy0 < 0 || (dy0 === 0 && dx0 > 0)
      const dx1 = px2 - px1, dy1 = py2 - py1, c1 = dy1 * px1 - dx1 * py1, inc1 = dy1 < 0 || (dy1 === 0 && dx1 > 0)
      const dx2 = ax - px2, dy2 = ay - py2, c2 = dy2 * px2 - dx2 * py2, inc2 = dy2 < 0 || (dy2 === 0 && dx2 > 0)

      const minX = Math.max(0, Math.ceil((ax < px1 ? (ax < px2 ? ax : px2) : (px1 < px2 ? px1 : px2)) - 0.5))
      const maxX = Math.min(width - 1, Math.floor((ax > px1 ? (ax > px2 ? ax : px2) : (px1 > px2 ? px1 : px2)) - 0.5))
      const minY = Math.max(0, Math.ceil((ay < py1 ? (ay < py2 ? ay : py2) : (py1 < py2 ? py1 : py2)) - 0.5))
      const maxY = Math.min(height - 1, Math.floor((ay > py1 ? (ay > py2 ? ay : py2) : (py1 > py2 ? py1 : py2)) - 0.5))
      if (minX > maxX || minY > maxY) return

      const dark = a.light === 0 && b.light === 0 && c.light === 0
      const useRef = image !== undefined && hasRefImage(image)
      const invDy0 = dy0 !== 0 ? 1 / dy0 : 0
      const invDy1 = dy1 !== 0 ? 1 / dy1 : 0
      const invDy2 = dy2 !== 0 ? 1 / dy2 : 0
      // Unexplored non-reference triangles are always solid opaque black (all terrain
      // materials have alpha 255), so skip material lookup and UV/light gradients completely.
      if (dark && !useRef) {
        fillOpaqueDarkTriangle(data, width, minX, maxX, minY, maxY, dx0, dy0, c0, inc0, invDy0, dx1, dy1, c1, inc1, invDy1, dx2, dy2, c2, inc2, invDy2)
        return
      }

      const ownerGrid = useRef ? ensureOwners() : null
      let lastImage = image ?? -1
      let source = material(terrain, image)
      let pos = useRef ? REFERENCE_TERRAIN.positions[lastImage]! : null
      let rx0 = pos ? pos[0] * 32 : 0, ry0 = pos ? pos[1] * 32 : 0
      let sw = source.width, sh = source.height, sp = source.pixels
      let maskW = (sw & (sw - 1)) === 0 ? sw - 1 : -1
      let maskH = (sh & (sh - 1)) === 0 ? sh - 1 : -1
      // Verify once per triangle whether all UVs stay strictly inside a single
      // ownerGrid material (true for >95% of faces) so the inner loop skips
      // clamping, ownerGrid lookup, and material switching completely.
      let singleOwner = false
      if (ownerGrid && pos) {
        const minU = Math.floor(Math.min(a.u, b.u, c.u))
        const maxU = Math.floor(Math.max(a.u, b.u, c.u))
        const minV = Math.floor(Math.min(a.v, b.v, c.v))
        const maxV = Math.floor(Math.max(a.v, b.v, c.v))
        if (minU >= rx0 && maxU < rx0 + sw && minV >= ry0 && maxV < ry0 + sh && minU >= 0 && maxU <= 1023 && minV >= 0 && maxV <= 1023) {
          singleOwner = true
          const gx0 = minU >> 5, gx1 = maxU >> 5, gy0 = minV >> 5, gy1 = maxV >> 5
          for (let gy = gy0; gy <= gy1 && singleOwner; gy++) {
            const grow = gy * 32
            for (let gx = gx0; gx <= gx1; gx++) {
              if (ownerGrid[grow + gx] !== lastImage) { singleOwner = false; break }
            }
          }
        }
      }
      // Unexplored reference triangles whose UVs stay inside one opaque atlas cell
      // are also guaranteed solid opaque black — skip UV/light math completely.
      if (dark && singleOwner) {
        fillOpaqueDarkTriangle(data, width, minX, maxX, minY, maxY, dx0, dy0, c0, inc0, invDy0, dx1, dy1, c1, inc1, invDy1, dx2, dy2, c2, inc2, invDy2)
        return
      }

      const ux = (b.u - a.u) * cy0 - (c.u - a.u) * by0, uy = (c.u - a.u) * bx0 - (b.u - a.u) * cx0
      const vx = (b.v - a.v) * cy0 - (c.v - a.v) * by0, vy = (c.v - a.v) * bx0 - (b.v - a.v) * cx0
      const u0 = a.u * area - ux * (ax - 0.5) - uy * (ay - 0.5), v0 = a.v * area - vx * (ax - 0.5) - vy * (ay - 0.5)
      const lx = (b.light - a.light) * cy0 - (c.light - a.light) * by0, ly = (c.light - a.light) * bx0 - (b.light - a.light) * cx0
      const l0 = a.light * area - lx * (ax - 0.5) - ly * (ay - 0.5)
      const flatLight = !dark && lx === 0 && ly === 0 ? Math.max(0, a.light) : -1
      const flatLut = flatLight >= 0 && flatLight !== 1 ? flatLightLut(flatLight) : null

      const invArea = 1 / area
      // Fast specialized outer-dispatched singleOwner power-of-two paths (>95% of all faces):
      // hoists pow2/flatLut/area-sign checks and uses bit-shifts instead of per-pixel branches & multiplies.
      if (singleOwner && maskW >= 0 && maskH >= 0 && area > 0) {
        const swShift = 31 - Math.clz32(sw)
        const duDx = ux * invArea, dvDx = vx * invArea
        if (flatLight >= 0) {
          if (!flatLut) {
            for (let y = minY; y <= maxY; y++) {
              const yc = y + 0.5
              let left = minX, right = maxX
              const n0 = dx0 * yc + c0
              if (dy0 < 0) { const v = Math.ceil(n0 * invDy0 - 0.5); if (v > left) left = v }
              else if (dy0 > 0) { const v = Math.ceil(n0 * invDy0 - 0.5) - 1; if (v < right) right = v }
              else if (n0 < 0 || (n0 === 0 && !inc0)) continue
              const n1 = dx1 * yc + c1
              if (dy1 < 0) { const v = Math.ceil(n1 * invDy1 - 0.5); if (v > left) left = v }
              else if (dy1 > 0) { const v = Math.ceil(n1 * invDy1 - 0.5) - 1; if (v < right) right = v }
              else if (n1 < 0 || (n1 === 0 && !inc1)) continue
              const n2 = dx2 * yc + c2
              if (dy2 < 0) { const v = Math.ceil(n2 * invDy2 - 0.5); if (v > left) left = v }
              else if (dy2 > 0) { const v = Math.ceil(n2 * invDy2 - 0.5) - 1; if (v < right) right = v }
              else if (n2 < 0 || (n2 === 0 && !inc2)) continue
              if (left > right) continue
              let uCur = (u0 + uy * y + ux * left) * invArea - rx0
              let vCur = (v0 + vy * y + vx * left) * invArea - ry0
              for (let index = y * width + left, end = y * width + right; index <= end; index++, uCur += duDx, vCur += dvDx) {
                data[index] = sp[(((vCur | 0) & maskH) << swShift) | ((uCur | 0) & maskW)]!
              }
            }
          }
          else {
            for (let y = minY; y <= maxY; y++) {
              const yc = y + 0.5
              let left = minX, right = maxX
              const n0 = dx0 * yc + c0
              if (dy0 < 0) { const v = Math.ceil(n0 * invDy0 - 0.5); if (v > left) left = v }
              else if (dy0 > 0) { const v = Math.ceil(n0 * invDy0 - 0.5) - 1; if (v < right) right = v }
              else if (n0 < 0 || (n0 === 0 && !inc0)) continue
              const n1 = dx1 * yc + c1
              if (dy1 < 0) { const v = Math.ceil(n1 * invDy1 - 0.5); if (v > left) left = v }
              else if (dy1 > 0) { const v = Math.ceil(n1 * invDy1 - 0.5) - 1; if (v < right) right = v }
              else if (n1 < 0 || (n1 === 0 && !inc1)) continue
              const n2 = dx2 * yc + c2
              if (dy2 < 0) { const v = Math.ceil(n2 * invDy2 - 0.5); if (v > left) left = v }
              else if (dy2 > 0) { const v = Math.ceil(n2 * invDy2 - 0.5) - 1; if (v < right) right = v }
              else if (n2 < 0 || (n2 === 0 && !inc2)) continue
              if (left > right) continue
              let uCur = (u0 + uy * y + ux * left) * invArea - rx0
              let vCur = (v0 + vy * y + vx * left) * invArea - ry0
              for (let index = y * width + left, end = y * width + right; index <= end; index++, uCur += duDx, vCur += dvDx) {
                const pixel = sp[(((vCur | 0) & maskH) << swShift) | ((uCur | 0) & maskW)]!
                data[index] = OPAQUE | flatLut[pixel >>> SHIFT0 & 255]! << SHIFT0 | flatLut[pixel >>> SHIFT1 & 255]! << SHIFT1 | flatLut[pixel >>> SHIFT2 & 255]! << SHIFT2
              }
            }
          }
        }
        else {
          const dlDx = lx * invArea
          for (let y = minY; y <= maxY; y++) {
            const yc = y + 0.5
            let left = minX, right = maxX
            const n0 = dx0 * yc + c0
            if (dy0 < 0) { const v = Math.ceil(n0 * invDy0 - 0.5); if (v > left) left = v }
            else if (dy0 > 0) { const v = Math.ceil(n0 * invDy0 - 0.5) - 1; if (v < right) right = v }
            else if (n0 < 0 || (n0 === 0 && !inc0)) continue
            const n1 = dx1 * yc + c1
            if (dy1 < 0) { const v = Math.ceil(n1 * invDy1 - 0.5); if (v > left) left = v }
            else if (dy1 > 0) { const v = Math.ceil(n1 * invDy1 - 0.5) - 1; if (v < right) right = v }
            else if (n1 < 0 || (n1 === 0 && !inc1)) continue
            const n2 = dx2 * yc + c2
            if (dy2 < 0) { const v = Math.ceil(n2 * invDy2 - 0.5); if (v > left) left = v }
            else if (dy2 > 0) { const v = Math.ceil(n2 * invDy2 - 0.5) - 1; if (v < right) right = v }
            else if (n2 < 0 || (n2 === 0 && !inc2)) continue
            if (left > right) continue
            let uCur = (u0 + uy * y + ux * left) * invArea - rx0
            let vCur = (v0 + vy * y + vx * left) * invArea - ry0
            let light = (l0 + ly * y + lx * left) * invArea
            for (let index = y * width + left, end = y * width + right; index <= end; index++, uCur += duDx, vCur += dvDx, light += dlDx) {
              if (light <= 0) { data[index] = OPAQUE; continue }
              const pixel = sp[(((vCur | 0) & maskH) << swShift) | ((uCur | 0) & maskW)]!
              const r = ((pixel >>> SHIFT0 & 255) * light + 0.5) | 0
              const g = ((pixel >>> SHIFT1 & 255) * light + 0.5) | 0
              const bl = ((pixel >>> SHIFT2 & 255) * light + 0.5) | 0
              data[index] = OPAQUE | (r > 255 ? 255 : r) << SHIFT0 | (g > 255 ? 255 : g) << SHIFT1 | (bl > 255 ? 255 : bl) << SHIFT2
            }
          }
        }
        return
      }
      for (let y = minY; y <= maxY; y++) {
        const yc = y + 0.5
        let left = minX, right = maxX

        const n0 = dx0 * yc + c0
        if (dy0 < 0) { const v = Math.ceil(n0 * invDy0 - 0.5); if (v > left) left = v }
        else if (dy0 > 0) { const v = Math.ceil(n0 * invDy0 - 0.5) - 1; if (v < right) right = v }
        else if (n0 < 0 || (n0 === 0 && !inc0)) continue

        const n1 = dx1 * yc + c1
        if (dy1 < 0) { const v = Math.ceil(n1 * invDy1 - 0.5); if (v > left) left = v }
        else if (dy1 > 0) { const v = Math.ceil(n1 * invDy1 - 0.5) - 1; if (v < right) right = v }
        else if (n1 < 0 || (n1 === 0 && !inc1)) continue

        const n2 = dx2 * yc + c2
        if (dy2 < 0) { const v = Math.ceil(n2 * invDy2 - 0.5); if (v > left) left = v }
        else if (dy2 > 0) { const v = Math.ceil(n2 * invDy2 - 0.5) - 1; if (v < right) right = v }
        else if (n2 < 0 || (n2 === 0 && !inc2)) continue

        if (left > right) continue
        const uBase = u0 + uy * y, vBase = v0 + vy * y, lBase = l0 + ly * y
        let index = y * width + left
        if (ownerGrid && !singleOwner) {
          if (dark) {
            for (let x = left; x <= right; x++, index++) {
              let u = Math.floor((uBase + ux * x) * invArea)
              let v = Math.floor((vBase + vx * x) * invArea)
              if (u < 0) u = 0; else if (u > 1023) u = 1023
              if (v < 0) v = 0; else if (v > 1023) v = 1023
              const owner = ownerGrid[(v >> 5) * 32 + (u >> 5)]!
              if (owner < 0) continue
              if (owner !== lastImage) {
                source = material(terrain, owner); lastImage = owner
                pos = REFERENCE_TERRAIN.positions[owner]!; rx0 = pos[0] * 32; ry0 = pos[1] * 32
                sw = source.width; sh = source.height; sp = source.pixels
                maskW = (sw & (sw - 1)) === 0 ? sw - 1 : -1
                maskH = (sh & (sh - 1)) === 0 ? sh - 1 : -1
              }
              const du = u - rx0, dv = v - ry0
              if (sp[(maskH >= 0 ? dv & maskH : dv % sh) * sw + (maskW >= 0 ? du & maskW : du % sw)]! !== 0) data[index] = OPAQUE
            }
          }
          else if (flatLight >= 0) {
            for (let x = left; x <= right; x++, index++) {
              let u = Math.floor((uBase + ux * x) * invArea)
              let v = Math.floor((vBase + vx * x) * invArea)
              if (u < 0) u = 0; else if (u > 1023) u = 1023
              if (v < 0) v = 0; else if (v > 1023) v = 1023
              const owner = ownerGrid[(v >> 5) * 32 + (u >> 5)]!
              if (owner < 0) continue
              if (owner !== lastImage) {
                source = material(terrain, owner); lastImage = owner
                pos = REFERENCE_TERRAIN.positions[owner]!; rx0 = pos[0] * 32; ry0 = pos[1] * 32
                sw = source.width; sh = source.height; sp = source.pixels
                maskW = (sw & (sw - 1)) === 0 ? sw - 1 : -1
                maskH = (sh & (sh - 1)) === 0 ? sh - 1 : -1
              }
              const du = u - rx0, dv = v - ry0
              const pixel = sp[(maskH >= 0 ? dv & maskH : dv % sh) * sw + (maskW >= 0 ? du & maskW : du % sw)]!
              if (pixel === 0) continue
              data[index] = flatLut
                ? OPAQUE | flatLut[pixel >>> SHIFT0 & 255]! << SHIFT0 | flatLut[pixel >>> SHIFT1 & 255]! << SHIFT1 | flatLut[pixel >>> SHIFT2 & 255]! << SHIFT2
                : pixel
            }
          }
          else {
            for (let x = left; x <= right; x++, index++) {
              let u = Math.floor((uBase + ux * x) * invArea)
              let v = Math.floor((vBase + vx * x) * invArea)
              if (u < 0) u = 0; else if (u > 1023) u = 1023
              if (v < 0) v = 0; else if (v > 1023) v = 1023
              const owner = ownerGrid[(v >> 5) * 32 + (u >> 5)]!
              if (owner < 0) continue
              if (owner !== lastImage) {
                source = material(terrain, owner); lastImage = owner
                pos = REFERENCE_TERRAIN.positions[owner]!; rx0 = pos[0] * 32; ry0 = pos[1] * 32
                sw = source.width; sh = source.height; sp = source.pixels
                maskW = (sw & (sw - 1)) === 0 ? sw - 1 : -1
                maskH = (sh & (sh - 1)) === 0 ? sh - 1 : -1
              }
              const du = u - rx0, dv = v - ry0
              const pixel = sp[(maskH >= 0 ? dv & maskH : dv % sh) * sw + (maskW >= 0 ? du & maskW : du % sw)]!
              if (pixel === 0) continue
              const light = (lBase + lx * x) * invArea
              if (light <= 0) { data[index] = OPAQUE; continue }
              const r = ((pixel >>> SHIFT0 & 255) * light + 0.5) | 0
              const g = ((pixel >>> SHIFT1 & 255) * light + 0.5) | 0
              const bl = ((pixel >>> SHIFT2 & 255) * light + 0.5) | 0
              data[index] = OPAQUE | (r > 255 ? 255 : r) << SHIFT0 | (g > 255 ? 255 : g) << SHIFT1 | (bl > 255 ? 255 : bl) << SHIFT2
            }
          }
        }
        else if (dark) {
          // All terrain materials are verified opaque (alpha === 255), so a dark scanline is solid OPAQUE black.
          data.fill(OPAQUE, index, index + right - left + 1)
        }
        else if (singleOwner) {
          const posArea = area > 0
          let uNum = uBase + ux * left, vNum = vBase + vx * left
          if (flatLight >= 0) {
            if (posArea) {
              for (let x = left; x <= right; x++, index++, uNum += ux, vNum += vx) {
                const du = ((uNum * invArea) | 0) - rx0
                const dv = ((vNum * invArea) | 0) - ry0
                const pixel = sp[(maskH >= 0 ? dv & maskH : dv % sh) * sw + (maskW >= 0 ? du & maskW : du % sw)]!
                data[index] = flatLut
                  ? OPAQUE | flatLut[pixel >>> SHIFT0 & 255]! << SHIFT0 | flatLut[pixel >>> SHIFT1 & 255]! << SHIFT1 | flatLut[pixel >>> SHIFT2 & 255]! << SHIFT2
                  : pixel
              }
            }
            else {
              for (let x = left; x <= right; x++, index++, uNum += ux, vNum += vx) {
                const du = Math.floor(uNum * invArea) - rx0
                const dv = Math.floor(vNum * invArea) - ry0
                const pixel = sp[(maskH >= 0 ? dv & maskH : dv % sh) * sw + (maskW >= 0 ? du & maskW : du % sw)]!
                data[index] = flatLut
                  ? OPAQUE | flatLut[pixel >>> SHIFT0 & 255]! << SHIFT0 | flatLut[pixel >>> SHIFT1 & 255]! << SHIFT1 | flatLut[pixel >>> SHIFT2 & 255]! << SHIFT2
                  : pixel
              }
            }
          }
          else {
            let lNum = lBase + lx * left
            if (posArea) {
              for (let x = left; x <= right; x++, index++, uNum += ux, vNum += vx, lNum += lx) {
                const du = ((uNum * invArea) | 0) - rx0
                const dv = ((vNum * invArea) | 0) - ry0
                const pixel = sp[(maskH >= 0 ? dv & maskH : dv % sh) * sw + (maskW >= 0 ? du & maskW : du % sw)]!
                const light = lNum * invArea
                if (light <= 0) { data[index] = OPAQUE; continue }
                const r = ((pixel >>> SHIFT0 & 255) * light + 0.5) | 0
                const g = ((pixel >>> SHIFT1 & 255) * light + 0.5) | 0
                const bl = ((pixel >>> SHIFT2 & 255) * light + 0.5) | 0
                data[index] = OPAQUE | (r > 255 ? 255 : r) << SHIFT0 | (g > 255 ? 255 : g) << SHIFT1 | (bl > 255 ? 255 : bl) << SHIFT2
              }
            }
            else {
              for (let x = left; x <= right; x++, index++, uNum += ux, vNum += vx, lNum += lx) {
                const du = Math.floor(uNum * invArea) - rx0
                const dv = Math.floor(vNum * invArea) - ry0
                const pixel = sp[(maskH >= 0 ? dv & maskH : dv % sh) * sw + (maskW >= 0 ? du & maskW : du % sw)]!
                const light = lNum * invArea
                if (light <= 0) { data[index] = OPAQUE; continue }
                const r = ((pixel >>> SHIFT0 & 255) * light + 0.5) | 0
                const g = ((pixel >>> SHIFT1 & 255) * light + 0.5) | 0
                const bl = ((pixel >>> SHIFT2 & 255) * light + 0.5) | 0
                data[index] = OPAQUE | (r > 255 ? 255 : r) << SHIFT0 | (g > 255 ? 255 : g) << SHIFT1 | (bl > 255 ? 255 : bl) << SHIFT2
              }
            }
          }
        }
        else if (flatLight >= 0) {
          let uNum = uBase + ux * left, vNum = vBase + vx * left
          for (let x = left; x <= right; x++, index++, uNum += ux, vNum += vx) {
            const u = Math.floor(uNum * invArea)
            const v = Math.floor(vNum * invArea)
            const tu = maskW >= 0 ? u & maskW : ((u % sw) + sw) % sw
            const tv = maskH >= 0 ? v & maskH : ((v % sh) + sh) % sh
            const pixel = sp[tv * sw + tu]!
            if (pixel === 0) continue
            data[index] = flatLut
              ? OPAQUE | flatLut[pixel >>> SHIFT0 & 255]! << SHIFT0 | flatLut[pixel >>> SHIFT1 & 255]! << SHIFT1 | flatLut[pixel >>> SHIFT2 & 255]! << SHIFT2
              : pixel
          }
        }
        else {
          let uNum = uBase + ux * left, vNum = vBase + vx * left, lNum = lBase + lx * left
          for (let x = left; x <= right; x++, index++, uNum += ux, vNum += vx, lNum += lx) {
            const u = Math.floor(uNum * invArea)
            const v = Math.floor(vNum * invArea)
            const tu = maskW >= 0 ? u & maskW : ((u % sw) + sw) % sw
            const tv = maskH >= 0 ? v & maskH : ((v % sh) + sh) % sh
            const pixel = sp[tv * sw + tu]!
            if (pixel === 0) continue
            const light = lNum * invArea
            if (light <= 0) { data[index] = OPAQUE; continue }
            const r = ((pixel >>> SHIFT0 & 255) * light + 0.5) | 0
            const g = ((pixel >>> SHIFT1 & 255) * light + 0.5) | 0
            const bl = ((pixel >>> SHIFT2 & 255) * light + 0.5) | 0
            data[index] = OPAQUE | (r > 255 ? 255 : r) << SHIFT0 | (g > 255 ? 255 : g) << SHIFT1 | (bl > 255 ? 255 : bl) << SHIFT2
          }
        }
      }
    },
    memory: () => ({ bytes: bytes + (owners?.byteLength ?? 0), limit: MATERIAL_CACHE_BYTES, entries: materials.size }),
    dispose() {
      materials.clear(); bytes = 0; owners = null; lastMatKey = ''; lastMat = null
      if (scratchCanvas) { scratchCanvas.width = scratchCanvas.height = 0; scratchCanvas = null; scratchContext = null }
    },
  }
}
