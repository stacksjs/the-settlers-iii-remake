import type { Point, Session } from './engine'
import { traceBuildingBottleneck } from './bottleneck-tracer'
import { toView } from './engine/runtime'
import { perceivedHeight } from './engine/perception'
import { placementError } from './engine/session'
import { structuralHealth } from './engine/siege'
import { toMinimap } from './minimap'
import { evaluatePlacementYield } from './placement-yield'
import { supplyChainLinks } from './vfx'

/** Builds a precomputed alpha-quantized `rgba()` lookup table to avoid per-frame template allocations. */
export function alphaLut(rgb: string, steps = 32): readonly string[] {
  return Array.from({ length: steps }, (_, i) => `rgba(${rgb}, ${(i / (steps - 1)).toFixed(3)})`)
}

/** Resolves an alpha in `[0, 1]` to a precomputed `rgba()` string with zero allocations. */
export function rgbaAt(lut: readonly string[], alpha: number): string {
  const last = lut.length - 1
  const idx = alpha <= 0 ? 0 : alpha >= 1 ? last : Math.round(alpha * last)
  return lut[idx]!
}

const SWAMP_STROKES = Array.from({ length: 16 }, (_, i) => `rgba(190, 242, 100, ${((i + 1) / 16 * 0.58).toFixed(2)})`)
const GLINT_STROKES = Array.from({ length: 16 }, (_, i) => `rgba(224, 247, 255, ${((i + 1) / 16 * 0.52).toFixed(2)})`)
const WAKE_STROKES = Array.from({ length: 8 }, (_, i) => `rgba(224, 242, 254, ${(0.41 + (i / 7) * 0.14).toFixed(2)})`)
const FISH_RIPPLE_STROKES = Array.from({ length: 16 }, (_, i) => `rgba(215, 244, 255, ${((i + 1) / 16 * 0.55).toFixed(3)})`)
const HEAT_WARM_FILLS = Array.from({ length: 8 }, (_, i) => `rgba(250, 204, 21, ${(0.16 + (i / 7) * 0.28).toFixed(3)})`)
const HEAT_HOT_FILLS = Array.from({ length: 8 }, (_, i) => `rgba(249, 115, 22, ${(0.22 + (i / 7) * 0.34).toFixed(3)})`)
const FORT_DAMAGE_HALO_LUT = alphaLut('239, 68, 68')
const BOTTLENECK_PULSE_LUT = alphaLut('245, 158, 11')
const MAGIC_EYE_RING_LUT = alphaLut('125, 211, 252')
const MAGIC_EYE_GOLD_LUT = alphaLut('253, 224, 71')
const MINE_VEIN_LUTS: Record<string, readonly string[]> = {
  gold: alphaLut('250, 204, 21'),
  iron: alphaLut('147, 197, 253'),
  coal: alphaLut('203, 213, 225'),
  gems: alphaLut('232, 121, 249'),
  sulfur: alphaLut('253, 224, 71'),
}
const fontStringCache = new Map<number, string>()
function cachedFont(weight: 700 | 800, px: number): string {
  const key = (weight << 8) | px
  let f = fontStringCache.get(key)
  if (!f) {
    f = `${weight} ${px}px ui-sans-serif, system-ui`
    fontStringCache.set(key, f)
  }
  return f
}
const garrisonCountScratch = new Map<number, number>()
let garrisonCountSession: Session | null = null
let garrisonCountKey = ''
const heatWarmBuckets: number[][] = Array.from({ length: 8 }, () => [])
const heatHotBuckets: number[][] = Array.from({ length: 8 }, () => [])
const scratchViewPt = { x: 0, y: 0 }
const drawnPatrolPairsScratch = new Set<string>()
const wildlifeGullCoords: number[] = []
const wildlifeFishDots: number[] = []
const wildlifeDeerCoords: number[] = []
const wildlifeRippleBuckets: number[][] = Array.from({ length: 16 }, () => [])
const oceanGlintBuckets: number[][] = Array.from({ length: 16 }, () => [])
const swampBubbleBuckets: number[][] = Array.from({ length: 16 }, () => [])
const mapLiquidsCache = new WeakMap<object, { hasSwamp: boolean, hasWater: boolean }>()

function mapLiquidsOf(map: Session['state']['map'], liq: Liquids): { hasSwamp: boolean, hasWater: boolean } {
  let cached = mapLiquidsCache.get(map)
  if (!cached) {
    let hasSwamp = false
    let hasWater = false
    const terr = map.terrain
    const swamp = liq.swamp
    const water = liq.water
    for (let i = 0; i < terr.length; i++) {
      const k = terr[i]!
      if (!hasSwamp && swamp && swamp[k]) hasSwamp = true
      if (!hasWater && water && water[k]) hasWater = true
      if (hasSwamp && hasWater) break
    }
    cached = { hasSwamp, hasWater }
    mapLiquidsCache.set(map, cached)
  }
  return cached
}

export interface CachedPlacementSpot {
  x: number
  y: number
  tile: number
  dist: number
  effort: number
}

export interface ScreenProjector {
  toScreen: (viewPoint: { x: number, y: number }) => { x: number, y: number }
  zoom: number
  frameTime: number
  reduceMotion: boolean
  /** Canvas size in the projector's units. Markers wholly outside it are counted but not drawn. */
  width?: number
  height?: number
  /** Optional direct camera coordinates for zero-allocation screen projection. */
  camX?: number
  camY?: number
  /** Optional visible map row bounds for viewport-culled ambient overlays (omitted in unit tests that count full-map markers). */
  yMin?: number
  yMax?: number
  columns?: (y: number) => [number, number]
  /** When true, skips synthetic fallback circles/emoji badges already rendered by authentic 1998 DAT 01 sprites. */
  hasAtlasSprites?: boolean
}

/** True when a small world marker anchored here, at most 48 view units across, cannot touch the canvas. */
function offscreen(proj: ScreenProjector, pt: Point): boolean {
  if (proj.width === undefined || proj.height === undefined) return false
  const reach = 48 * Math.max(1, proj.zoom)
  return pt.x < -reach || pt.y < -reach || pt.x > proj.width + reach || pt.y > proj.height + reach
}
function offscreenXY(proj: ScreenProjector, x: number, y: number): boolean {
  if (proj.width === undefined || proj.height === undefined) return false
  const reach = 48 * Math.max(1, proj.zoom)
  return x < -reach || y < -reach || x > proj.width + reach || y > proj.height + reach
}

/** Terrain ids that bubble or glitter, indexed by the map's terrain number. Null when a profile has none. */
interface Liquids { swamp: Uint8Array | null, water: Uint8Array | null }
const liquids = new WeakMap<object, Liquids>()
function liquidsOf(rules: Session['rules']): Liquids {
  let known = liquids.get(rules)
  if (!known) {
    const swamp = Uint8Array.from(rules.terrain, t => t.id === 'swamp' || t.id === 'moor' ? 1 : 0)
    const water = Uint8Array.from(rules.terrain, t => t.water ? 1 : 0)
    known = { swamp: swamp.includes(1) ? swamp : null, water: water.includes(1) ? water : null }
    liquids.set(rules, known)
  }
  return known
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
  const hasDirectCam = proj.camX !== undefined && proj.camY !== undefined
  const camX = proj.camX ?? 0, camY = proj.camY ?? 0

  ctx.save()
  let lastFont = ''
  ctx.lineWidth = Math.max(1.4, 2 * z)
  ctx.setLineDash([6 * z, 5 * z])
  ctx.lineDashOffset = dashOffset

  for (let i = 0; i < links.length; i++) {
    const link = links[i]!
    const ft = link.from.y * map.width + link.from.x
    const tt = link.to.y * map.width + link.to.x
    let p1x: number, p1y: number, p2x: number, p2y: number
    const v1x = link.from.x * 16 - link.from.y * 8, v1y = link.from.y * 9 - perceivedHeight(map, viewer, ft) * 2
    const v2x = link.to.x * 16 - link.to.y * 8, v2y = link.to.y * 9 - perceivedHeight(map, viewer, tt) * 2
    if (hasDirectCam) {
      p1x = camX + v1x * z; p1y = camY + v1y * z
      p2x = camX + v2x * z; p2y = camY + v2y * z
    }
    else {
      scratchViewPt.x = v1x; scratchViewPt.y = v1y; const p1 = proj.toScreen(scratchViewPt); p1x = p1.x; p1y = p1.y
      scratchViewPt.x = v2x; scratchViewPt.y = v2y; const p2 = proj.toScreen(scratchViewPt); p2x = p2.x; p2y = p2.y
    }
    const mx = (p1x + p2x) * 0.5
    const my = (p1y + p2y) * 0.5 - 24 * z
    const color = link.direction === 'upstream' ? '#74e8a2' : '#80ceff'
    const strokeColor = link.direction === 'upstream' ? 'rgba(116, 232, 162, 0.82)' : 'rgba(128, 206, 255, 0.82)'

    ctx.strokeStyle = strokeColor
    ctx.beginPath()
    ctx.moveTo(p1x, p1y)
    ctx.quadraticCurveTo(mx, my, p2x, p2y)
    ctx.stroke()

    // Directional arrowhead along the quadratic curve's terminal tangent (mx,my -> p2).
    const angle = Math.atan2(p2y - my, p2x - mx)
    const headLen = Math.max(5.5, 7 * z)
    ctx.setLineDash([])
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(p2x, p2y)
    ctx.lineTo(p2x - headLen * Math.cos(angle - 0.45), p2y - headLen * Math.sin(angle - 0.45))
    ctx.lineTo(p2x - headLen * Math.cos(angle + 0.45), p2y - headLen * Math.sin(angle + 0.45))
    ctx.closePath()
    ctx.fill()

    // Subtle midpoint good pill when zoomed in enough to read cleanly.
    if (z >= 0.72 && link.label) {
      const lx = 0.25 * p1x + 0.5 * mx + 0.25 * p2x
      const ly = 0.25 * p1y + 0.5 * my + 0.25 * p2y
      const text = link.label
      const pillFont = cachedFont(700, Math.max(9, Math.round(9.5 * z)))
      if (lastFont !== pillFont) { ctx.font = pillFont; lastFont = pillFont }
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
  const hasDirectCam = proj.camX !== undefined && proj.camY !== undefined
  const camX = proj.camX ?? 0, camY = proj.camY ?? 0
  drawnPatrolPairsScratch.clear()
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
    if (drawnPatrolPairsScratch.has(key)) continue
    drawnPatrolPairsScratch.add(key)

    const ax = tileA % map.width
    const ay = (tileA - ax) / map.width
    const bx = tileB % map.width
    const by = (tileB - bx) / map.width
    let pax: number, pay: number, pbx: number, pby: number
    const vax = ax * 16 - ay * 8, vay = ay * 9 - perceivedHeight(map, viewer, tileA) * 2
    const vbx = bx * 16 - by * 8, vby = by * 9 - perceivedHeight(map, viewer, tileB) * 2
    if (hasDirectCam) {
      pax = camX + vax * z; pay = camY + vay * z
      pbx = camX + vbx * z; pby = camY + vby * z
    }
    else {
      scratchViewPt.x = vax; scratchViewPt.y = vay; const pa = proj.toScreen(scratchViewPt); pax = pa.x; pay = pa.y
      scratchViewPt.x = vbx; scratchViewPt.y = vby; const pb = proj.toScreen(scratchViewPt); pbx = pb.x; pby = pb.y
    }

    ctx.beginPath()
    ctx.moveTo(pax, pay)
    ctx.lineTo(pbx, pby)
    ctx.stroke()

    ctx.setLineDash([])
    const r = Math.max(3, 3.5 * z)
    ctx.fillStyle = '#38bdf8'
    ctx.strokeStyle = '#0c1924'
    ctx.lineWidth = 1.2
    ctx.beginPath(); ctx.arc(pax, pay, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.arc(pbx, pby, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)'
    ctx.lineWidth = Math.max(1.2, 1.6 * z)
    ctx.setLineDash([4 * z, 4 * z])
    count++
  }

  // Draw active march waypoint chains & attack target vectors for marked field soldiers (deduplicated per squad destination).
  const drawnOrders = drawnPatrolPairsScratch
  drawnOrders.clear()
  const tileToScreen = (tile: number): [number, number] => {
    const tx = tile % map.width
    const ty = (tile - tx) / map.width
    const vx = tx * 16 - ty * 8, vy = ty * 9 - perceivedHeight(map, viewer, tile) * 2
    if (hasDirectCam) return [camX + vx * z, camY + vy * z]
    scratchViewPt.x = vx; scratchViewPt.y = vy
    const pt = proj.toScreen(scratchViewPt)
    return [pt.x, pt.y]
  }
  const mapMax = map.width * map.height
  for (const id of marked) {
    const s = settlers.get(id)
    const sol = s?.soldier
    if (!s || !sol || s.owner !== player || sol.patrol || s.inside || s.aboard !== undefined) continue
    if (sol.attack > 0) {
      const fort = session.state.buildings.get(sol.attack)
      if (!fort) continue
      const key = `atk:${fort.id}`
      if (drawnOrders.has(key)) continue
      drawnOrders.add(key)
      const [sx, sy] = tileToScreen(s.y * map.width + s.x)
      const [tx, ty] = tileToScreen(fort.y * map.width + fort.x)
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.8)'
      ctx.lineWidth = Math.max(1.2, 1.6 * z)
      ctx.setLineDash([4 * z, 3 * z])
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tx, ty); ctx.stroke()
      ctx.setLineDash([])
      const r = Math.max(3, 4 * z)
      ctx.strokeStyle = '#fca5a5'
      ctx.beginPath()
      ctx.moveTo(tx - r, ty - r); ctx.lineTo(tx + r, ty + r)
      ctx.moveTo(tx + r, ty - r); ctx.lineTo(tx - r, ty + r)
      ctx.stroke()
      count++
      continue
    }
    if (sol.order < 0 || sol.order >= mapMax) continue
    const route = sol.route
    const key = route?.length ? `go:${sol.order}:${route.join(',')}` : `go:${sol.order}`
    if (drawnOrders.has(key)) continue
    drawnOrders.add(key)
    const [sx, sy] = tileToScreen(s.y * map.width + s.x)
    const [ox, oy] = tileToScreen(sol.order)
    ctx.strokeStyle = sol.forced ? 'rgba(251, 146, 60, 0.82)' : 'rgba(250, 204, 21, 0.78)'
    ctx.lineWidth = Math.max(1.2, 1.5 * z)
    ctx.setLineDash([3.5 * z, 3.5 * z])
    ctx.beginPath()
    ctx.moveTo(sx, sy)
    ctx.lineTo(ox, oy)
    if (route?.length) {
      for (let ri = 0; ri < route.length; ri++) {
        const wt = route[ri]!
        if (wt < 0 || wt >= mapMax) continue
        const [wx, wy] = tileToScreen(wt)
        ctx.lineTo(wx, wy)
      }
    }
    ctx.stroke()
    ctx.setLineDash([])
    const r = Math.max(2.6, 3.1 * z)
    ctx.fillStyle = sol.forced ? '#fb923c' : '#fde047'
    ctx.strokeStyle = '#181108'
    ctx.lineWidth = 1.1
    ctx.beginPath(); ctx.arc(ox, oy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    if (route?.length) {
      for (let ri = 0; ri < route.length; ri++) {
        const wt = route[ri]!
        if (wt < 0 || wt >= mapMax) continue
        const [wx, wy] = tileToScreen(wt)
        ctx.beginPath(); ctx.arc(wx, wy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      }
    }
    count++
  }

  ctx.setLineDash([])
  ctx.restore()
  return count
}

/**
 * Draws the Barracks Rally Flag, dual-ring crimson intruder alert beacons,
 * and pulsing 1998 crossed-swords battleflash markers on the overview minimap.
 */
export function drawMinimapTacticalBeacons(
  ctx: CanvasRenderingContext2D,
  mapHeight: number,
  sx: number,
  sy: number,
  invaders: readonly Point[],
  rallyPoint: Point | null,
  battleSpots: readonly Point[] = [],
  nowMs = 0,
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
  if (battleSpots.length) {
    const pulse = 0.65 + 0.35 * Math.sin(nowMs * 0.012)
    ctx.save()
    for (let i = 0; i < Math.min(6, battleSpots.length); i++) {
      const p = toMinimap(battleSpots[i]!, mapHeight)
      const cx = p.x * sx
      const cy = p.y * sy
      ctx.globalAlpha = pulse
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.9)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(cx, cy, 9 + pulse * 3, 0, Math.PI * 2)
      ctx.stroke()
      // Iconic crossed-swords flash (two intersecting steel blades + golden crossguards)
      ctx.strokeStyle = '#18100a'
      ctx.lineWidth = 3.8
      ctx.beginPath()
      ctx.moveTo(cx - 5.5, cy - 5.5); ctx.lineTo(cx + 5.5, cy + 5.5)
      ctx.moveTo(cx + 5.5, cy - 5.5); ctx.lineTo(cx - 5.5, cy + 5.5)
      ctx.stroke()
      ctx.strokeStyle = '#fef08a'
      ctx.lineWidth = 1.9
      ctx.beginPath()
      ctx.moveTo(cx - 5, cy - 5); ctx.lineTo(cx + 5, cy + 5)
      ctx.moveTo(cx + 5, cy - 5); ctx.lineTo(cx - 5, cy + 5)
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
  precomputedYield?: ReturnType<typeof evaluatePlacementYield>,
): boolean {
  if (!tool || !cursor) return false
  const yieldInfo = precomputedYield !== undefined ? precomputedYield : evaluatePlacementYield(session, player, tool, cursor)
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
  ctx.font = cachedFont(700, Math.max(10, Math.round(10.5 * z)))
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

const SPELL_BADGE_META: Record<string, { glyph: string, bg: string, stroke: string, color: string }> = {
  motivate: { glyph: '⚡', bg: 'rgba(113, 63, 18, 0.92)', stroke: '#facc15', color: '#fef08a' },
  morale: { glyph: '⚔', bg: 'rgba(124, 45, 18, 0.92)', stroke: '#fb923c', color: '#ffedd5' },
  fear: { glyph: '☠', bg: 'rgba(88, 28, 135, 0.92)', stroke: '#c084fc', color: '#f3e8ff' },
  shield: { glyph: '🛡', bg: 'rgba(12, 74, 110, 0.92)', stroke: '#38bdf8', color: '#e0f2fe' },
  frozen: { glyph: '❄', bg: 'rgba(22, 78, 99, 0.94)', stroke: '#67e8f9', color: '#cffafe' },
  'no-arrows': { glyph: '🏹', bg: 'rgba(127, 29, 29, 0.92)', stroke: '#f87171', color: '#fee2e2' },
  growth: { glyph: '✦', bg: 'rgba(20, 83, 45, 0.92)', stroke: '#4ade80', color: '#dcfce7' },
}

export interface LivingWorldCounts {
  championAuras: number
  groupBadges: number
  healerPulses: number
  shipWakes: number
  spellBadges: number
  buildingFires: number
  swampBubbles: number
  oceanGlints: number
}

/**
 * Draws living-world polish indicators:
 * - Brass `1`-`9` control-group corner badges on grouped field soldiers
 * - Golden Champion aura pulse beneath Rank 3 veteran soldiers
 * - Overhead divine spell status badges above affected settlers
 * - Damaged military building smoke wisps and flickering fire flames
 * - Animated bog bubbles on visible swamp/moor tiles
 * - Emerald `+HP` healing pulses rising above active Healer's Huts treating a patient
 * - Subtle white wake chevrons behind sailing ships
 */
export function drawLivingWorldEffects(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  proj: ScreenProjector,
  soldierGroups?: ReadonlyMap<number, number>,
): LivingWorldCounts {
  const { map, settlers, buildings, ships } = session.state
  const viewer = session.state.players[player - 1]
  if (!viewer) return { championAuras: 0, groupBadges: 0, healerPulses: 0, shipWakes: 0, spellBadges: 0, buildingFires: 0, swampBubbles: 0, oceanGlints: 0 }
  const z = proj.zoom
  const phase = proj.reduceMotion ? 0 : (proj.frameTime * 0.004)
  const tick = session.state.tick
  const hasDirectCam = proj.camX !== undefined && proj.camY !== undefined
  const camX = proj.camX ?? 0, camY = proj.camY ?? 0
  let championAuras = 0
  let groupBadges = 0
  let healerPulses = 0
  let shipWakes = 0
  let spellBadges = 0
  let buildingFires = 0
  let swampBubbles = 0
  let oceanGlints = 0

  ctx.save()
  let lastFont = ''
  const setFont = (font: string): void => {
    if (lastFont !== font) { ctx.font = font; lastFont = font }
  }
  const geoFont = cachedFont(800, Math.max(7, Math.round(8 * z)))
  const groupFont = cachedFont(800, Math.max(8, Math.round(8.5 * z)))
  const spellFont = cachedFont(700, Math.max(8, Math.round(8.5 * z)))
  const healerFont = cachedFont(800, Math.max(10, Math.round(11 * z)))
  const hasRowBounds = proj.yMin !== undefined && proj.yMax !== undefined
  const yLo = hasRowBounds ? proj.yMin! - 4 : 0
  const yHi = hasRowBounds ? proj.yMax! + 4 : map.height - 1

  // 1. Rank-3 Champion golden aura, Control-Group brass badges, Home-Turf Kampfkraft shield,
  //    Idle-Specialist status pips, and Overhead Spell Status Badges
  for (const s of settlers.values()) {
    if (s.inside || s.aboard !== undefined) continue
    if (hasRowBounds && (s.y < yLo || s.y > yHi)) continue
    const isFightingHome = !!(!proj.reduceMotion && s.owner === player && s.soldier && s.soldier.cooldown > 0 && z >= 0.8 && map.owner[s.y * map.width + s.x] === player)
    const isDoneGeo = s.owner === player && s.profession === 'geologist' && s.diagnostic === 'duty complete' && z >= 0.72
    const hasSoldierOverlay = s.owner === player && s.soldier && (s.soldier.rank >= 3 || (z >= 0.65 && soldierGroups?.has(s.id)) || isFightingHome)
    const hasEffects = !!(s.effects && s.effects.length > 0)
    if (!hasSoldierOverlay && !hasEffects && !isDoneGeo) continue
    const tile = s.y * map.width + s.x
    if (tile < 0 || tile >= map.width * map.height) continue
    if (s.owner !== player && !viewer.visible[tile]) continue
    const vx = s.x * 16 - s.y * 8
    const vy = s.y * 9 - perceivedHeight(map, viewer, tile) * 2
    let ptx: number, pty: number
    if (hasDirectCam) { ptx = camX + vx * z; pty = camY + vy * z }
    else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); ptx = pt.x; pty = pt.y }
    const visibleOnScreen = !offscreenXY(proj, ptx, pty)

    if (isDoneGeo && visibleOnScreen) {
      // Compact finished-survey indicator above idle geologists so players can reassign them
      const gx = ptx, gy = pty - 24 * z
      ctx.fillStyle = '#1c1208e6'
      ctx.strokeStyle = '#fbbf24'
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.arc(gx, gy, Math.max(4.5, 5.2 * z), 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fde68a'
      setFont(geoFont)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('?', gx, gy + 0.5)
    }

    if (s.owner === player && s.soldier) {
      if (isFightingHome && visibleOnScreen) {
        // Subtle golden home-territory Kampfkraft defense shield glint during active duels on own soil
        const sx = ptx - 8 * z, sy = pty - 16 * z, sr = Math.max(3.2, 3.8 * z)
        ctx.fillStyle = '#f5c542'
        ctx.strokeStyle = '#1c1208'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(sx, sy - sr)
        ctx.lineTo(sx + sr * 0.85, sy - sr * 0.45)
        ctx.lineTo(sx + sr * 0.65, sy + sr * 0.6)
        ctx.lineTo(sx, sy + sr)
        ctx.lineTo(sx - sr * 0.65, sy + sr * 0.6)
        ctx.lineTo(sx - sr * 0.85, sy - sr * 0.45)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
      }
      if (s.soldier.rank >= 3) {
        championAuras++
        if (visibleOnScreen) {
          const pulseR = (8.5 + (proj.reduceMotion ? 0 : Math.sin(phase + s.id) * 1.4)) * z
          ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)'
          ctx.lineWidth = Math.max(1.2, 1.6 * z)
          ctx.beginPath()
          ctx.arc(ptx, pty + 1 * z, pulseR, 0, Math.PI * 2)
          ctx.stroke()
        }
      }

      const groupNum = soldierGroups?.get(s.id)
      if (groupNum !== undefined && z >= 0.65) {
        groupBadges++
        if (visibleOnScreen) {
          const gx = ptx + 8 * z
          const gy = pty - 16 * z
          const r = Math.max(5.5, 6 * z)
          ctx.fillStyle = '#1c1208'
          ctx.strokeStyle = '#f5c542'
          ctx.lineWidth = 1.2
          ctx.beginPath()
          ctx.arc(gx, gy, r, 0, Math.PI * 2)
          ctx.fill()
          ctx.stroke()
          ctx.fillStyle = '#fef08a'
          setFont(groupFont)
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(String(groupNum), gx, gy + 0.5)
        }
      }
    }

    if (hasEffects) {
      const effects = s.effects!
      let liveCount = 0
      for (let ei = 0; ei < effects.length; ei++) {
        if (effects[ei]!.until > tick && SPELL_BADGE_META[effects[ei]!.kind]) liveCount++
      }
      if (liveCount > 0) {
        spellBadges += liveCount
        if (visibleOnScreen && !proj.hasAtlasSprites) {
          const r = Math.max(5.5, 6.2 * z)
          const spacing = r * 2.2
          const startX = ptx - ((liveCount - 1) * spacing) / 2
          const by = pty - 24 * z
          let drawnIdx = 0
          setFont(spellFont)
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          for (let ei = 0; ei < effects.length; ei++) {
            const ef = effects[ei]!
            if (ef.until <= tick) continue
            const meta = SPELL_BADGE_META[ef.kind]
            if (!meta) continue
            const bx = startX + drawnIdx * spacing
            drawnIdx++
            ctx.fillStyle = meta.bg
            ctx.strokeStyle = meta.stroke
            ctx.lineWidth = 1.15
            ctx.beginPath()
            ctx.arc(bx, by, r, 0, Math.PI * 2)
            ctx.fill()
            ctx.stroke()
            ctx.fillStyle = meta.color
            ctx.fillText(meta.glyph, bx, by + 0.5)
          }
        }
      }
    }
  }

  // 2. Active Healer's Hut +HP pulses AND Damaged Military Building Fire/Smoke
  for (const b of buildings.values()) {
    if (b.phase !== 'active') continue
    if (hasRowBounds && (b.y < yLo || b.y > yHi)) continue
    const isActiveHealer = b.owner === player && !b.suspended && b.type === 'healer' && b.cycle && b.cycle > 0
    const bRule = b.health !== undefined ? session.context.buildingRecord[b.type] : undefined
    const maxHp = bRule ? structuralHealth(bRule) : 0
    const isDamaged = maxHp > 0 && b.health !== undefined && b.health < maxHp && (b.health / maxHp) < 0.75
    if (!isActiveHealer && !isDamaged) continue
    const tile = b.y * map.width + b.x
    if (tile < 0 || tile >= map.width * map.height) continue
    if (b.owner !== player && !viewer.visible[tile]) continue
    const vx = b.x * 16 - b.y * 8
    const vy = b.y * 9 - perceivedHeight(map, viewer, tile) * 2
    let ptx: number, pty: number
    if (hasDirectCam) { ptx = camX + vx * z; pty = camY + vy * z }
    else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); ptx = pt.x; pty = pt.y }
    const visibleOnScreen = !offscreenXY(proj, ptx, pty)

    if (isActiveHealer) {
      healerPulses++
      if (visibleOnScreen) {
        const lift = proj.reduceMotion ? 16 * z : (12 + ((proj.frameTime * 0.02 + b.id * 7) % 14)) * z
        ctx.fillStyle = '#4ade80'
        setFont(healerFont)
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('+HP', ptx, pty - lift)
      }
    }

    if (isDamaged) {
      buildingFires++
      if (visibleOnScreen && !proj.hasAtlasSprites) {
        const ratio = b.health! / maxHp
        const smokeLift = proj.reduceMotion ? 14 * z : (10 + ((proj.frameTime * 0.018 + b.id * 11) % 18)) * z
        const smokeR = (ratio < 0.2 ? 7.4 : ratio < 0.45 ? 6.2 : 4.5) * z
        ctx.fillStyle = ratio < 0.45 ? 'rgba(40, 34, 30, 0.62)' : 'rgba(128, 120, 112, 0.44)'
        ctx.beginPath()
        ctx.arc(ptx + 4 * z, pty - smokeLift - 10 * z, smokeR, 0, Math.PI * 2)
        ctx.fill()
        if (ratio < 0.45) {
          const flicker = proj.reduceMotion ? 1 : 0.8 + 0.3 * Math.sin(phase * 3.1 + b.id * 5)
          const flameH = (ratio < 0.2 ? 12 : 7.8) * z * flicker
          ctx.fillStyle = ratio < 0.2 ? 'rgba(249, 115, 22, 0.9)' : 'rgba(251, 146, 60, 0.82)'
          ctx.beginPath()
          ctx.arc(ptx - 3 * z, pty - 10 * z, flameH * 0.55, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = 'rgba(254, 240, 138, 0.92)'
          ctx.beginPath()
          ctx.arc(ptx - 3 * z, pty - 11 * z, flameH * 0.28, 0, Math.PI * 2)
          ctx.fill()
          if (ratio < 0.2) {
            const flicker2 = proj.reduceMotion ? 1 : 0.8 + 0.3 * Math.sin(phase * 3.7 + b.id * 9 + 2)
            ctx.fillStyle = 'rgba(249, 115, 22, 0.86)'
            ctx.beginPath()
            ctx.arc(ptx + 6 * z, pty - 8 * z, 5.2 * z * flicker2, 0, Math.PI * 2)
            ctx.fill()
          }
        }
      }
    }
  }

  // 3. Animated Swamp / Moor Bog Bubbles on visible marsh tiles
  const liq = liquidsOf(session.rules)
  const { swamp, water } = liq
  const mapLiq = (swamp || water) && !proj.reduceMotion ? mapLiquidsOf(map, liq) : null
  if (swamp && mapLiq?.hasSwamp && !proj.reduceMotion && z >= 0.65) {
    const stride = 2
    for (let b = 0; b < 16; b++) swampBubbleBuckets[b]!.length = 0
    let anySwamp = false
    const vis = viewer.visible, terr = map.terrain, elev = map.elevation, mw = map.width, mh = map.height
    const yStart = proj.yMin !== undefined ? Math.max(0, (proj.yMin - 2) & ~1) : 0
    const yEnd = proj.yMax !== undefined ? Math.min(mh - 1, proj.yMax + 2) : mh - 1
    const colsFn = proj.columns
    for (let y = yStart; y <= yEnd && swampBubbles < 24; y += stride) {
      const row = y * mw
      let xStart = 0, xEnd = mw - 1
      if (colsFn) {
        const [cMin, cMax] = colsFn(y)
        xStart = Math.max(0, (cMin - 2) & ~1)
        xEnd = Math.min(mw - 1, cMax + 2)
      }
      for (let x = xStart; x <= xEnd && swampBubbles < 24; x += stride) {
        const tile = row + x
        if (!vis[tile] || !swamp[terr[tile]!]) continue
        const cycle = ((proj.frameTime * 0.0012 + ((x * 37 + y * 91) % 97) * 0.13) % 1)
        if (cycle > 0.45) continue
        swampBubbles++
        const vx = x * 16 - y * 8, vy = y * 9 - elev[tile]! * 2
        let px: number, py: number
        if (hasDirectCam) { px = camX + vx * z; py = camY + vy * z }
        else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); px = pt.x; py = pt.y }
        if (offscreenXY(proj, px, py)) continue
        const r = (1.2 + cycle * 6.5) * z
        const bucket = Math.max(0, Math.min(15, ((1 - cycle / 0.45) * 15) | 0))
        swampBubbleBuckets[bucket]!.push(px, py - cycle * 3 * z, r)
        anySwamp = true
      }
    }
    if (anySwamp) {
      const hasMoveTo = typeof ctx.moveTo === 'function'
      ctx.lineWidth = Math.max(0.9, 1.2 * z)
      for (let b = 0; b < 16; b++) {
        const list = swampBubbleBuckets[b]!
        if (!list.length) continue
        ctx.strokeStyle = SWAMP_STROKES[b]!
        ctx.beginPath()
        for (let i = 0; i < list.length; i += 3) {
          const bx = list[i]!, by = list[i + 1]!, br = list[i + 2]!
          if (hasMoveTo) ctx.moveTo(bx + br, by)
          ctx.arc(bx, by, br, 0, Math.PI * 2)
        }
        ctx.stroke()
      }
    }
  }

  // 4. Animated diagonal ocean swell sunlit glitter on visible water tiles (skipped when authentic 1998 DAT waves are loaded)
  if (water && mapLiq?.hasWater && !proj.reduceMotion && !proj.hasAtlasSprites && z >= 0.65) {
    const stride = 3
    for (let b = 0; b < 16; b++) oceanGlintBuckets[b]!.length = 0
    let anyGlint = false
    const vis = viewer.visible, terr = map.terrain, elev = map.elevation, mw = map.width, mh = map.height
    const tShift = proj.frameTime * 0.0024
    let yStart = 0, yEnd = mh - 1
    if (proj.yMin !== undefined && proj.yMax !== undefined) {
      const clampedMin = Math.max(0, proj.yMin - 3)
      const rem = clampedMin % 3
      yStart = rem === 0 ? clampedMin : clampedMin + (3 - rem)
      yEnd = Math.min(mh - 1, proj.yMax + 3)
    }
    const colsFn = proj.columns
    for (let y = yStart; y <= yEnd && oceanGlints < 28; y += stride) {
      const row = y * mw
      const yTerm = y * 0.28 - tShift
      let xStart = 0, xEnd = mw - 1
      if (colsFn) {
        const [cMin, cMax] = colsFn(y)
        const clampedX = Math.max(0, cMin - 3)
        const remX = clampedX % 3
        xStart = remX === 0 ? clampedX : clampedX + (3 - remX)
        xEnd = Math.min(mw - 1, cMax + 3)
      }
      for (let x = xStart; x <= xEnd && oceanGlints < 28; x += stride) {
        const tile = row + x
        if (!vis[tile] || !water[terr[tile]!]) continue
        const wave = Math.sin(x * 0.42 + yTerm)
        if (wave < 0.72) continue
        oceanGlints++
        const vx = x * 16 - y * 8, vy = y * 9 - elev[tile]! * 2
        let px: number, py: number
        if (hasDirectCam) { px = camX + vx * z; py = camY + vy * z }
        else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); px = pt.x; py = pt.y }
        if (offscreenXY(proj, px, py)) continue
        const intensity = (wave - 0.72) / 0.28
        const bucket = Math.max(0, Math.min(15, (intensity * 15) | 0))
        oceanGlintBuckets[bucket]!.push(px, py)
        anyGlint = true
      }
    }
    if (anyGlint) {
      const hasLineTo = typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function'
      ctx.lineWidth = Math.max(1, 1.3 * z)
      const dx = 4.5 * z, dy = 1.2 * z
      for (let b = 0; b < 16; b++) {
        const list = oceanGlintBuckets[b]!
        if (!list.length) continue
        ctx.strokeStyle = GLINT_STROKES[b]!
        ctx.beginPath()
        for (let i = 0; i < list.length; i += 2) {
          const gx = list[i]!, gy = list[i + 1]!
          if (hasLineTo) {
            ctx.moveTo(gx - dx, gy)
            ctx.lineTo(gx + dx, gy - dy)
          }
          else {
            ctx.arc(gx, gy, 2 * z, 0, Math.PI * 2)
          }
        }
        ctx.stroke()
      }
    }
  }

  // 5. Subtle white wake foam chevrons & wave rocking ripples behind ships
  if (ships?.length) {
    ctx.lineWidth = Math.max(1, 1.4 * z)
    for (let i = 0; i < ships.length; i++) {
      const sh = ships[i]!
      const tile = sh.y * map.width + sh.x
      if (tile < 0 || tile >= map.width * map.height || !viewer.visible[tile]) continue
      shipWakes++
      scratchViewPt.x = sh.x * 16 - sh.y * 8
      scratchViewPt.y = sh.y * 9 - perceivedHeight(map, viewer, tile) * 2
      const pt = proj.toScreen(scratchViewPt)
      if (offscreen(proj, pt)) continue
      const rockY = proj.reduceMotion ? 0 : Math.sin(phase * 1.4 + sh.id) * 1.6 * z
      const ripple = proj.reduceMotion ? 1 : (0.75 + 0.25 * Math.sin(phase * 1.6 + sh.id))
      const bucket = Math.max(0, Math.min(7, (((ripple - 0.5) * 2) * 7) | 0))
      ctx.strokeStyle = WAKE_STROKES[bucket]!
      ctx.beginPath()
      ctx.arc(pt.x, pt.y + 4 * z + rockY, 9 * z, Math.PI * 0.15, Math.PI * 0.85)
      ctx.stroke()
      if (sh.path?.length) {
        ctx.beginPath()
        ctx.arc(pt.x, pt.y + 7 * z + rockY, 13 * z, Math.PI * 0.2, Math.PI * 0.8)
        ctx.stroke()
      }
    }
  }

  ctx.restore()
  return { championAuras, groupBadges, healerPulses, shipWakes, spellBadges, buildingFires, swampBubbles, oceanGlints }
}

/**
 * Draws color-coded levelling effort dots (green = flat, amber = moderate, red = steep)
 * on valid buildable tiles near the cursor while placing a building.
 */
export function drawLevellingEffortDots(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  tool: string | null,
  cursor: Point | null,
  proj: ScreenProjector,
  radius = 4,
  cachedSpots?: readonly CachedPlacementSpot[],
): number {
  if (!tool || !cursor) return 0
  const rule = session.context.building.get(tool)
  if (!rule) return 0
  const { map } = session.state
  const viewer = session.state.players[player - 1]
  if (!viewer) return 0
  const z = proj.zoom
  const dotR = Math.max(2.6, 3.2 * z)
  let drawn = 0
  ctx.save()
  ctx.strokeStyle = 'rgba(15, 10, 6, 0.78)'
  ctx.lineWidth = 1
  if (cachedSpots) {
    const r2 = radius * radius
    for (let i = 0; i < cachedSpots.length; i++) {
      const spot = cachedSpots[i]!
      const dx = spot.x - cursor.x, dy = spot.y - cursor.y
      if (dx * dx + dy * dy > r2) continue
      scratchViewPt.x = spot.x * 16 - spot.y * 8
      scratchViewPt.y = spot.y * 9 - perceivedHeight(map, viewer, spot.tile) * 2
      const pt = proj.toScreen(scratchViewPt)
      ctx.fillStyle = spot.effort <= 2 ? 'rgba(74, 222, 128, 0.82)' : spot.effort <= 8 ? 'rgba(250, 204, 21, 0.82)' : 'rgba(248, 113, 113, 0.82)'
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, dotR, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      drawn++
    }
    ctx.restore()
    return drawn
  }
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue
      const x = cursor.x + dx, y = cursor.y + dy
      if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue
      if (placementError(session.context, player, tool, x, y) !== null) continue
      let sum = 0
      for (const [fx, fy] of rule.footprint) sum += map.elevation[(y + fy) * map.width + (x + fx)]!
      const avg = Math.round(sum / rule.footprint.length)
      let effort = 0
      for (const [fx, fy] of rule.footprint) effort += Math.abs(map.elevation[(y + fy) * map.width + (x + fx)]! - avg)
      const tile = y * map.width + x
      scratchViewPt.x = x * 16 - y * 8
      scratchViewPt.y = y * 9 - perceivedHeight(map, viewer, tile) * 2
      const pt = proj.toScreen(scratchViewPt)
      ctx.fillStyle = effort <= 2 ? 'rgba(74, 222, 128, 0.82)' : effort <= 8 ? 'rgba(250, 204, 21, 0.82)' : 'rgba(248, 113, 113, 0.82)'
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, dotR, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      drawn++
    }
  }
  ctx.restore()
  return drawn
}

/**
 * Renders fog-safe deterministic ambient Settlers III island wildlife:
 * - Woodland deer grazing near forests
 * - Circling seagulls gliding above coastal waters
 * - Leaping fish ripples on fish-rich water tiles
 */
export function drawAmbientWildlife(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  proj: ScreenProjector,
): number {
  const { map } = session.state
  const viewer = session.state.players[player - 1]
  if (!viewer) return 0
  const { width, height } = map
  const z = proj.zoom
  const tSec = proj.frameTime * 0.001
  const treeCode = session.context.objectIndex.get('tree') ?? 0
  const fishCode = session.context.goodIndex.get('fish') ?? 0
  let drawn = 0
  const hasEllipse = typeof ctx.ellipse === 'function'
  const hasMoveTo = typeof ctx.moveTo === 'function'
  wildlifeGullCoords.length = 0
  wildlifeFishDots.length = 0
  wildlifeDeerCoords.length = 0
  for (let b = 0; b < 16; b++) wildlifeRippleBuckets[b]!.length = 0
  let anyRipples = false

  // Sample deterministic grid cells every 5 tiles for zero-allocation wildlife placement
  const vis = viewer.visible, terrArr = map.terrain, elevArr = map.elevation, resArr = map.resource, resAmt = map.resourceAmount, objArr = map.object
  const terrains = session.context.terrain
  const hasDirectCam = proj.camX !== undefined && proj.camY !== undefined
  const camX = proj.camX ?? 0, camY = proj.camY ?? 0
  let yStart = 2, yEnd = height - 3
  if (proj.yMin !== undefined && proj.yMax !== undefined) {
    const clampedMin = Math.max(2, proj.yMin - 6)
    const rem = (clampedMin - 2) % 5
    yStart = rem === 0 ? clampedMin : clampedMin + (5 - rem)
    yEnd = Math.min(height - 3, proj.yMax + 6)
  }
  const colsFn = proj.columns
  for (let y = yStart; y <= yEnd; y += 5) {
    const row = y * width
    let xStart = 2, xEnd = width - 3
    if (colsFn) {
      const [cMin, cMax] = colsFn(y)
      const clampedX = Math.max(2, cMin - 6)
      const remX = (clampedX - 2) % 5
      xStart = remX === 0 ? clampedX : clampedX + (5 - remX)
      xEnd = Math.min(width - 3, cMax + 6)
    }
    for (let x = xStart; x <= xEnd; x += 5) {
      const tile = row + x
      if (vis[tile] !== 1) continue
      const hash = (((x * 374761393) ^ (y * 668265263)) >>> 0)
      const terrain = terrains[terrArr[tile]!]
      if (!terrain) continue

      if (terrain.water) {
        if (!proj.hasAtlasSprites && fishCode && resArr[tile] === fishCode && (resAmt[tile] ?? 0) > 0 && (hash & 1) === 0) {
          // Leaping silver fish & expanding water ripple (fallback only when DAT 06:7 vfx:fish is absent)
          const cycle = proj.reduceMotion ? 0.35 : ((tSec * 0.45 + (hash % 17) * 0.13) % 1)
          const vx = x * 16 - y * 8, vy = y * 9 - elevArr[tile]! * 2
          let px: number, py: number
          if (hasDirectCam) { px = camX + vx * z; py = camY + vy * z }
          else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); px = pt.x; py = pt.y }
          drawn++
          if (offscreenXY(proj, px, py)) continue
          if (hasEllipse) {
            const bucket = Math.max(0, Math.min(15, ((1 - cycle) * 15) | 0))
            wildlifeRippleBuckets[bucket]!.push(px, py, (3 + cycle * 9) * z, (1.4 + cycle * 4) * z)
            anyRipples = true
          }
          if (cycle < 0.4) {
            const leap = Math.sin((cycle / 0.4) * Math.PI) * 5 * z
            wildlifeFishDots.push(px + cycle * 6 * z, py - leap)
          }
        }
        else if (hash % 3 === 0 && hasMoveTo) {
          // Circling white coastal seagull
          const angle = proj.reduceMotion ? 0.4 : tSec * 0.55 + (hash % 31)
          const gx = x + Math.cos(angle) * 2.2
          const gy = y + Math.sin(angle) * 2.2
          const vx = gx * 16 - gy * 8, vy = gy * 9 - elevArr[tile]! * 2
          let px: number, py: number
          if (hasDirectCam) { px = camX + vx * z; py = camY + vy * z }
          else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); px = pt.x; py = pt.y }
          drawn++
          if (offscreenXY(proj, px, py)) continue
          const flap = proj.reduceMotion ? 0 : Math.sin(tSec * 7 + hash) * 2.2 * z
          wildlifeGullCoords.push(px, py, flap)
        }
      }
      else if (!proj.hasAtlasSprites && terrain.walkable && !objArr[tile] && hash % 7 === 0) {
        // Woodland deer silhouette fallback only when original 1998 sprite atlas is absent
        const nearTree = treeCode > 0 && (
          objArr[Math.max(0, tile - 1)] === treeCode
          || objArr[Math.min(objArr.length - 1, tile + 1)] === treeCode
          || objArr[Math.max(0, tile - width)] === treeCode
          || hash % 21 === 0
        )
        if (!nearTree) continue
        const drift = proj.reduceMotion ? 0 : Math.sin(tSec * 0.4 + hash) * 0.7
        const vx = (x + drift) * 16 - y * 8, vy = y * 9 - elevArr[tile]! * 2
        let px: number, py: number
        if (hasDirectCam) { px = camX + vx * z; py = camY + vy * z }
        else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); px = pt.x; py = pt.y }
        drawn++
        if (offscreenXY(proj, px, py)) continue
        wildlifeDeerCoords.push(px, py)
      }
    }
  }

  if (anyRipples || wildlifeFishDots.length || wildlifeGullCoords.length || wildlifeDeerCoords.length) {
    ctx.save()
    if (anyRipples) {
      ctx.lineWidth = Math.max(0.9, 1.1 * z)
      for (let b = 0; b < 16; b++) {
        const list = wildlifeRippleBuckets[b]!
        if (!list.length) continue
        ctx.strokeStyle = FISH_RIPPLE_STROKES[b]!
        ctx.beginPath()
        for (let i = 0; i < list.length; i += 4) {
          const px = list[i]!, py = list[i + 1]!, rx = list[i + 2]!, ry = list[i + 3]!
          if (hasMoveTo) ctx.moveTo(px + rx, py)
          ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2)
        }
        ctx.stroke()
      }
    }
    if (wildlifeFishDots.length) {
      const r = 1.4 * z
      ctx.fillStyle = '#d8f3ff'
      ctx.beginPath()
      for (let i = 0; i < wildlifeFishDots.length; i += 2) {
        const fx = wildlifeFishDots[i]!, fy = wildlifeFishDots[i + 1]!
        if (hasMoveTo) ctx.moveTo(fx + r, fy)
        ctx.arc(fx, fy, r, 0, Math.PI * 2)
      }
      ctx.fill()
    }
    if (wildlifeGullCoords.length) {
      const wing = 4.2 * z
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.88)'
      ctx.lineWidth = Math.max(1.1, 1.3 * z)
      ctx.beginPath()
      for (let i = 0; i < wildlifeGullCoords.length; i += 3) {
        const px = wildlifeGullCoords[i]!, py = wildlifeGullCoords[i + 1]!, flap = wildlifeGullCoords[i + 2]!
        ctx.moveTo(px - wing, py - 16 * z + flap)
        ctx.lineTo(px, py - 18 * z)
        ctx.lineTo(px + wing, py - 16 * z + flap)
      }
      ctx.stroke()
    }
    if (wildlifeDeerCoords.length) {
      const bodyR = 2.3 * z, tailR = 0.9 * z, headR = 1.3 * z
      ctx.fillStyle = '#9c6638'
      ctx.beginPath()
      for (let i = 0; i < wildlifeDeerCoords.length; i += 2) {
        const px = wildlifeDeerCoords[i]!, py = wildlifeDeerCoords[i + 1]!
        if (hasMoveTo) ctx.moveTo(px + bodyR, py - 2.5 * z)
        ctx.arc(px, py - 2.5 * z, bodyR, 0, Math.PI * 2)
      }
      ctx.fill()
      ctx.fillStyle = '#f5e9d4'
      ctx.beginPath()
      for (let i = 0; i < wildlifeDeerCoords.length; i += 2) {
        const px = wildlifeDeerCoords[i]!, py = wildlifeDeerCoords[i + 1]!
        if (hasMoveTo) ctx.moveTo(px - 2.2 * z + tailR, py - 2.4 * z)
        ctx.arc(px - 2.2 * z, py - 2.4 * z, tailR, 0, Math.PI * 2)
      }
      ctx.fill()
      ctx.fillStyle = '#7a4b25'
      ctx.beginPath()
      for (let i = 0; i < wildlifeDeerCoords.length; i += 2) {
        const px = wildlifeDeerCoords[i]!, py = wildlifeDeerCoords[i + 1]!
        if (hasMoveTo) ctx.moveTo(px + 2.4 * z + headR, py - 4.4 * z)
        ctx.arc(px + 2.4 * z, py - 4.4 * z, headR, 0, Math.PI * 2)
      }
      ctx.fill()
    }
    ctx.restore()
  }
  return drawn
}

/**
 * Renders the toggleable Logistics & Footpath Congestion Heatmap Overlay (F7):
 * - Worn carrier trail intensity (`state.trails`) in warm gold -> crimson glow
 * - Clogged output doorsteps (stacks >= 7) with pulsing congestion rings
 * - Stalled workshops with amber bottleneck badges
 */
export function drawLogisticsHeatmapOverlay(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  proj: ScreenProjector,
): number {
  const { map, trails, stacks, buildings } = session.state
  const viewer = session.state.players[player - 1]
  if (!viewer) return 0
  const { width, height } = map
  const z = proj.zoom
  let markers = 0

  ctx.save()
  if (trails) {
    for (let b = 0; b < 8; b++) { heatWarmBuckets[b]!.length = 0; heatHotBuckets[b]!.length = 0 }
    let anyHeat = false
    const exp = viewer.explored, vis = viewer.visible, memElev = viewer.memory?.elevation, mapElev = map.elevation
    const hasDirectCam = proj.camX !== undefined && proj.camY !== undefined
    const camX = proj.camX ?? 0, camY = proj.camY ?? 0
    const yStart = proj.yMin !== undefined ? Math.max(0, proj.yMin - 2) : 0
    const yEnd = proj.yMax !== undefined ? Math.min(height - 1, proj.yMax + 2) : height - 1
    const colsFn = proj.columns
    for (let y = yStart; y <= yEnd; y++) {
      const row = y * width
      let xStart = 0, xEnd = width - 1
      if (colsFn) {
        const [cMin, cMax] = colsFn(y)
        xStart = Math.max(0, cMin - 2)
        xEnd = Math.min(width - 1, cMax + 2)
      }
      for (let x = xStart; x <= xEnd; x++) {
        const tile = row + x
        const wear = trails[tile] ?? 0
        if (wear < 2 || !exp[tile]) continue
        const intensity = Math.min(1, wear / 12)
        const el = memElev && vis[tile] === 0 ? memElev[tile]! : mapElev[tile]!
        const vx = x * 16 - y * 8, vy = y * 9 - el * 2
        let px: number, py: number
        if (hasDirectCam) { px = camX + vx * z; py = camY + vy * z }
        else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); px = pt.x; py = pt.y }
        markers++
        if (offscreenXY(proj, px, py)) continue
        const bucket = Math.max(0, Math.min(7, (intensity * 7) | 0))
        const r = Math.max(2.5, (3 + intensity * 3.5) * z)
        ;(intensity >= 0.65 ? heatHotBuckets[bucket]! : heatWarmBuckets[bucket]!).push(px, py, r)
        anyHeat = true
      }
    }
    if (anyHeat) {
      const hasMoveTo = typeof ctx.moveTo === 'function'
      for (let b = 0; b < 8; b++) {
        const warm = heatWarmBuckets[b]!
        if (warm.length) {
          ctx.fillStyle = HEAT_WARM_FILLS[b]!
          ctx.beginPath()
          for (let i = 0; i < warm.length; i += 3) {
            const px = warm[i]!, py = warm[i + 1]!, r = warm[i + 2]!
            if (hasMoveTo) ctx.moveTo(px + r, py)
            ctx.arc(px, py, r, 0, Math.PI * 2)
          }
          ctx.fill()
        }
        const hot = heatHotBuckets[b]!
        if (hot.length) {
          ctx.fillStyle = HEAT_HOT_FILLS[b]!
          ctx.beginPath()
          for (let i = 0; i < hot.length; i += 3) {
            const px = hot[i]!, py = hot[i + 1]!, r = hot[i + 2]!
            if (hasMoveTo) ctx.moveTo(px + r, py)
            ctx.arc(px, py, r, 0, Math.PI * 2)
          }
          ctx.fill()
        }
      }
    }
  }

  for (const st of stacks.values()) {
    if (st.owner !== player || st.amount < 7 || !viewer.visible[st.tile]) continue
    const sx = st.tile % width, sy = Math.floor(st.tile / width)
    const pt = proj.toScreen(toView(sx, sy, map.elevation[st.tile]!))
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.92)'
    ctx.lineWidth = Math.max(1.6, 2 * z)
    ctx.beginPath()
    ctx.arc(pt.x, pt.y, 7.5 * z, 0, Math.PI * 2)
    ctx.stroke()
    markers++
  }

  for (const b of buildings.values()) {
    if (b.owner !== player || b.phase !== 'active' || b.suspended || !b.shortage) continue
    const tile = b.y * width + b.x
    const pt = proj.toScreen(toView(b.x, b.y, map.elevation[tile]!))
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)'
    ctx.lineWidth = Math.max(1.5, 1.8 * z)
    ctx.beginPath()
    ctx.arc(pt.x, pt.y - 12 * z, 11 * z, 0, Math.PI * 2)
    ctx.stroke()
    markers++
  }

  ctx.restore()
  return markers
}

export interface WorldDetailsCounts {
  growthSprouts: number
  oreNuggets: number
  fortShields: number
  priorityStars: number
}

/**
 * Renders subtle Settlers III Gold world indicators (100% deterministic and clip-invariant):
 * - Multi-stage sprouting saplings & ripening grain on scheduled `state.growth` tiles
 * - 1/2/3 metallic richness nuggets above active geologist ore survey signs
 * - Compact garrison occupancy shield pips above military forts when zoomed in
 * - Golden priority star above the #1 construction site when multiple sites compete
 */
export function drawGrowthAndWorldDetails(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  proj: ScreenProjector,
): WorldDetailsCounts {
  const { map, growth, buildings, settlers, tick } = session.state
  const viewer = session.state.players[player - 1]
  if (!viewer) return { growthSprouts: 0, oreNuggets: 0, fortShields: 0, priorityStars: 0 }
  const { width } = map
  const z = proj.zoom
  let growthSprouts = 0
  let oreNuggets = 0
  let fortShields = 0
  let priorityStars = 0

  ctx.save()

  // 1. Multi-stage sapling & crop sprouts on visible scheduled growth tiles
  const hasDirectCam = proj.camX !== undefined && proj.camY !== undefined
  const camX = proj.camX ?? 0, camY = proj.camY ?? 0
  const hasRowBounds = proj.yMin !== undefined && proj.yMax !== undefined
  const yLo = hasRowBounds ? proj.yMin! - 4 : 0
  const yHi = hasRowBounds ? proj.yMax! + 4 : map.height - 1
  if (growth.length > 0 && z >= 0.55) {
    const cap = Math.min(growth.length, 64)
    for (let i = 0; i < cap; i++) {
      const [readyTick, tile] = growth[i]!
      if (tile < 0 || tile >= map.width * map.height || viewer.visible[tile] !== 1) continue
      const gx = tile % width, gy = (tile - gx) / width
      if (hasRowBounds && (gy < yLo || gy > yHi)) continue
      const vx = gx * 16 - gy * 8, vy = gy * 9 - map.elevation[tile]! * 2
      let ptx: number, pty: number
      if (hasDirectCam) { ptx = camX + vx * z; pty = camY + vy * z }
      else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); ptx = pt.x; pty = pt.y }
      growthSprouts++
      if (offscreenXY(proj, ptx, pty)) continue
      const px = Math.round(ptx), py = Math.round(pty)
      const remaining = Math.max(0, readyTick - tick)
      const stage = remaining > 600 ? 1 : remaining > 240 ? 2 : 3
      const h = (2.5 + stage * 2.1) * z
      ctx.strokeStyle = stage === 3 ? '#65a30d' : '#4d7c0f'
      ctx.lineWidth = Math.max(1, 1.3 * z)
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(px, py - h)
      ctx.stroke()
      ctx.fillStyle = stage === 1 ? '#a3e635' : stage === 2 ? '#84cc16' : '#bef264'
      ctx.fillRect(px - Math.round((1 + stage * 0.6) * z), py - Math.round(h + 1.5 * z), Math.max(2, Math.round((2 + stage * 1.2) * z)), Math.max(2, Math.round(2 * z)))
    }
  }

  // 2. Geologist ore-richness nugget pips (1 = trace, 2 = medium, 3 = rich)
  if (viewer.signs.length > 0 && z >= 0.6) {
    for (let i = 0; i < viewer.signs.length; i++) {
      const sign = viewer.signs[i]!
      if (!sign.good || sign.amount <= 0 || !viewer.explored[sign.tile]) continue
      const sx = sign.tile % width, sy = (sign.tile - sx) / width
      if (hasRowBounds && (sy < yLo || sy > yHi)) continue
      const vx = sx * 16 - sy * 8, vy = sy * 9 - perceivedHeight(map, viewer, sign.tile) * 2
      let ptx: number, pty: number
      if (hasDirectCam) { ptx = camX + vx * z; pty = camY + vy * z }
      else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); ptx = pt.x; pty = pt.y }
      oreNuggets++
      if (offscreenXY(proj, ptx, pty)) continue
      const px = Math.round(ptx), py = Math.round(pty - 16 * z)
      const count = sign.amount >= 12 ? 3 : sign.amount >= 5 ? 2 : 1
      const color = sign.good === 'gold-ore' ? '#facc15' : sign.good === 'iron-ore' ? '#93c5fd' : sign.good === 'coal' ? '#94a3b8' : '#e879f9'
      ctx.fillStyle = color
      for (let d = 0; d < count; d++) {
        const ox = px + Math.round((d - (count - 1) / 2) * 3.8 * z)
        ctx.fillRect(ox - 1, py - 1, Math.max(2, Math.round(2.4 * z)), Math.max(2, Math.round(2.4 * z)))
      }
    }
  }

  // 3. Fortress garrison roof shield pips & priority construction star
  const gKey = `${tick}:${session.state.nextId}`
  let mannedReady = garrisonCountSession === session && garrisonCountKey === gKey
  let ownSiteCount = 0
  let topOwnSite: (typeof buildings extends Map<number, infer B> ? B : never) | null = null
  for (const b of buildings.values()) {
    if (b.owner !== player) continue
    if (b.phase !== 'active' && !b.suspended) {
      ownSiteCount++
      if (!topOwnSite || b.id < topOwnSite.id) topOwnSite = b
      continue
    }
    if (b.phase !== 'active' || z < 0.72) continue
    if (hasRowBounds && (b.y < yLo || b.y > yHi)) continue
    const rule = session.context.buildingRecord[b.type]
    const garrison = rule?.garrison
    if (!garrison) continue
    const cap = typeof garrison === 'number' ? garrison : (garrison.infantry + garrison.bowmen)
    if (cap <= 0) continue
    if (!mannedReady) {
      mannedReady = true
      garrisonCountSession = session
      garrisonCountKey = gKey
      garrisonCountScratch.clear()
      for (const s of settlers.values()) {
        if (s.inside && s.soldier?.garrison === s.inside) garrisonCountScratch.set(s.inside, (garrisonCountScratch.get(s.inside) ?? 0) + 1)
      }
    }
    const inside = garrisonCountScratch.get(b.id) ?? 0
    const tile = b.y * width + b.x
    const vx = b.x * 16 - b.y * 8
    const vy = b.y * 9 - map.elevation[tile]! * 2
    let ptx: number, pty: number
    if (hasDirectCam) { ptx = camX + vx * z; pty = camY + vy * z }
    else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); ptx = pt.x; pty = pt.y }
    fortShields++
    if (offscreenXY(proj, ptx, pty)) continue
    const px = Math.round(ptx), py = Math.round(pty - 42 * z)
    // Procedural roof pennant & battlement stick sentinels only when authentic 1998 DAT roof flags & parapet archers are absent.
    if (!proj.hasAtlasSprites) {
      const poleX = px + Math.round(10 * z)
      const poleBaseY = py + Math.round(4 * z)
      const poleTopY = poleBaseY - Math.round(11 * z)
      ctx.strokeStyle = '#3b2412'
      ctx.lineWidth = Math.max(1, 1.3 * z)
      ctx.beginPath()
      ctx.moveTo(poleX, poleBaseY)
      ctx.lineTo(poleX, poleTopY)
      ctx.stroke()
      if (inside > 0) {
        const teamColor = b.owner === 1 ? '#dc2626' : b.owner === 2 ? '#2563eb' : b.owner === 3 ? '#16a34a' : '#d97706'
        const wave = proj.reduceMotion ? 0 : Math.sin(proj.frameTime * 0.008 + b.id * 1.7) * 1.8 * z
        const flagLen = Math.round((5 + Math.min(4, inside)) * z)
        const flagH = Math.round(4.5 * z)
        ctx.fillStyle = teamColor
        ctx.beginPath()
        ctx.moveTo(poleX, poleTopY)
        ctx.lineTo(poleX + flagLen, poleTopY + Math.round(flagH * 0.45 + wave))
        ctx.lineTo(poleX, poleTopY + flagH)
        ctx.closePath()
        ctx.fill()
        // Battlement sentinel silhouettes standing guard along the tower/castle ramparts
        const sentinels = Math.min(3, inside)
        const parapetY = py + Math.round(7 * z)
        for (let si = 0; si < sentinels; si++) {
          const sx = px + Math.round(((si - (sentinels - 1) * 0.5) * 7 - 3) * z)
          ctx.fillStyle = teamColor
          ctx.fillRect(sx - Math.round(1.6 * z), parapetY, Math.max(2, Math.round(3.2 * z)), Math.max(2, Math.round(3 * z)))
          ctx.fillStyle = '#e5c98a'
          ctx.beginPath()
          ctx.arc(sx, parapetY - Math.round(1.2 * z), Math.max(1.2, 1.5 * z), 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = '#cbd5e1'
          ctx.lineWidth = Math.max(0.8, 1 * z)
          ctx.beginPath()
          ctx.moveTo(sx + Math.round(1.8 * z), parapetY + Math.round(2 * z))
          ctx.lineTo(sx + Math.round(1.8 * z), parapetY - Math.round(4.5 * z))
          ctx.stroke()
        }
      }
    }
    // Pulsing crimson alert halo when a military fort has sustained structural damage
    if (b.health !== undefined && b.health > 0) {
      const maxHp = b.type === 'castle' ? 300 : b.type === 'large-tower' ? 180 : 100
      if (b.health < maxHp) {
        const pulse = proj.reduceMotion ? 0.65 : 0.45 + 0.4 * Math.sin(proj.frameTime * 0.011 + b.id)
        ctx.strokeStyle = rgbaAt(FORT_DAMAGE_HALO_LUT, pulse)
        ctx.lineWidth = Math.max(1.5, 2 * z)
        ctx.beginPath()
        ctx.ellipse(Math.round(ptx), Math.round(pty + 2 * z), 22 * z, 11 * z, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    const pips = Math.min(cap, 6)
    const w = pips * 4 + 4
    ctx.fillStyle = 'rgba(18, 12, 8, 0.78)'
    ctx.fillRect(px - Math.round(w / 2), py - 3, w, 6)
    for (let k = 0; k < pips; k++) {
      ctx.fillStyle = k < inside ? '#f5c542' : (inside === 0 ? '#ef4444' : 'rgba(255, 255, 255, 0.25)')
      ctx.fillRect(px - Math.round(w / 2) + 2 + k * 4, py - 1, 3, 3)
    }
  }

  if (ownSiteCount >= 2 && topOwnSite) {
    const tile = topOwnSite.y * width + topOwnSite.x
    if (viewer.visible[tile] === 1) {
      const vx = topOwnSite.x * 16 - topOwnSite.y * 8
      const vy = topOwnSite.y * 9 - map.elevation[tile]! * 2
      let ptx: number, pty: number
      if (hasDirectCam) { ptx = camX + vx * z; pty = camY + vy * z }
      else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); ptx = pt.x; pty = pt.y }
      priorityStars++
      if (!offscreenXY(proj, ptx, pty)) {
        const px = Math.round(ptx), py = Math.round(pty - 32 * z)
        ctx.fillStyle = '#fde047'
        ctx.fillRect(px - 2, py - 2, 5, 5)
      }
    }
  }

  ctx.restore()
  return { growthSprouts, oreNuggets, fortShields, priorityStars }
}

/**
 * Draws a golden dashed trace arc from a selected stalled building to its root-cause
 * upstream producer or depleted resource site so bottlenecks are visually obvious.
 */
export function drawBottleneckTraceOverlay(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  selectedId: number | null,
  proj: ScreenProjector,
): boolean {
  const trace = traceBuildingBottleneck(session, player, selectedId)
  if (!trace?.to) return false
  const { map } = session.state
  const fromTile = trace.from.y * map.width + trace.from.x
  const toTile = trace.to.y * map.width + trace.to.x
  const a = proj.toScreen(toView(trace.from.x, trace.from.y, map.elevation[fromTile] ?? 0))
  const b = proj.toScreen(toView(trace.to.x, trace.to.y, map.elevation[toTile] ?? 0))
  const mx = (a.x + b.x) / 2
  const my = Math.min(a.y, b.y) - Math.max(24, 34 * proj.zoom)
  ctx.save()
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.88)'
  ctx.lineWidth = Math.max(1.8, 2.2 * proj.zoom)
  ctx.setLineDash([6, 4])
  ctx.beginPath()
  ctx.moveTo(Math.round(a.x), Math.round(a.y))
  ctx.quadraticCurveTo(Math.round(mx), Math.round(my), Math.round(b.x), Math.round(b.y))
  ctx.stroke()
  ctx.setLineDash([])
  const pulse = proj.reduceMotion ? 0.5 : (0.5 + 0.5 * Math.sin(proj.frameTime * 0.007))
  ctx.strokeStyle = rgbaAt(BOTTLENECK_PULSE_LUT, 0.55 + 0.4 * pulse)
  ctx.beginPath()
  ctx.ellipse(Math.round(b.x), Math.round(b.y), (14 + pulse * 5) * proj.zoom, (7.5 + pulse * 2.5) * proj.zoom, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
  return true
}

/**
 * Draws the true rotating arcane vision perimeter ring and remaining-duration arc
 * around each active Priest Magic Eye belonging to `player`.
 */
export function drawMagicEyeOverlay(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  proj: ScreenProjector,
): number {
  const eyes = session.state.eyes
  if (!eyes?.length) return 0
  const { map, tick } = session.state
  const viewer = session.state.players[player - 1]
  if (!viewer) return 0
  const z = proj.zoom
  const hasDirectCam = proj.camX !== undefined && proj.camY !== undefined
  const camX = proj.camX ?? 0, camY = proj.camY ?? 0
  const magicRule = session.rules.religion?.interventions?.find(i => i.id === 'magic-eye')
  const totalTicks = Math.max(1, (magicRule?.seconds ?? 45) * Math.max(1, session.rules.tickRate))
  const hasEllipse = typeof ctx.ellipse === 'function'
  let drawn = 0

  ctx.save()
  for (let i = 0; i < eyes.length; i++) {
    const eye = eyes[i]!
    if (eye.player !== player || eye.until <= tick) continue
    if (eye.tile < 0 || eye.tile >= map.width * map.height) continue
    const ex = eye.tile % map.width
    const ey = (eye.tile - ex) / map.width
    const vx = ex * 16 - ey * 8
    const vy = ey * 9 - perceivedHeight(map, viewer, eye.tile) * 2
    let px: number, py: number
    if (hasDirectCam) { px = camX + vx * z; py = camY + vy * z }
    else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); px = pt.x; py = pt.y }
    drawn++

    const remain = Math.max(0, Math.min(1, (eye.until - tick) / totalTicks))
    const rx = Math.max(18, eye.radius * 16) * z
    const ry = Math.max(10, eye.radius * 9) * z
    if (proj.width !== undefined && proj.height !== undefined) {
      if (px + rx < -16 || py + ry < -16 || px - rx > proj.width + 16 || py - ry > proj.height + 16) continue
    }
    const pulse = proj.reduceMotion ? 0.72 : (0.58 + 0.24 * Math.sin(proj.frameTime * 0.005 + i))

    // Rotating dashed arcane vision perimeter ring
    ctx.strokeStyle = rgbaAt(MAGIC_EYE_RING_LUT, pulse)
    ctx.lineWidth = Math.max(1.2, 1.7 * z)
    ctx.setLineDash([7 * z, 5 * z])
    ctx.lineDashOffset = proj.reduceMotion ? 0 : -(proj.frameTime * 0.022)
    ctx.beginPath()
    if (hasEllipse) ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2)
    else ctx.arc(px, py, (rx + ry) * 0.5, 0, Math.PI * 2)
    ctx.stroke()

    // Remaining-duration golden arc around the center eye sigil
    ctx.setLineDash([])
    const arcR = Math.max(10, 14 * z)
    ctx.strokeStyle = rgbaAt(MAGIC_EYE_GOLD_LUT, 0.88)
    ctx.lineWidth = Math.max(1.6, 2.2 * z)
    ctx.beginPath()
    ctx.arc(px, py, arcR, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * remain)
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.restore()
  return drawn
}

/**
 * Highlights surveyed ore-deposit signs matching the selected mine's target mineral
 * within its active working area so players can immediately inspect remaining veins.
 */
export function drawSelectedMineVeinsOverlay(
  ctx: CanvasRenderingContext2D,
  session: Session,
  player: number,
  selectedId: number | null,
  proj: ScreenProjector,
): number {
  if (!selectedId) return 0
  const b = session.state.buildings.get(selectedId)
  if (!b || b.owner !== player) return 0
  const rule = session.context.buildingRecord[b.type]
  const work = rule?.workflow
  if (!work || work.kind !== 'extract' || !work.food) return 0
  const viewer = session.state.players[player - 1]
  if (!viewer || !viewer.signs.length) return 0
  const { map, tick } = session.state
  const { width } = map
  const cx = b.workArea.x, cy = b.workArea.y, radius = work.radius
  const targetRes = work.resource
  const lutKey = targetRes.includes('gold') ? 'gold' : targetRes.includes('iron') ? 'iron' : targetRes.includes('gem') ? 'gems' : targetRes.includes('sulfur') ? 'sulfur' : 'coal'
  const lut = MINE_VEIN_LUTS[lutKey] ?? MINE_VEIN_LUTS.coal!
  const z = proj.zoom
  const hasDirectCam = proj.camX !== undefined && proj.camY !== undefined
  const camX = proj.camX ?? 0, camY = proj.camY ?? 0
  const hasEllipse = typeof ctx.ellipse === 'function'
  const pulse = proj.reduceMotion ? 0.72 : (0.55 + 0.35 * Math.sin(proj.frameTime * 0.006))
  let highlighted = 0

  ctx.save()
  ctx.strokeStyle = rgbaAt(lut, pulse)
  ctx.lineWidth = Math.max(1.3, 1.8 * z)
  for (let i = 0; i < viewer.signs.length; i++) {
    const sign = viewer.signs[i]!
    if (!sign.good || sign.amount <= 0 || sign.until <= tick || !viewer.explored[sign.tile]) continue
    if (sign.good !== targetRes && sign.good.replace('-', '') !== targetRes.replace('-', '')) continue
    const sx = sign.tile % width, sy = (sign.tile - sx) / width
    const dx = sx - cx, dy = sy - cy
    const dist = (dx >= 0) === (dy >= 0) ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy)
    if (dist > radius) continue
    const vx = sx * 16 - sy * 8
    const vy = sy * 9 - perceivedHeight(map, viewer, sign.tile) * 2
    let px: number, py: number
    if (hasDirectCam) { px = camX + vx * z; py = camY + vy * z }
    else { scratchViewPt.x = vx; scratchViewPt.y = vy; const pt = proj.toScreen(scratchViewPt); px = pt.x; py = pt.y }
    highlighted++
    if (offscreenXY(proj, px, py)) continue
    const rx = (8 + (proj.reduceMotion ? 0 : pulse * 2.5)) * z
    const ry = rx * 0.52
    ctx.beginPath()
    if (hasEllipse) ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2)
    else ctx.arc(px, py, (rx + ry) * 0.5, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()
  return highlighted
}
