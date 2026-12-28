import type { Point, Session } from './engine'
import { toView } from './engine'
import { perceivedHeight } from './engine/perception'
import { toMinimap } from './minimap'
import { supplyChainLinks } from './vfx'

export interface ScreenProjector {
  toScreen: (viewPoint: { x: number, y: number }) => { x: number, y: number }
  zoom: number
  frameTime: number
  reduceMotion: boolean
}

/**
 * Draws curved directional supply-chain flow arcs with arrowheads and good-name badges
 * between the inspected building and its upstream suppliers / downstream consumers.
 */
export function drawSupplyChainOverlay(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  selectedId: number | null,
  proj: ScreenProjector,
): number {
  if (!selectedId) return 0
  const links = supplyChainLinks(session, player, selectedId)
  if (!links.length) return 0
  const { map } = session.state
  const viewer = session.state.players[player - 1]
  if (!viewer) return 0
  const z = proj.zoom
  const dashOffset = proj.reduceMotion ? 0 : -(proj.frameTime * 0.025)

  ctx.save()
  ctx.lineWidth = Math.max(1.4, 2 * z)
  ctx.setLineDash([6 * z, 5 * z])
  ctx.lineDashOffset = dashOffset

  for (const link of links) {
    const ft = link.from.y * map.width + link.from.x
    const tt = link.to.y * map.width + link.to.x
    const p1 = proj.toScreen(toView(link.from.x, link.from.y, perceivedHeight(map, viewer, ft)))
    const p2 = proj.toScreen(toView(link.to.x, link.to.y, perceivedHeight(map, viewer, tt)))
    const mx = (p1.x + p2.x) * 0.5
    const my = (p1.y + p2.y) * 0.5 - 24 * z
    const color = link.direction === 'upstream' ? '#74e8a2' : '#80ceff'
    const strokeColor = link.direction === 'upstream' ? 'rgba(116, 232, 162, 0.82)' : 'rgba(128, 206, 255, 0.82)'

    ctx.strokeStyle = strokeColor
    ctx.beginPath()
    ctx.moveTo(p1.x, p1.y)
    ctx.quadraticCurveTo(mx, my, p2.x, p2.y)
    ctx.stroke()

    // Directional arrowhead along the quadratic curve's terminal tangent (mx,my -> p2).
    const angle = Math.atan2(p2.y - my, p2.x - mx)
    const headLen = Math.max(5.5, 7 * z)
    ctx.setLineDash([])
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(p2.x, p2.y)
    ctx.lineTo(p2.x - headLen * Math.cos(angle - 0.45), p2.y - headLen * Math.sin(angle - 0.45))
    ctx.lineTo(p2.x - headLen * Math.cos(angle + 0.45), p2.y - headLen * Math.sin(angle + 0.45))
    ctx.closePath()
    ctx.fill()

    // Subtle midpoint good pill when zoomed in enough to read cleanly.
    if (z >= 0.72 && link.label) {
      const lx = 0.25 * p1.x + 0.5 * mx + 0.25 * p2.x
      const ly = 0.25 * p1.y + 0.5 * my + 0.25 * p2.y
      const text = link.label
      ctx.font = `700 ${Math.max(9, Math.round(9.5 * z))}px ui-sans-serif, system-ui`
      const tw = ctx.measureText(text).width
      const pw = tw + 8
      const ph = Math.max(13, 13 * z)
      ctx.fillStyle = 'rgba(18, 13, 9, 0.88)'
      ctx.fillRect(lx - pw / 2, ly - ph / 2, pw, ph)
      ctx.strokeStyle = strokeColor
      ctx.lineWidth = 1
      ctx.strokeRect(lx - pw / 2, ly - ph / 2, pw, ph)
      ctx.fillStyle = color
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(text, lx, ly)
      ctx.lineWidth = Math.max(1.4, 2 * z)
    }
    ctx.setLineDash([6 * z, 5 * z])
  }

  ctx.setLineDash([])
  ctx.restore()
  return links.length
}

/**
 * Draws active patrol A↔B anchor flags for marked soldiers with patrol loops.
 */
export function drawPatrolWaypointOverlay(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  marked: ReadonlySet<number> | undefined,
  proj: ScreenProjector,
): number {
  if (!marked || marked.size === 0) return 0
  const { map, settlers } = session.state
  const viewer = session.state.players[player - 1]
  if (!viewer) return 0
  const z = proj.zoom
  const drawnPairs = new Set<string>()
  let count = 0

  ctx.save()
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)'
  ctx.lineWidth = Math.max(1.2, 1.6 * z)
  ctx.setLineDash([4 * z, 4 * z])

  for (const id of marked) {
    const s = settlers.get(id)
    const patrol = s?.soldier?.patrol
    if (!s || s.owner !== player || !patrol || s.inside || s.aboard !== undefined) continue
    const [tileA, tileB] = patrol
    const key = `${tileA}-${tileB}`
    if (drawnPairs.has(key)) continue
    drawnPairs.add(key)

    const ax = tileA % map.width
    const ay = Math.floor(tileA / map.width)
    const bx = tileB % map.width
    const by = Math.floor(tileB / map.width)
    const pa = proj.toScreen(toView(ax, ay, perceivedHeight(map, viewer, tileA)))
    const pb = proj.toScreen(toView(bx, by, perceivedHeight(map, viewer, tileB)))

    ctx.beginPath()
    ctx.moveTo(pa.x, pa.y)
    ctx.lineTo(pb.x, pb.y)
    ctx.stroke()

    ctx.setLineDash([])
    for (const pt of [pa, pb]) {
      ctx.fillStyle = '#38bdf8'
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, Math.max(3, 3.5 * z), 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#0c1924'
      ctx.lineWidth = 1.2
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)'
    ctx.lineWidth = Math.max(1.2, 1.6 * z)
    ctx.setLineDash([4 * z, 4 * z])
    count++
  }

  ctx.setLineDash([])
  ctx.restore()
  return count
}

/**
 * Draws the Barracks Rally Flag and dual-ring crimson intruder alert beacons on the overview minimap.
 */
export function drawMinimapTacticalBeacons(
  ctx: CanvasRenderingContext2D,
  mapHeight: number,
  sx: number,
  sy: number,
  invaders: readonly Point[],
  rallyPoint: Point | null,
): void {
  if (invaders.length) {
    ctx.save()
    for (let i = 0; i < Math.min(8, invaders.length); i++) {
      const p = toMinimap(invaders[i]!, mapHeight)
      const cx = p.x * sx
      const cy = p.y * sy
      ctx.strokeStyle = '#ff6b52'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.arc(cx, cy, 8, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255, 107, 82, 0.42)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(cx, cy, 13, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }
  if (rallyPoint) {
    const p = toMinimap(rallyPoint, mapHeight)
    const cx = p.x * sx
    const cy = p.y * sy
    ctx.save()
    ctx.fillStyle = '#38bdf8'
    ctx.strokeStyle = '#140e09'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(cx, cy - 7)
    ctx.lineTo(cx + 6, cy)
    ctx.lineTo(cx, cy + 7)
    ctx.lineTo(cx - 6, cy)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }
}
