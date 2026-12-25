import type { Session } from './engine'
import type { Bounds, Point } from './engine/geometry'
import { DIRECTIONS, DIRECTION_NAMES, inside } from './engine/geometry'

export function adjustTarget(map: Bounds, point: Point, direction: number): Point | null {
  const step = DIRECTIONS[direction]
  if (!step) return null
  const x = point.x + step[0], y = point.y + step[1]
  return inside(map, x, y) ? { x, y } : null
}

// Both local sessions and seat views report the same placement failures.
function siteHint(reason: string | null): string {
  if (!reason) return ''
  if (reason === 'Build inside your territory.') return 'aim.border'
  if (reason.startsWith('Another building')) return 'aim.occupied'
  if (reason.startsWith('Settlers are')) return 'aim.traffic'
  if (reason.startsWith('Trees')) return 'aim.obstacles'
  if (reason.startsWith('Goods')) return 'aim.goods'
  if (reason.includes('coast')) return 'aim.coast'
  if (reason.includes('entrance')) return 'aim.door'
  if (reason.includes('steep')) return 'aim.steep'
  if (reason.includes('mountain')) return 'aim.mountain'
  return 'aim.ground'
}

export function targetPanel(session: Session, player: number, tool: string, point: Point) {
  const building = session.context.building.has(tool)
  const reason = building ? session.placement(player, tool, point.x, point.y) : null
  // Group the westward steps on the left, eastward on the right.
  const directions = [4, 5, 3, 2, 0, 1].map(index => ({
    index, label: 'aim.' + DIRECTION_NAMES[index], angle: (index - 1) * 60,
    disabled: !adjustTarget(session.state.map, point, index),
  }))
  return { ...point, building, blocked: !!reason, hint: siteHint(reason), directions }
}

type Frame = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>

export function cameraShift(point: Point, frame: Frame): Point {
  function shift(value: number, min: number, max: number): number {
    const margin = Math.min(40, (max - min) / 2)
    return Math.max(min + margin, Math.min(max - margin, value)) - value
  }
  return { x: shift(point.x, frame.left, frame.right), y: shift(point.y, frame.top, frame.bottom) }
}

/** Only measure on explicit navigation. The desktop minimap overlays the
 * canvas, while phones can put it below or beside the playing surface. */
export function revealTarget(canvas: HTMLCanvasElement, point: Point): Point {
  const rect = canvas.getBoundingClientRect()
  const field = canvas.closest('.playfield')
  const bounds = (selector: string) => field?.querySelector(selector)?.getBoundingClientRect()
  const sidebar = bounds('.sidebar'), controls = bounds('.map-controls'), advisor = bounds('.advisor')
  const panel = bounds('.aim-panel'), caption = bounds('.map-caption')
  const frame = {
    left: sidebar && sidebar.top < rect.bottom && sidebar.right > rect.left ? sidebar.right - rect.left : 0,
    right: rect.width,
    top: (panel?.height ? panel.bottom : controls?.bottom ?? rect.top) - rect.top,
    bottom: (advisor?.top ?? rect.bottom) - rect.top,
  }
  if (caption?.height && caption.right - rect.left + 80 < frame.right
    && point.y >= caption.top - rect.top - 40 && point.y <= caption.bottom - rect.top + 40)
    frame.left = Math.max(frame.left, caption.right - rect.left)
  return cameraShift(point, frame)
}
