import { expect, test } from 'bun:test'
import { Room, RoomError, sessionFromSnapshot } from '../../app/Multiplayer/Room'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { GOLD_ENGINEERING, ROMAN_ENGINEERING, rulesIdentity } from '@stacksjs/ts-game-engine/simulation'
import { relation } from '@stacksjs/ts-game-engine/simulation/diplomacy'

const host = { id: 51, name: 'Birch' }
const guest = { id: 72, name: 'Maple' }
const third = { id: 23, name: 'Oak' }
const fourth = { id: 30, name: 'Ash' }

test('the classic duel still needs two sides and a guest can change their own seat before play', () => {
  const events: string[] = []
  const rooms = new Rooms((code, event) => events.push(event))
  try {
    const room = rooms.create(host, 42)
    rooms.join(room.code, guest, { team: 1 })
    expect(room.describe().setup.kind).toBe('duel')
    expect(room.describe().startProblem).toContain('opposing')
    expect(() => rooms.start(room.code, host.id)).toThrow('opposing')
    expect(() => rooms.updateSeat(room.code, third.id, { team: 2 })).toThrow(RoomError)
    rooms.updateSeat(room.code, guest.id, { team: 2, civilization: 'egyptian' })
    expect(events).toEqual(['lobby', 'lobby'])
    expect(room.describe().rules).toEqual(rulesIdentity(GOLD_ENGINEERING))
    expect(room.describe().setup.kind).toBe('skirmish')
    expect(room.join(guest).civilization).toBe('egyptian')
    rooms.updateSeat(room.code, guest.id, { civilization: 'roman' })
    expect(room.describe().startProblem).toBeNull()
    expect(room.describe().rules).toEqual(rulesIdentity(ROMAN_ENGINEERING))
    rooms.start(room.code, host.id)
    expect(room.describe().setup.kind).toBe('duel')
    expect(() => rooms.updateSeat(room.code, guest.id, { team: 1 })).toThrow('started')
  }
  finally { rooms.dispose() }
})

test('a four-player skirmish preserves the chosen forces, teams, rules and seed through restore', () => {
  const room = new Room('PLAYS', host, 0, { maxPlayers: 4, template: 'riverlands', size: 'medium', victory: 'territory', resources: 'low', army: 'patrol' })
  room.join(guest, { civilization: 'egyptian' })
  room.join(third, { civilization: 'asian' })
  room.leave(guest.id)
  room.join(fourth, { civilization: 'amazon' })
  expect(room.seats.map(s => s.team)).toEqual([1, 3, 2])
  room.updateSeat(third.id, { team: 2 })
  room.join(guest, { team: 1, civilization: 'egyptian' })
  const lobby = room.describe()
  expect(lobby.setup).toEqual({ kind: 'skirmish', template: 'riverlands', size: 'medium', resources: 'low', army: 'patrol', victory: 'territory' })
  expect(lobby.seed).toBe(0)
  expect(lobby.seats.map(s => s.team)).toEqual([1, 2, 2, 1])
  room.start(host.id)
  const game = sessionFromSnapshot(room.snapshot().envelope)
  const resumed = Room.fromNetworkSave(room.networkSave())
  try {
    expect(game.identity.rules).toEqual(lobby.rules)
    expect(game.state.mission?.definition.id).toBe('skirmish-territory-0')
    expect(game.state.map.width).toBe(128)
    expect(relation(game.state, 1, 4)).toBe('ally')
    expect(relation(game.state, 1, 2)).toBe('war')
    for (const seat of lobby.seats)
      expect([...game.state.settlers.values()].filter(s => s.owner === seat.player && s.soldier)).toHaveLength(7)
    expect(resumed.describe()).toEqual(room.describe())
    const prior = room.networkSave()
    delete prior.setup
    delete prior.maxPlayers
    const legacy = Room.fromNetworkSave(prior)
    try {
      expect(legacy.describe().setup.kind).toBe('restored')
      expect(legacy.negotiatedRules).toEqual(lobby.rules)
      expect(legacy.snapshot()).toEqual(room.snapshot())
    }
    finally { legacy.close() }
    prior.seats[1]!.userId = host.id
    expect(() => Room.fromNetworkSave(prior)).toThrow(RoomError)
    prior.seats[1]!.userId = third.id
    prior.seats[1]!.civilization = 'roman'
    expect(() => Room.fromNetworkSave(prior)).toThrow('roster')
    expect(resumed.step().checksum).toEqual(room.step().checksum)
  }
  finally { game.dispose(); resumed.close(); room.close() }
})

test('invalid setup never replaces a waiting room, mutates a seat or bypasses a requested rules version', () => {
  const rooms = new Rooms(() => {})
  try {
    const digest = rulesIdentity(ROMAN_ENGINEERING).digest
    const room = rooms.create(host, 1, { rulesDigest: digest })
    expect(() => rooms.create(host, -1)).toThrow(RoomError)
    expect(() => rooms.create(host, 7, { army: 'swarm' as 'patrol' })).toThrow(RoomError)
    expect(rooms.get(room.code)).toBe(room)
    expect(() => room.join(guest, { civilization: 'asian' })).toThrow('rules')
    expect(() => room.join(guest, { team: 5 })).toThrow(RoomError)
    room.join(guest)
    const before = room.describe()
    expect(() => room.updateSeat(guest.id, { civilization: 'amazon' })).toThrow('rules')
    expect(() => room.updateSeat(guest.id, { team: 0 })).toThrow(RoomError)
    expect(room.describe()).toEqual(before)
  }
  finally { rooms.dispose() }
})
