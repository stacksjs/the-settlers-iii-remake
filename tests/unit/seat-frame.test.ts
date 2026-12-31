import { afterEach, expect, test } from 'bun:test'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { Room, sessionFromSnapshot } from '../../app/Multiplayer/Room'
import { SeatReader, type SeatPacket } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import { playerSlotsForContent } from '@stacksjs/ts-game-engine/rendering/player-colors'
import { snapshot } from '../../resources/game/controller'
import { scene } from '@stacksjs/ts-game-engine/rendering/scene'

const host = { id: 111, name: 'West' }, guest = { id: 222, name: 'East' }
const turns: { data: SeatPacket, team?: number, seat?: number }[] = []
const rooms = new Rooms((code, event, data, team, seat) => {
  if (event === 'turn') turns.push({ data: data as SeatPacket, seat, team })
})
function play() {
  const room = rooms.create(host, 11)
  rooms.join(room.code, guest)
  rooms.start(room.code, host.id)
  return room
}
afterEach(() => { rooms.dispose(); turns.length = 0 })

test('initial seat snapshots and live turns never carry a concealed settlement, deposits or opposing orders', () => {
  const room = play()
  const reader = new SeatReader(1)
  const first = room.snapshotFor(host.id)
  const mirror = reader.open(first.envelope)
  expect(() => room.snapshotFor(999)).toThrow('not in')
  expect(() => new SeatReader(2).open(first.envelope)).toThrow()
  expect(playerSlotsForContent(mirror.identity.content, 2, [])).toEqual([0, 1])
  expect(() => mirror.advance(1)).toThrow()
  expect(() => mirror.view(2)).toThrow()
  const own = mirror.state.players[0]!
  expect(mirror.state.map.terrain.every((value, tile) => own.explored[tile] || value === 0)).toBe(true)
  expect(mirror.state.map.resourceAmount.some(Boolean)).toBe(false)
  expect(mirror.state.players[1]!.visible.some(Boolean)).toBe(false)
  expect([...mirror.state.buildings.values()].map(b => b.owner)).toEqual([1])
  expect(scene(mirror, { player: 1 }).some(item => item.owner === 2)).toBe(false)
  expect(mirror.view(1).population).toBeGreaterThan(30)
  mirror.dispose()
  room.submit(guest.id, 'settings', { settings: { carrierRatio: 43 }, privateNote: 'East-only' })
  rooms.tick(room)
  expect(turns.map(t => t.seat)).toEqual([1, 2])
  expect(turns.every(t => t.team === undefined)).toBe(true)
  const turn = turns[0]!.data
  const after = reader.open(turn)
  expect(after.state.tick).toBe(room.tick)
  const panel = snapshot(after, null, '', 1)
  expect(panel.workforce?.minimum).toBe(Math.ceil(after.view(1).population * panel.carrierRatio / 100))
  expect(panel.carrierRatio).not.toBe(43)
  const east = new SeatReader(2).open(room.snapshotFor(guest.id).envelope)
  const other = snapshot(east, null, '', 1, null, false, true, 0, 2)
  expect(other.workforce?.minimum).toBe(Math.ceil(east.view(2).population * 0.43))
  east.dispose()
  expect(after.state.results).toEqual([])
  expect(after.view(1).goods).toEqual(room.viewFor(host.id).goods)
  expect(JSON.stringify([turn, first])).not.toContain('East-only')
  for (const key of ['commands', 'resourceAmount', 'seed:', 'pending', 'random', 'ledger', 'cooldowns'])
    expect(JSON.stringify([first, turn])).not.toContain(key)
  after.dispose()
})

test('a geologist follows only the owning seat through live turns and reconnection', () => {
  const room = play()
  const west = new SeatReader(1), east = new SeatReader(2)
  west.open(room.snapshotFor(host.id).envelope).dispose()
  east.open(room.snapshotFor(guest.id).envelope).dispose()
  room.submit(host.id, 'specialists', { profession: 'geologist', x: 48, y: 66, count: 1 })
  rooms.tick(room)
  const first = west.open(turns[0]!.data)
  const [surveyor] = snapshot(first, null, '', 1).geologists
  expect(surveyor?.target).toEqual({ x: 48, y: 66 })
  first.dispose()
  east.open(turns[1]!.data).dispose()

  const settler = surveyor!.id
  room.submit(host.id, 'geologist', { settler, action: 'survey', x: 49, y: 66 })
  room.submit(guest.id, 'geologist', { settler, action: 'recall' })
  rooms.tick(room)
  const next = west.open(turns[2]!.data)
  const other = east.open(turns[3]!.data)
  const team = snapshot(next, null, '', 1).geologists
  expect(team).toHaveLength(1)
  expect(team[0]?.id).toBe(settler)
  expect(team[0]?.target).toEqual({ x: 49, y: 66 })
  expect(other.state.results.at(-1)?.ok).toBe(false)
  expect(snapshot(other, null, '', 1, null, false, true, 0, 2).geologists).toEqual([])
  const resumed = new SeatReader(1).open(room.snapshotFor(host.id).envelope)
  expect(snapshot(resumed, null, '', 1).geologists).toEqual(team)
  resumed.dispose()
  next.dispose()
  other.dispose()
})

test('only the ordering seat sees its smithy queue, including after conflicting edits and reconnection', () => {
  const room = play()
  const west = new SeatReader(1), east = new SeatReader(2)
  west.open(room.snapshotFor(host.id).envelope).dispose()
  east.open(room.snapshotFor(guest.id).envelope).dispose()
  room.submit(host.id, 'urgent-tool', { tool: 'bow', count: 2 })
  room.submit(host.id, 'urgent-tool', { tool: 'pickaxe' })
  room.submit(guest.id, 'urgent-tool', { tool: 'hammer' })
  rooms.tick(room)
  const before = west.open(turns[0]!.data)
  const expected = snapshot(before, null, '', 1).forge.orders.map(o => o.good)
  expect(expected).toEqual(['bow', 'bow', 'pickaxe'])
  before.dispose()
  const other = east.open(turns[1]!.data)
  expect(snapshot(other, null, '', 1, null, false, true, 0, 2).forge.orders.map(o => o.good)).toEqual(['hammer'])
  expect(other.state.players[0]!.settings.urgentTools).toEqual([])
  other.dispose()
  room.submit(host.id, 'change-craft', { action: 'first', index: 2, expected })
  room.submit(host.id, 'change-craft', { action: 'cancel', index: 0, expected })
  rooms.tick(room)
  const after = west.open(turns[2]!.data)
  expect(after.state.results.at(-1)).toMatchObject({ type: 'change-craft', ok: false })
  expect(after.state.players[0]!.settings.urgentTools).toEqual(['pickaxe', 'bow', 'bow'])
  after.dispose()
  const restored = new SeatReader(1).open(room.snapshotFor(host.id).envelope)
  expect(snapshot(restored, null, '', 1).forge.orders.map(o => o.good)).toEqual(['pickaxe', 'bow', 'bow'])
  restored.dispose()
})

test('a seat verifies deltas, rejects corruption and gaps and recovers from both recent and stale turns', () => {
  const room = play()
  const reader = new SeatReader(2)
  reader.open(room.snapshotFor(guest.id).envelope).dispose()
  for (let i = 0; i < 3; i++) rooms.tick(room)
  const first = turns[1]!.data
  expect(first.base).toBe(0)
  expect(first.parts.land).toBeUndefined()
  expect(() => reader.open({ ...first, checksum: 'bad' })).toThrow()
  expect(() => reader.open(turns[3]!.data)).toThrow()
  reader.open(first).dispose()
  const answer = rooms.reconnect(room.code, guest.id, 1).payload
  expect(answer.mode).toBe('turns')
  if (answer.mode !== 'turns') throw new Error('Expected recent frames')
  for (const frame of answer.turns) {
    const copy = reader.open(frame)
    expect([...copy.state.buildings.values()].every(b => b.owner === 2)).toBe(true)
    copy.dispose()
  }
  for (let i = 0; i < 15; i++) rooms.tick(room)
  const stale = rooms.reconnect(room.code, guest.id, 1).payload
  if (stale.mode !== 'snapshot') throw new Error('Expected a fresh seat snapshot')
  const copy = reader.open(stale.snapshot.envelope)
  expect(copy.state.tick).toBe(room.tick)
  expect(copy.view(2).population).toBe(room.viewFor(guest.id).population)
  expect(copy.state.buildings.size).toBe(1)
  copy.dispose()
})

test('an ally shares sight but keeps decisions private, and lost sight leaves only memories', () => {
  const room = new Room('ABCDE', host, 9167253, { maxPlayers: 4, template: 'riverlands', victory: 'territory' })
  try {
    room.join(guest, { team: 1, civilization: 'egyptian' })
    room.join({ id: 333, name: 'North' }, { team: 2, civilization: 'asian' })
    room.join({ id: 444, name: 'South' }, { team: 2, civilization: 'amazon' })
    room.start(host.id)
    room.submit(guest.id, 'settings', { settings: { carrierRatio: 43 } })
    room.submit(guest.id, 'diplomacy', { target: 3, status: 'peace' })
    room.step()
    const reader = new SeatReader(1)
    const first = room.snapshotFor(host.id).envelope
    const copy = reader.open(first)
    const server = sessionFromSnapshot(room.snapshot().envelope)
    try {
      expect(server.state.diplomacyOffers?.['2>3']).toBe('peace')
      expect(server.state.players[1]!.settings.carrierRatio).toBe(43)
      expect(copy.state.diplomacyOffers?.['2>3']).toBeUndefined()
      expect(copy.state.players[1]!.settings.carrierRatio).not.toBe(43)
      expect(copy.state.results).toEqual([])
      expect([...copy.state.jobs.values()].every(j => j.owner === 1)).toBe(true)
      const allies = [...copy.state.settlers.values()].filter(s => s.owner === 2)
      expect(allies.length).toBeGreaterThan(0)
      expect(allies.every(s => !s.program && !s.path.length && !s.workplace)).toBe(true)
      expect(copy.state.players[0]!.visible).toEqual(server.state.players[0]!.visible)
      expect(copy.view(1).goods).toEqual(server.view(1).goods)
      expect(copy.state.map.owner.filter(o => o === 1).length).toBe(server.state.map.owner.filter(o => o === 1).length)
      expect(JSON.stringify(first)).not.toContain('9167253')
    }
    finally { server.dispose(); copy.dispose() }
    // Advance to the next sight refresh at tick 10, then break the alliance.
    room.step()
    reader.open(room.turnFor(host.id)).dispose()
    room.submit(guest.id, 'diplomacy', { target: 1, status: 'war' })
    room.step()
    const after = reader.open(room.turnFor(host.id))
    try {
      expect([...after.state.settlers.values()].some(s => s.owner === 2)).toBe(false)
      expect([...after.state.buildings.values()].some(b => b.owner === 2)).toBe(false)
      expect(after.state.players[0]!.memory?.buildings.some(b => b.owner === 2)).toBe(true)
    }
    finally { after.dispose() }
  }
  finally { room.close() }
})

test('drawing bridges visible steps, keeps shadows aligned and never replays a vanished body', () => {
  const room = play()
  const reader = new SeatReader(1)
  const before = reader.open(room.snapshotFor(host.id).envelope)
  room.step()
  const current = reader.open(room.turnFor(host.id))
  try {
    const person = [...current.state.settlers.values()].find(s => !s.inside && s.aboard === undefined)!
    const prior = before.state.settlers.get(person.id)!
    const { x, y } = person
    const walk = { action: 'walking', x, y, stepTicks: 10, next: y * current.state.map.width + x + 1 }
    Object.assign(prior, walk, { step: 1 })
    Object.assign(person, walk, { step: 6 })
    const pose = (s: typeof current, fraction?: number, reduceMotion = false) =>
      scene(s, { player: 1, reduceMotion, motion: fraction === undefined ? undefined : { previous: before.state, fraction } })
        .filter(i => i.entity === person.id && (i.kind === 'settler' || i.kind === 'shadow'))
    const start = pose(before).at(-1)!, end = pose(current).at(-1)!
    const [shadow, body] = pose(current, 0.5)
    expect(start.view.x).not.toBe(end.view.x)
    expect(body!.view.x).toBeCloseTo((start.view.x + end.view.x) / 2)
    expect(body!.view).toEqual(shadow!.view)
    expect(pose(current, 0.5, true).at(-1)!.view).toEqual(end.view)
    current.state.settlers.delete(person.id)
    expect(pose(current, 0.5)).toEqual([])
  }
  finally { current.dispose(); before.dispose() }
})

test('automatic landscapes keep the seed private across the lobby and restoration', () => {
  const room = rooms.create(host)
  expect(room.describe().seed).toBeNull()
  rooms.join(room.code, guest)
  rooms.start(room.code, host.id)
  const copy = Room.fromNetworkSave(room.networkSave())
  try { expect(copy.describe().seed).toBeNull() }
  finally { copy.close() }
})

test('allied teams share sight immediately on the turn-zero opening snapshot', () => {
  const room = new Room('ALLY0', host, 42, { maxPlayers: 4, template: 'continent', size: 'small' })
  try {
    room.join(guest, { team: 1, civilization: 'egyptian' })
    room.join({ id: 333, name: 'North' }, { team: 2, civilization: 'asian' })
    room.join({ id: 444, name: 'South' }, { team: 2, civilization: 'amazon' })
    room.start(host.id)
    const snap = new SeatReader(1).open(room.snapshotFor(host.id).envelope)
    try {
      expect([...snap.state.buildings.values()].some(b => b.owner === 2)).toBe(true)
      expect([...snap.state.buildings.values()].some(b => b.owner === 3 || b.owner === 4)).toBe(false)
    }
    finally { snap.dispose() }
  }
  finally { room.close() }
})
