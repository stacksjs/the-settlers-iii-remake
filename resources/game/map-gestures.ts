import type { Point } from './engine'
import type { Camera } from './renderer'

type Band = { x0: number, y0: number, x1: number, y1: number }
export type MapRelease = { button: number } | { band: Band }
type Drag = 'select' | 'pan'

/** Keep the same terrain point under a moving pinch midpoint or stationary wheel cursor. */
export function zoomAt(camera: Camera, anchor: Point, factor: number, target = anchor, start = camera): void {
  const zoom = Math.max(0.5, Math.min(3, start.zoom * factor))
  const ratio = zoom / start.zoom
  camera.x = target.x - (anchor.x - start.x) * ratio
  camera.y = target.y - (anchor.y - start.y) * ratio
  camera.zoom = zoom
}

function pinch(a: Point, b: Point) {
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    span: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  }
}

/** Coordinates are canvas-local CSS pixels. A multi-contact gesture stays a camera gesture until all contacts lift. */
export function createMapGestures(camera: Camera) {
  const points = new Map<number, Point>()
  let base = { ...camera }
  let origin: Point = { x: 0, y: 0 }
  let pair: ReturnType<typeof pinch> | null = null
  let dragged = false, button = 0, mode: Drag = 'pan'
  let band: Band | null = null

  function rebase(): void {
    const [a, b] = points.values()
    base = { ...camera }
    band = null
    if (a) origin = a
    pair = a && b ? pinch(a, b) : null
  }

  function start(id: number, at: Point, drag: Drag, key: number): void {
    if (points.has(id)) return
    points.set(id, at)
    dragged = points.size > 1
    mode = dragged ? 'pan' : drag
    button = key
    rebase()
  }

  function move(id: number, at: Point): void {
    if (!points.has(id)) return
    points.set(id, at)
    if (pair) {
      const [a, b] = points.values()
      const next = pinch(a!, b!)
      zoomAt(camera, pair.center, next.span / pair.span, next.center, base)
      return
    }
    const dx = at.x - origin.x, dy = at.y - origin.y
    if (!dragged && Math.hypot(dx, dy) <= 6) return
    dragged = true
    if (mode === 'select') band = { x0: origin.x, y0: origin.y, x1: at.x, y1: at.y }
    else { camera.x = base.x + dx; camera.y = base.y + dy }
  }

  function end(id: number, at: Point): MapRelease | null {
    if (!points.has(id)) return null
    move(id, at)
    const result = band ? { band } : dragged ? null : { button }
    points.delete(id)
    rebase()
    return result
  }

  return {
    start, move, end,
    band: () => band,
    active: (id: number) => points.has(id),
    count: () => points.size,
    cancel() { points.clear(); rebase() },
  }
}

/** Live games and replays use the same camera coordinates. Only live games handle releases as orders. */
export function bindMapGestures(canvas: HTMLCanvasElement, camera: Camera, signal: AbortSignal, controls: {
  guest?: boolean
  select?: (event: PointerEvent) => boolean
  hover?: (event: PointerEvent) => void
  changed?: () => void
  release?: (event: PointerEvent, result: MapRelease, at: Point) => void
}) {
  const gestures = createMapGestures(camera)
  let dragRect: DOMRect | null = null
  function local(event: MouseEvent, rect = canvas.getBoundingClientRect()): Point {
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  canvas.addEventListener('pointerdown', event => {
    if (event.button > 2) return
    canvas.focus({ preventScroll: true })
    dragRect = canvas.getBoundingClientRect()
    gestures.start(event.pointerId, local(event, dragRect), controls.select?.(event) ? 'select' : 'pan', event.button)
    // Only real device contacts have an active pointer for the browser to capture.
    if (event.isTrusted) {
      try { canvas.setPointerCapture(event.pointerId) }
      catch { /* Pointer was already released. */ }
    }
  }, { signal })
  canvas.addEventListener('pointermove', event => {
    if (gestures.active(event.pointerId)) {
      gestures.move(event.pointerId, local(event, dragRect ?? canvas.getBoundingClientRect()))
      controls.changed?.()
    }
    else {
      controls.hover?.(event)
    }
  }, { signal })
  canvas.addEventListener('pointerup', event => {
    const at = local(event, dragRect ?? canvas.getBoundingClientRect())
    const release = gestures.end(event.pointerId, at)
    if (gestures.count() === 0) dragRect = null
    if (release) controls.release?.(event, release, at)
    controls.changed?.()
  }, { signal })
  for (const type of ['pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(type, event => { if (gestures.active(event.pointerId)) { dragRect = null; gestures.cancel() } }, { signal })
  }
  canvas.addEventListener('blur', () => { dragRect = null; gestures.cancel() }, { signal })
  canvas.addEventListener('contextmenu', event => event.preventDefault(), { signal })
  canvas.addEventListener('wheel', event => {
    // Leave the guest page scrollable unless the player deliberately zooms.
    if (controls.guest && !(event.ctrlKey || event.metaKey)) return
    event.preventDefault()
    zoomAt(camera, local(event), Math.exp(-event.deltaY * 0.001))
    controls.changed?.()
  }, { passive: false, signal })
  return {
    cancel: gestures.cancel,
    band: gestures.band,
    zoom(factor: number) {
      const { width, height } = canvas.getBoundingClientRect()
      zoomAt(camera, { x: width / 2, y: height / 2 }, factor)
      controls.changed?.()
    },
  }
}
