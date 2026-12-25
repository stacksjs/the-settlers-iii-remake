import { afterEach, expect, test } from 'bun:test'
import { Room, roomOptions, seatOptions, sessionFromSnapshot } from '../../app/Multiplayer/Room'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { borderPostAt } from '../../resources/game/border-posts'
import { ROMAN_ENGINEERING, describeMap } from '../../resources/game/engine'
import { decodeTerrain } from '../../resources/game/watch-frame'

const rooms = new Rooms(() => {})
const host = { id: 101, name: 'Oak' }
const guest = { id: 202, name: 'Ash' }
const viewer = 303
afterEach(() => rooms.dispose())

test('watching needs explicit consent and never grants a seat or an action', () => {
  expect(() => roomOptions({ sharing: true })).toThrow('sharing')
  expect(() => seatOptions({ sharing: 'everyone' })).toThrow('sharing')
  const room = rooms.create(host, 11)
  const { code } = room
  rooms.join(code, guest)
  expect(() => room.watch(viewer, 1)).toThrow('disabled')
  rooms.updateSeat(code, host.id, { sharing: 'map' })
  expect(room.watch(viewer, 1).map).toBeNull()
  expect(() => room.watch(guest.id, 1)).toThrow('seated')
  expect(() => room.watch(viewer, 2)).toThrow('shared')
  rooms.updateSeat(code, guest.id, { sharing: 'map' })
  rooms.updateSeat(code, guest.id, { sharing: 'off' })
  rooms.start(code, host.id)
  expect(() => room.watch(viewer, 2)).toThrow('shared')
  expect(() => room.watch(viewer, 0)).toThrow('shared')
  expect(() => room.viewFor(viewer)).toThrow('not in')
  expect(() => rooms.readChat(code, viewer)).toThrow('not in')
  expect(() => rooms.postChat(code, viewer, 'all', 'Hello')).toThrow('not in')
  expect(() => rooms.networkSave(code, viewer)).toThrow('not in')
  expect(() => room.submit(viewer, 'settings', {})).toThrow('not in')
  expect(() => rooms.disconnect(code, viewer)).toThrow('not in')
  expect(() => rooms.reconnect(code, viewer)).toThrow('not in')
  expect(room.seats).toHaveLength(2)
  expect(room.status).toBe('running')
})

test('the observer sees only revealed terrain and painted objects for the selected player', () => {
  const room = rooms.create(host, 11, { sharing: 'map' })
  rooms.join(room.code, guest)
  rooms.start(room.code, host.id)
  rooms.postChat(room.code, guest.id, 'all', 'Private message')
  const before = room.networkSave()
  const frame = room.watch(viewer, 1)
  expect(frame.views.map(v => v.player)).toEqual([1])
  const rendered = frame.map!
  const world = sessionFromSnapshot(before.envelope)
  try {
    const { map, players } = world.state
    const decoded = decodeTerrain(rendered)
    expect(decoded.width).toBe(map.width)
    expect(decoded.height).toBe(map.height)
    expect(decoded.visible).toEqual(players[0]!.visible.slice())
    expect(decoded.explored).toEqual(players[0]!.explored.slice())
    expect(decoded.terrain.every((kind, t) => kind === (players[0]!.explored[t] ? map.terrain[t] : 0))).toBe(true)
    expect(decoded.elevation.every((h, t) => h === (players[0]!.explored[t] ? map.elevation[t] : 0))).toBe(true)
    expect(rendered.items.some(i => i.kind === 'building' && i.owner === 1)).toBe(true)
    expect(rendered.items.some(i => i.owner === 2)).toBe(false)
    const payload = JSON.stringify(frame)
    for (const key of ['userId', 'seed', 'envelope', 'inventory', 'commands', 'entity', 'Private message', 'pending', 'cargo', 'deposits'])
      expect(payload).not.toContain(key)
    expect(room.networkSave()).toEqual(before)
  }
  finally { world.dispose() }
})

test('a hidden change of ownership cannot create a border marker on a shared map', () => {
  const map = describeMap(ROMAN_ENGINEERING, { width: 16, height: 16, base: 'grass', features: [] })
  const sight = new Uint8Array(map.width * map.height).fill(1)
  const tile = 8 * map.width + 7
  map.owner.fill(1)
  map.owner[tile + 1] = 2
  sight[tile + 1] = 0
  expect(borderPostAt(map, ROMAN_ENGINEERING, tile, sight)).toBe(false)
  sight[tile + 1] = 1
  expect(borderPostAt(map, ROMAN_ENGINEERING, tile, sight)).toBe(true)
})

test('each shared view follows its player through pauses, turns and network restores', () => {
  const room = rooms.create(host, 11, { sharing: 'map' })
  const { code } = room
  rooms.join(code, guest)
  rooms.updateSeat(code, guest.id, { sharing: 'map' })
  rooms.start(code, host.id)
  const first = room.watch(viewer, 2)
  expect(first.views.map(v => v.player)).toEqual([1, 2])
  expect(first.map!.items.filter(i => i.kind === 'building').map(i => i.owner)).toEqual([2])
  rooms.disconnect(code, host.id)
  expect(room.watch(viewer, 2).status).toBe('paused')
  rooms.reconnect(code, host.id)
  rooms.tick(room)
  const current = room.watch(viewer, 2)
  expect(current.turn).toBeGreaterThan(first.turn)
  const saved = room.networkSave()
  const restored = Room.fromNetworkSave(saved)
  try { expect(restored.watch(viewer, 2)).toEqual(current) }
  finally { restored.close() }
  for (const seat of saved.seats) delete seat.sharing
  const legacy = Room.fromNetworkSave(saved)
  try { expect(() => legacy.watch(viewer, 1)).toThrow('disabled') }
  finally { legacy.close() }
})
