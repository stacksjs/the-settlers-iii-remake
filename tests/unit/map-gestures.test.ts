import { expect, test } from 'bun:test'
import { createMapGestures, zoomAt } from '../../resources/game/map-gestures'

function map() {
  const camera = { x: -120, y: 40, zoom: 1 }
  const gestures = createMapGestures(camera)
  return { camera, gestures }
}

test('a pinch keeps terrain beneath the midpoint, pans with both fingers and never emits a tap', () => {
  const { camera, gestures: g } = map()
  g.start(5, { x: 50, y: 100 }, 'pan', 0)
  g.start(7, { x: 150, y: 100 }, 'pan', 0)
  g.move(5, { x: 20, y: 130 })
  g.move(7, { x: 220, y: 130 })
  expect(camera).toEqual({ x: -320, y: 10, zoom: 2 })
  expect(g.end(5, { x: 20, y: 130 })).toBeNull()
  g.move(7, { x: 235, y: 125 })
  expect(camera).toEqual({ x: -305, y: 5, zoom: 2 })
  expect(g.end(7, { x: 235, y: 125 })).toBeNull()
  expect(g.end(7, { x: 235, y: 125 })).toBeNull()
})

test('a second finger cancels selection and extra contacts cannot place a site after pinch or cancellation', () => {
  const { gestures: g } = map()
  const a = { x: 80, y: 75 }, b = { x: 180, y: 90 }
  g.start(1, a, 'select', 0)
  g.move(1, b)
  expect(g.band()).toEqual({ x0: 80, y0: 75, x1: 180, y1: 90 })
  g.start(2, b, 'select', 0)
  expect(g.band()).toBeNull()
  g.start(3, a, 'select', 0)
  expect(g.end(2, b)).toBeNull()
  expect(g.end(1, b)).toBeNull()
  expect(g.end(3, a)).toBeNull()
  g.start(4, a, 'pan', 0)
  g.cancel()
  expect(g.end(4, a)).toBeNull()
  g.start(6, a, 'pan', 0)
  expect(g.end(6, a)).toEqual({ button: 0 })
})

test('tap jitter, final displacement, box selection and mouse buttons are distinct', () => {
  const { camera, gestures: g } = map()
  const a = { x: 100, y: 100 }, b = { x: 120, y: 170 }
  g.start(1, a, 'pan', 2)
  expect(g.end(1, { x: 102, y: 101 })).toEqual({ button: 2 })
  g.start(2, a, 'select', 0)
  expect(g.end(2, b)).toEqual({ band: { x0: 100, y0: 100, x1: 120, y1: 170 } })
  g.start(3, a, 'pan', 0)
  g.move(3, b)
  expect(g.end(3, a)).toBeNull()
  expect(camera).toEqual({ x: -120, y: 40, zoom: 1 })
  g.start(4, a, 'pan', 0)
  expect(g.end(4, b)).toBeNull()
  expect(camera).toEqual({ x: -100, y: 110, zoom: 1 })
})

test('keyboard and wheel zoom stay anchored at the zoom limits', () => {
  const { camera } = map()
  const center = { x: 180, y: 200 }
  zoomAt(camera, center, 10)
  expect(camera).toEqual({ x: -720, y: -280, zoom: 3 })
  zoomAt(camera, center, 0.01)
  expect(camera).toEqual({ x: 30, y: 120, zoom: 0.5 })
})
