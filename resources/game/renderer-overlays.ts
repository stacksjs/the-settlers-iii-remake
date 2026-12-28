import type { Point, Session } from './engine'
import { toView } from './engine'
import { perceivedHeight } from './engine/perception'
import { toMinimap } from './minimap'
import { evaluatePlacementYield } from './placement-yield'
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

/**
 * Draws a subtle dashed isometric working-area ellipse + S/A/B/C site grade badge
 * when placing a gatherer, cultivator, or mine so players can read exact reach.
 */
export function drawPlacementWorkingAreaRing(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  tool: string | null,
  cursor: Point | null,
  proj: ScreenProjector,
): boolean {
  if (!tool || !cursor) return false
  const yieldInfo = evaluatePlacementYield(session, player, tool, cursor)
  if (!yieldInfo || yieldInfo.radius <= 0) return false
  const { map } = session.state
  const viewer = session.state.players[player - 1]
  if (!viewer) return false
  const tile = cursor.y * map.width + cursor.x
  if (tile < 0 || tile >= map.width * map.height) return false

  const center = proj.toScreen(toView(cursor.x, cursor.y, perceivedHeight(map, viewer, tile)))
  const z = proj.zoom
  const rx = yieldInfo.radius * 16 * z
  const ry = yieldInfo.radius * 9 * z
  const color = yieldInfo.grade === 'S'
    ? 'rgba(74, 222, 128, 0.85)'
    : yieldInfo.grade === 'A'
      ? 'rgba(250, 204, 21, 0.82)'
      : yieldInfo.grade === 'B'
        ? 'rgba(251, 146, 60, 0.75)'
        : 'rgba(248, 113, 113, 0.72)'

  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1.2, 1.8 * z)
  ctx.setLineDash([6 * z, 5 * z])
  ctx.lineDashOffset = proj.reduceMotion ? 0 : -(proj.frameTime * 0.015)
  ctx.beginPath()
  if (typeof ctx.ellipse === 'function') {
    ctx.ellipse(center.x, center.y, rx, ry, 0, 0, Math.PI * 2)
  }
  else {
    ctx.arc(center.x, center.y, (rx + ry) * 0.5, 0, Math.PI * 2)
  }
  ctx.stroke()
  ctx.setLineDash([])

  // Crisp grade badge right above the cursor tile
  const badge = `${yieldInfo.grade} · ${yieldInfo.label}`
  ctx.font = `700 ${Math.max(10, Math.round(10.5 * z))}px ui-sans-serif, system-ui`
  const tw = ctx.measureText(badge).width
  const pw = tw + 12
  const ph = Math.max(16, 17 * z)
  const bx = center.x
  const by = center.y - 26 * z
  ctx.fillStyle = 'rgba(16, 11, 8, 0.9)'
  ctx.fillRect(bx - pw / 2, by - ph / 2, pw, ph)
  ctx.strokeStyle = color
  ctx.lineWidth = 1.2
  ctx.strokeRect(bx - pw / 2, by - ph / 2, pw, ph)
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(badge, bx, by)
  ctx.restore()
  return true
}

/**
 * Draws living-world polish indicators:
 * - Brass `1`-`9` control-group corner badges on grouped field soldiers
 * - Golden Champion aura pulse beneath Rank 3 veteran soldiers
 * - Emerald `+HP` healing pulses rising above active Healer's Huts treating a patient
 * - Subtle white wake chevrons behind sailing ships
 */
export function drawLivingWorldEffects(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  proj: ScreenProjector,
  soldierGroups?: ReadonlyMap<number, number>,
): { championAuras: number, groupBadges: number, healerPulses: number, shipWakes: number } {
  const { map, settlers, buildings, ships } = session.state
  const viewer = session.state.players[player - 1]
  if (!viewer) return { championAuras: 0, groupBadges: 0, healerPulses: 0, shipWakes: 0 }
  const z = proj.zoom
  const phase = proj.reduceMotion ? 0 : (proj.frameTime * 0.004)
  let championAuras = 0
  let groupBadges = 0
  let healerPulses = 0
  let shipWakes = 0

  ctx.save()

  // 1. Rank-3 Champion golden aura + Control-Group brass badges on own field soldiers
  for (const s of settlers.values()) {
    if (s.owner !== player || !s.soldier || s.inside || s.aboard !== undefined) continue
    const tile = s.y * map.width + s.x
    if (tile < 0 || tile >= map.width * map.height) continue
    const pt = proj.toScreen(toView(s.x, s.y, perceivedHeight(map, viewer, tile)))

    if (s.soldier.rank >= 3) {
      const pulseR = (8.5 + (proj.reduceMotion ? 0 : Math.sin(phase + s.id) * 1.4)) * z
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)'
      ctx.lineWidth = Math.max(1.2, 1.6 * z)
      ctx.beginPath()
      ctx.arc(pt.x, pt.y + 1 * z, pulseR, 0, Math.PI * 2)
      ctx.stroke()
      championAuras++
    }

    const groupNum = soldierGroups?.get(s.id)
    if (groupNum !== undefined && z >= 0.65) {
      const gx = pt.x + 8 * z
      const gy = pt.y - 16 * z
      const r = Math.max(5.5, 6 * z)
      ctx.fillStyle = '#1c1208'
      ctx.strokeStyle = '#f5c542'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.arc(gx, gy, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fef08a'
      ctx.font = `800 ${Math.max(8, Math.round(8.5 * z))}px ui-sans-serif, system-ui`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(groupNum), gx, gy + 0.5)
      groupBadges++
    }
  }

  // 2. Active Healer's Hut emerald +HP rising pulse while treating a patient
  for (const b of buildings.values()) {
    if (b.owner !== player || b.phase !== 'active' || b.suspended || b.type !== 'healer') continue
    if (!b.cycle || b.cycle <= 0) continue
    const tile = b.y * map.width + b.x
    if (tile < 0 || tile >= map.width * map.height) continue
    const pt = proj.toScreen(toView(b.x, b.y, perceivedHeight(map, viewer, tile)))
    const lift = proj.reduceMotion ? 16 * z : (12 + ((proj.frameTime * 0.02 + b.id * 7) % 14)) * z
    ctx.fillStyle = '#4ade80'
    ctx.font = `800 ${Math.max(10, Math.round(11 * z))}px ui-sans-serif, system-ui`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('+HP', pt.x, pt.y - lift)
    healerPulses++
  }

  // 3. Subtle white wake foam chevrons behind sailing ships
  for (const sh of ships ?? []) {
    if (!sh.path?.length) continue
    const tile = sh.y * map.width + sh.x
    if (tile < 0 || tile >= map.width * map.height || !viewer.visible[tile]) continue
    const pt = proj.toScreen(toView(sh.x, sh.y, perceivedHeight(map, viewer, tile)))
    const ripple = proj.reduceMotion ? 1 : (0.75 + 0.25 * Math.sin(phase * 1.6 + sh.id))
    ctx.strokeStyle = `rgba(224, 242, 254, ${(0.55 * ripple).toFixed(2)})`
    ctx.lineWidth = Math.max(1, 1.4 * z)
    ctx.beginPath()
    ctx.arc(pt.x, pt.y + 4 * z, 9 * z, Math.PI * 0.15, Math.PI * 0.85)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(pt.x, pt.y + 7 * z, 13 * z, Math.PI * 0.2, Math.PI * 0.8)
    ctx.stroke()
    shipWakes++
  }

  ctx.restore()
  return { championAuras, groupBadges, healerPulses, shipWakes }
}
