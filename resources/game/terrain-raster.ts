import type { Point } from './engine'

const MAX_COORD = 2 ** 24
const validCoord = (v: number): boolean => Number.isFinite(v) && v >= -MAX_COORD && v <= MAX_COORD

/** Opaque pixel-centre coverage with one owner per shared mesh edge.
 * Coordinates are on the backing-store grid. Later calls win at overlapping
 * geometry; the caller retains the mesh's actual face order.
 */
export function paintTriangle(data: Uint32Array, width: number, height: number, a: Point, b: Point, c: Point, sample: (x: number, y: number) => number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || width * height !== data.length) throw new RangeError('Invalid terrain raster dimensions')
  const ax = a.x, ay = a.y
  let bx = b.x, by = b.y, cx = c.x, cy = c.y
  if (!validCoord(ax) || !validCoord(ay) || !validCoord(bx) || !validCoord(by) || !validCoord(cx) || !validCoord(cy)) throw new RangeError('Invalid terrain raster coordinates')
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  if (area === 0) return
  if (area < 0) { const tx = bx, ty = by; bx = cx; by = cy; cx = tx; cy = ty }

  const dx0 = bx - ax, dy0 = by - ay, c0 = dy0 * ax - dx0 * ay, inc0 = dy0 < 0 || (dy0 === 0 && dx0 > 0)
  const dx1 = cx - bx, dy1 = cy - by, c1 = dy1 * bx - dx1 * by, inc1 = dy1 < 0 || (dy1 === 0 && dx1 > 0)
  const dx2 = ax - cx, dy2 = ay - cy, c2 = dy2 * cx - dx2 * cy, inc2 = dy2 < 0 || (dy2 === 0 && dx2 > 0)

  const minX = Math.max(0, Math.ceil((ax < bx ? (ax < cx ? ax : cx) : (bx < cx ? bx : cx)) - 0.5))
  const maxX = Math.min(width - 1, Math.floor((ax > bx ? (ax > cx ? ax : cx) : (bx > cx ? bx : cx)) - 0.5))
  const minY = Math.max(0, Math.ceil((ay < by ? (ay < cy ? ay : cy) : (by < cy ? by : cy)) - 0.5))
  const maxY = Math.min(height - 1, Math.floor((ay > by ? (ay > cy ? ay : cy) : (by > cy ? by : cy)) - 0.5))

  const invDy0 = dy0 !== 0 ? 1 / dy0 : 0
  const invDy1 = dy1 !== 0 ? 1 / dy1 : 0
  const invDy2 = dy2 !== 0 ? 1 / dy2 : 0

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
    let index = y * width + left
    for (let x = left; x <= right; x++) {
      const pixel = sample(x, y)
      // Original source tiles are opaque. A zero from an unallocated reference
      // atlas cell has alpha zero and leaves the previous face untouched.
      if (pixel !== 0) data[index] = pixel
      index++
    }
  }
}
