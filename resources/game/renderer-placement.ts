import type { Point, Session } from './engine'
import { toView } from './engine/runtime'
import { perceivedHeight } from './engine/perception'
import type { PlacementYieldInfo } from './placement-yield'

export interface PlacementSpot {
  x: number
  y: number
  tile: number
  dist: number
}

const PLACE_FILLS = Array.from({ length: 8 }, (_, d) => `rgba(145, 228, 152, ${Math.max(0.24, 0.72 - d * 0.065).toFixed(3)})`)
const PLACE_STROKES = Array.from({ length: 8 }, (_, d) => `rgba(24, 48, 28, ${(Math.max(0.24, 0.72 - d * 0.065) * 0.9).toFixed(3)})`)

/** Returns the closest valid placement spot within `maxDist` tiles of `cursor`, or null if none qualify. */
export function nearestPlacementSnapSpot<T extends PlacementSpot>(spots: readonly T[], cursor: Point, maxDist = 3): T | null {
  let best: T | null = null
  let bestDist = maxDist + 1
  let bestSq = Infinity
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i]!
    if (s.dist <= 0 || s.dist > maxDist) continue
    const dx = s.x - cursor.x, dy = s.y - cursor.y
    const sq = dx * dx + dy * dy
    if (s.dist < bestDist || (s.dist === bestDist && sq < bestSq)) {
      best = s; bestDist = s.dist; bestSq = sq
    }
  }
  return best
}

export interface SpriteGroupRef {
  image: CanvasImageSource
  frames: readonly { x: number, y: number, width: number, height: number, offsetX: number, offsetY: number }[]
}

/** Draws Settlers III buildable-spot markers around the hovered cursor (using DAT 04:6 sprites when loaded). */
export function drawPlacementSpotGrid(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  cursor: Point,
  spots: readonly PlacementSpot[],
  camX: number,
  camY: number,
  zoom: number,
  markSprite?: SpriteGroupRef | null,
): void {
  if (!spots.length) return
  const viewer = session.state.players[player - 1]!
  const map = session.state.map
  const vis = viewer.visible, memElev = viewer.memory?.elevation, elevArr = map.elevation
  const frames = markSprite?.frames
  const hasSprite = !!(markSprite && frames && frames.length > 0)
  if (hasSprite) {
    const img = markSprite!.image
    const fLen = frames!.length
    ctx.save()
    let lastAlpha = -1
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i]!
      if (spot.x === cursor.x && spot.y === cursor.y) continue
      const el = memElev && vis[spot.tile] === 0 ? memElev[spot.tile]! : elevArr[spot.tile]!
      const px = camX + (spot.x * 16 - spot.y * 8) * zoom, py = camY + (spot.y * 9 - el * 2) * zoom
      const f = frames![Math.min(fLen - 1, spot.dist)]!
      if (!f.width) continue
      const alpha = Math.max(0.38, 0.92 - spot.dist * 0.07)
      if (alpha !== lastAlpha) { ctx.globalAlpha = alpha; lastAlpha = alpha }
      ctx.drawImage(img, f.x, f.y, f.width, f.height, px + f.offsetX * zoom, py + f.offsetY * zoom, f.width * zoom, f.height * zoom)
    }
    ctx.restore()
    return
  }
  const r = 3.2 * zoom
  ctx.save()
  ctx.lineWidth = Math.max(1, 0.9 * zoom)
  let lastDist = -1
  for (let i = 0; i < spots.length; i++) {
    const spot = spots[i]!
    if (spot.x === cursor.x && spot.y === cursor.y) continue
    const el = memElev && vis[spot.tile] === 0 ? memElev[spot.tile]! : elevArr[spot.tile]!
    const px = camX + (spot.x * 16 - spot.y * 8) * zoom, py = camY + (spot.y * 9 - el * 2) * zoom
    const dIdx = spot.dist > 7 ? 7 : spot.dist
    if (dIdx !== lastDist) {
      ctx.fillStyle = PLACE_FILLS[dIdx]!
      ctx.strokeStyle = PLACE_STROKES[dIdx]!
      lastDist = dIdx
    }
    ctx.beginPath()
    ctx.moveTo(px, py - r); ctx.lineTo(px + r * 1.35, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r * 1.35, py); ctx.closePath()
    ctx.fill(); ctx.stroke()
  }
  ctx.restore()
}

/** Draws an animated dashed golden snap tether from an invalid hovered site to the nearest legal spot. */
export function drawPlacementSnapTether(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  cursor: Point,
  spots: readonly PlacementSpot[],
  camX: number,
  camY: number,
  zoom: number,
  frameTime: number,
  reduceMotion: boolean,
): PlacementSpot | null {
  const snap = nearestPlacementSnapSpot(spots, cursor, 3)
  if (!snap) return null
  const viewer = session.state.players[player - 1]!
  const map = session.state.map
  const cEl = perceivedHeight(map, viewer, cursor.y * map.width + cursor.x)
  const sEl = perceivedHeight(map, viewer, snap.tile)
  const fromX = camX + (cursor.x * 16 - cursor.y * 8) * zoom, fromY = camY + (cursor.y * 9 - cEl * 2) * zoom
  const toX = camX + (snap.x * 16 - snap.y * 8) * zoom, toY = camY + (snap.y * 9 - sEl * 2) * zoom
  ctx.save()
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.86)'
  ctx.lineWidth = Math.max(1.25, 1.6 * zoom)
  ctx.setLineDash([4.5 * zoom, 3.5 * zoom])
  ctx.lineDashOffset = reduceMotion ? 0 : -(frameTime * 0.028)
  ctx.beginPath(); ctx.moveTo(fromX, fromY); ctx.lineTo(toX, toY); ctx.stroke()
  ctx.setLineDash([])
  const sr = Math.max(5.5, 5.2 * zoom)
  ctx.fillStyle = 'rgba(251, 191, 36, 0.24)'
  ctx.beginPath()
  ctx.moveTo(toX, toY - sr); ctx.lineTo(toX + sr * 1.4, toY); ctx.lineTo(toX, toY + sr); ctx.lineTo(toX - sr * 1.4, toY); ctx.closePath()
  ctx.fill(); ctx.stroke()
  ctx.restore()
  return snap
}

/** Draws the live placement yield badge next to the cursor when placing resource-gathering buildings. */
export function drawPlacementYieldBadge(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  cursor: Point,
  yieldInfo: PlacementYieldInfo | null,
  toScreen: (view: Point) => Point,
): void {
  if (!yieldInfo) return
  const viewer = session.state.players[player - 1]!
  const map = session.state.map
  const pv = toScreen(toView(cursor.x, cursor.y, perceivedHeight(map, viewer, cursor.y * map.width + cursor.x)))
  ctx.save()
  ctx.font = '700 11px system-ui, sans-serif'
  const tw = ctx.measureText(yieldInfo.label).width
  const bx = pv.x + 16, by = pv.y - 26, bw = tw + 14, bh = 20
  ctx.fillStyle = 'rgba(18, 12, 8, 0.9)'
  ctx.strokeStyle = yieldInfo.rating === 'rich' ? '#4ade80' : yieldInfo.rating === 'fair' ? '#f5c542' : '#f87171'
  ctx.lineWidth = 1.25
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 6); ctx.fill(); ctx.stroke()
  ctx.fillStyle = yieldInfo.rating === 'rich' ? '#bbf7d0' : yieldInfo.rating === 'fair' ? '#fef08a' : '#fecaca'
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
  ctx.fillText(yieldInfo.label, bx + 7, by + bh / 2)
  ctx.restore()
}
