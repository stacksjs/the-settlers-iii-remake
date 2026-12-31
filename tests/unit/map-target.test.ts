import { expect, test } from 'bun:test'
import { adjustTarget, cameraShift, targetPanel } from '@stacksjs/ts-game-engine/input/map-target'
import { neighbours } from '@stacksjs/ts-game-engine/simulation/geometry'
import { ridgeSurvey } from '../fixtures/ridge'
import { createMapPlaces, parseCoordinates } from '@stacksjs/ts-game-engine/command/map-places'
import { createLocalGame, restartLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { newSession } from '../../resources/game/controller'

test('coordinate entry accepts whole tiles on a rectangular map, including zero', () => {
  const bounds = { width: 640, height: 320 }
  expect(parseCoordinates(bounds, ' 000 ', '319')).toEqual({ x: 0, y: 319 })
  expect(parseCoordinates(bounds, '639', '0')).toEqual({ x: 639, y: 0 })
  for (const value of ['', '  ', '1e2', '-1', '1.5', '0x10', '640', '2 3'])
    expect(parseCoordinates(bounds, value, '0')).toBeNull()
  expect(parseCoordinates(bounds, '23', '320')).toBeNull()
})

test('map places discard invalid entries, limit growth and allow renaming at capacity', () => {
  const places = createMapPlaces({ width: 64, height: 32 })
  const tile = { x: 0, y: 0 }
  places.restore([null, { ...tile, name: '  ' }, { ...tile, name: 1 }, { ...tile, name: 'x'.repeat(33) },
    { ...tile, x: 64, name: 'Island' }, { ...tile, name: 'a\nb' }, { ...tile, name: ' West ' }])
  expect(places.list()).toEqual([{ ...tile, name: 'West' }])
  for (let x = 1; x < 12; x++) expect(places.set({ x, y: 0 }, String(x))).toBe(true)
  expect(places.set({ x: 12, y: 0 }, 'More')).toBe(false)
  expect(places.set(tile, 'Harbor')).toBe(true)
  expect(places.list()[0]?.name).toBe('Harbor')
  expect(places.remove(tile)).toBe(true)
  expect(places.list()).toHaveLength(11)
})

test('places follow only their settlement, survive a retry and never change simulation state', async () => {
  const game = createLocalGame(newSession(43))
  const initial = game.session.checksum()
  const site = { x: 12, y: 20 }
  game.places.set(site, 'Old camp')
  await game.rememberOpening()
  game.places.remove(site)
  game.places.set({ x: 20, y: 3 }, 'Bridge')
  expect(game.session.checksum()).toBe(initial)
  game.advance(1)
  const loaded = restoreLocalGame(game.save())
  const retry = await restartLocalGame(loaded, new AbortController().signal)
  const other = createLocalGame(newSession(43))
  try {
    expect(other.places.list()).toEqual([])
    expect(retry.session.checksum()).toBe(initial)
    expect(loaded.places.list()).toEqual([{ x: 20, y: 3, name: 'Bridge' }])
    expect(retry.places.list()).toEqual(loaded.places.list())
  }
  finally { for (const g of [game, loaded, retry, other]) g.session.dispose() }
})

test('the six touch directions follow the map lattice and cannot wrap off an edge', () => {
  const size = { width: 96, height: 96 }
  for (const point of [{ x: 40, y: 31 }, { x: 0, y: 0 }, { x: 95, y: 18 }, { x: 0, y: 95 }]) {
    const moves = Array.from({ length: 6 }, (_, index) => adjustTarget(size, point, index))
    expect(moves.flatMap(p => p ? [p.y * 96 + p.x] : [])).toEqual(neighbours(size, point.y * 96 + point.x))
  }
  expect(adjustTarget(size, { x: 1, y: 3 }, 7)).toBeNull()
})

test('camera tracking leaves visible tiles alone and brings hidden tiles inside the map controls', () => {
  const bounds = { left: 250, top: 74, right: 1020, bottom: 600 }
  expect(cameraShift({ x: 640, y: 260 }, bounds)).toEqual({ x: 0, y: 0 })
  for (const point of [{ x: 0, y: -50 }, { x: 1028, y: 605 }]) {
    const move = cameraShift(point, bounds)
    expect(point.x + move.x).toBeWithin(270, 1001)
    expect(point.y + move.y).toBeWithin(94, 581)
  }
  expect(cameraShift({ x: 0, y: 99 }, { left: 2, top: 1, right: 12, bottom: 21 })).toEqual({ x: 7, y: -88 })
})

test('a site preview uses the selected tile and does not issue any construction or specialist order', () => {
  const { s, geo } = ridgeSurvey()
  const before = s.checksum()
  const tile = { x: 40, y: 40 }
  const blocked = targetPanel(s, 1, 'woodcutter', tile)
  expect(blocked.blocked).toBe(true)
  expect(blocked.hint).toBe('aim.occupied')
  expect(targetPanel(s, 1, 'woodcutter', { x: 78, y: 40 }).hint).toBe('aim.border')
  expect(targetPanel(s, 1, 'woodcutter', { x: 0, y: 0 }).blocked).toBe(true)
  expect(blocked.directions).toHaveLength(6)
  expect(targetPanel(s, 1, 'pioneer', tile).blocked).toBe(false)
  expect(targetPanel(s, 1, 'survey:' + geo.id, { x: 0, y: 0 }).directions.filter(d => d.disabled)).toHaveLength(3)
  expect(s.checksum()).toBe(before)
  s.dispose()
})
