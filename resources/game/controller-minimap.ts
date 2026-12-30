import type { Point, Session } from './engine'
import { fromView } from './engine/runtime'
import { toMinimap, visibleInvadersForSession } from './minimap'
import { drawMinimapTacticalBeacons } from './renderer-overlays'

export interface MinimapPulse {
  x: number
  y: number
  color: string
  started: number
}

export interface MinimapOverlayInput {
  ctx: CanvasRenderingContext2D
  session: Session
  player: number
  sx: number
  sy: number
  savedPlaces: readonly Point[] | undefined
  rallyPoint: Point | null
  pulses: MinimapPulse[]
  reduceMotion: boolean
  selectedBuildingId: number | null
  camera: { x: number, y: number, zoom: number }
  rect: { width: number, height: number }
  pick: (x: number, y: number) => Point | null
  now?: number
}

/**
 * Draws interactive minimap overlays above the cached terrain bitmap:
 * saved places, visible enemy intruders, rally flag, radar flare pulses,
 * selected building diamond, and the active camera viewport trapezoid.
 */
export function drawMinimapOverviewOverlays(input: MinimapOverlayInput): void {
  const { ctx, session, player, sx, sy, savedPlaces, rallyPoint, pulses, reduceMotion, selectedBuildingId, camera, rect, pick } = input
  const mapHeight = session.state.map.height

  if (savedPlaces?.length) {
    ctx.fillStyle = '#ffdf7a'
    ctx.strokeStyle = '#17241a'
    ctx.lineWidth = 2
    for (let i = 0; i < savedPlaces.length; i++) {
      const p = toMinimap(savedPlaces[i]!, mapHeight)
      ctx.beginPath()
      ctx.arc(p.x * sx, p.y * sy, 6, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
  }

  // Highlight visible enemy intruders and the Barracks Rally Flag on the minimap.
  const invaders = visibleInvadersForSession(session, player)
  drawMinimapTacticalBeacons(ctx, mapHeight, sx, sy, invaders, rallyPoint)

  // Draw animated radar pulse rings for recent flares & tactical pings on the minimap.
  if (pulses.length && !reduceMotion) {
    const now = input.now ?? (typeof performance !== 'undefined' ? performance.now() : Date.now())
    for (let i = pulses.length - 1; i >= 0; i--) {
      const pulse = pulses[i]!
      const age = (now - pulse.started) / 2400
      if (age >= 1) { pulses.splice(i, 1); continue }
      const p = toMinimap(pulse, mapHeight)
      ctx.save()
      ctx.globalAlpha = Math.max(0, 1 - age)
      ctx.strokeStyle = pulse.color
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.arc(p.x * sx, p.y * sy, 5 + age * 22, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
  }

  // Highlight the currently selected building on the minimap with a gold diamond.
  const selectedBuilding = selectedBuildingId !== null ? session.state.buildings.get(selectedBuildingId) : null
  if (selectedBuilding && selectedBuilding.owner === player) {
    const sp = toMinimap(selectedBuilding, mapHeight)
    const mx = sp.x * sx, my = sp.y * sy
    ctx.fillStyle = '#fce08b'
    ctx.strokeStyle = '#181008'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(mx, my - 5); ctx.lineTo(mx + 5, my); ctx.lineTo(mx, my + 5); ctx.lineTo(mx - 5, my); ctx.closePath()
    ctx.fill(); ctx.stroke()
  }

  // Project off-map corners too. Let the canvas clip the outline at the edge.
  const corner = (x: number, y: number) => toMinimap(
    pick(x, y) ?? fromView((x - camera.x) / camera.zoom, (y - camera.y) / camera.zoom),
    mapHeight,
  )
  const c0 = corner(0, 0), c1 = corner(rect.width, 0), c2 = corner(rect.width, rect.height), c3 = corner(0, rect.height)
  ctx.beginPath()
  ctx.moveTo(c0.x * sx, c0.y * sy)
  ctx.lineTo(c1.x * sx, c1.y * sy)
  ctx.lineTo(c2.x * sx, c2.y * sy)
  ctx.lineTo(c3.x * sx, c3.y * sy)
  ctx.closePath()
  ctx.strokeStyle = 'rgba(8, 12, 18, 0.82)'; ctx.lineWidth = 3.5; ctx.stroke()
  ctx.strokeStyle = 'rgba(246, 214, 128, 0.92)'; ctx.lineWidth = 1.6; ctx.stroke()
}
