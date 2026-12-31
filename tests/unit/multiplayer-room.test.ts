import { afterEach, expect, test } from 'bun:test'
import { suggestedSite } from '../../resources/game/controller'
import { SeatReader } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import { findBuildingSite } from '@stacksjs/ts-game-engine/simulation'
import type { Turn } from '../../app/Multiplayer/Room'
import { MAX_ORDERS_PER_TURN, Room, RoomError, sessionFromSnapshot, TURN_TICKS } from '../../app/Multiplayer/Room'
import { Rooms } from '../../app/Multiplayer/Rooms'

const host = { id: 1, name: 'West' }, guest = { id: 2, name: 'East' }
const registries: Rooms[] = []
const started = (): Room => {
  const room = new Room('ABCDE', host, 11)
  room.join(guest)
  room.start(host.id)
  return room
}
afterEach(() => { for (const registry of registries.splice(0)) registry.dispose() })

const siteFor = (room: Room, player: number, type: string) => {
  const mirror = sessionFromSnapshot(room.snapshot().envelope)
  const castle = [...mirror.state.buildings.values()].find(b => b.owner === player && b.type === 'castle')!
  const site = findBuildingSite(mirror, player, type, { x: castle.x, y: castle.y })
  mirror.dispose()
  return site!
}

test('both opening suggestions in a new duel produce a full pile of logs and replace the construction stone', () => {
  const room = new Room('ABCDE', host, 0)
  try {
    room.join(guest)
    room.start(host.id)
    expect(room.describe().seed).toBe(0)
    for (const type of ['woodcutter', 'stonecutter']) {
      for (const seat of room.seats) {
        const copy = new SeatReader(seat.player).open(room.snapshotFor(seat.userId).envelope)
        try {
          const castle = [...copy.state.buildings.values()].find(b => b.type === 'castle')!
          const site = suggestedSite(copy, seat.player, type, castle)
          expect(site).toBeTruthy()
          room.submit(seat.userId, 'build', { building: type, ...site })
        }
        finally { copy.dispose() }
      }
      room.step()
    }
    const game = sessionFromSnapshot(room.snapshot().envelope)
    try {
      expect(game.identity.content.id).toBe('duel-128-v2')
      expect(game.state.results.filter(r => r.ok)).toHaveLength(4)
      game.advance(3000)
      for (const seat of room.seats) {
        const { goods } = game.view(seat.player)
        expect(goods.log).toBeGreaterThanOrEqual(16)
        expect(goods.stone).toBeGreaterThanOrEqual(26)
      }
    }
    finally { game.dispose() }
  }
  finally { room.close() }
})

test('the server can replay every full turn from a trusted snapshot', () => {
  const room = started()
  const mirror = sessionFromSnapshot(room.snapshot().envelope)
  const west = siteFor(room, 1, 'woodcutter'), east = siteFor(room, 2, 'woodcutter')
  const turns: Turn[] = []
  room.submit(host.id, 'build', { building: 'woodcutter', x: west.x, y: west.y })
  room.submit(guest.id, 'build', { building: 'woodcutter', x: east.x, y: east.y })
  for (let i = 0; i < 40; i++) turns.push(room.step())
  const orders = turns.flatMap(turn => turn.commands)
  expect(orders.map(command => command.player).sort()).toEqual([1, 2])
  for (const turn of turns) {
    expect(mirror.state.tick).toBe(turn.from)
    for (const command of turn.commands) expect(mirror.enqueue(command)).toBeNull()
    mirror.advance(turn.ticks)
    expect(mirror.checksum()).toBe(turn.checksum)
  }
  expect([...mirror.state.buildings.values()].filter(b => b.type === 'woodcutter').map(b => b.owner).sort()).toEqual([1, 2])
  mirror.dispose(); room.close()
})

test('whose order it is comes from the seat and never from the request', () => {
  const room = started()
  const east = siteFor(room, 2, 'woodcutter')
  room.submit(guest.id, 'build', { building: 'woodcutter', x: east.x, y: east.y, player: 1, tick: 99999, seq: 7, type: 'demolish' })
  const turn = room.step()
  expect(turn.commands).toHaveLength(1)
  expect(turn.commands[0]).toMatchObject({ player: 2, type: 'build', seq: 0, tick: turn.from })
  room.close()
})

test('the engine refuses an order on the other player’s ground on every copy of the world, with the same reason', () => {
  const room = started()
  const mirror = sessionFromSnapshot(room.snapshot().envelope)
  const west = siteFor(room, 1, 'woodcutter')
  room.submit(guest.id, 'build', { building: 'woodcutter', x: west.x, y: west.y })
  const turn = room.step()
  // Replaying the server log reproduces the refusal.
  expect(turn.commands).toHaveLength(1)
  for (const command of turn.commands) expect(mirror.enqueue(command)).toBeNull()
  mirror.advance(turn.ticks)
  expect(mirror.checksum()).toBe(turn.checksum)
  const result = mirror.state.results.find(entry => entry.player === 2 && entry.seq === 0)
  expect(result?.ok).toBe(false)
  expect(result?.reason).toBeTruthy()
  expect([...mirror.state.buildings.values()].some(b => b.type === 'woodcutter')).toBe(false)
  mirror.dispose(); room.close()
})

test('only seated players order, only the host starts, and a full or running room takes nobody new', () => {
  const room = new Room('ABCDE', host, 11)
  expect(() => room.start(host.id)).toThrow('second player')
  room.join(guest)
  expect(room.join(guest).player).toBe(2)
  expect(() => room.join({ id: 3, name: 'Late' })).toThrow('full')
  expect(() => room.start(guest.id)).toThrow('Only the host')
  expect(() => room.submit(host.id, 'build', {})).toThrow('not running')
  room.start(host.id)
  expect(() => room.submit(99, 'build', {})).toThrow('not in this match')
  expect(() => room.submit(host.id, 'Build Now!', {})).toThrow('not valid')
  expect(() => room.submit(host.id, 'build', { blob: 'x'.repeat(4000) })).toThrow('too large')
  try { room.join({ id: 4, name: 'Later' }) } catch (error) { expect((error as RoomError).status).toBe(409) }
  room.close()
})

test('one player cannot flood a turn', () => {
  const room = started()
  for (let i = 0; i < MAX_ORDERS_PER_TURN; i++) room.submit(host.id, 'settings', { settings: {} })
  expect(() => room.submit(host.id, 'settings', { settings: {} })).toThrow('Too many')
  room.submit(guest.id, 'settings', { settings: {} })
  room.step()
  room.submit(host.id, 'settings', { settings: {} })
  room.close()
})

test('turns are numbered in a row and a client that missed some can fetch them or is told to take a snapshot', () => {
  const room = started()
  for (let i = 0; i < 5; i++) room.step()
  expect(room.turnsSince(2)!.map(turn => turn.n)).toEqual([3, 4, 5])
  expect(room.turnsSince(5)).toEqual([])
  for (let i = 0; i < 300; i++) room.step()
  expect(room.turnsSince(2)).toBeNull()
  expect(room.snapshot().turn).toBe(305)
  expect(room.snapshot().tick).toBe(305 * TURN_TICKS)
  room.close()
})

test('the registry publishes the lobby, the start and every turn on the match’s channel, and stops its clock when told to', async () => {
  const seen: { code: string, event: string }[] = []
  const registry = new Rooms((code, event) => { seen.push({ code, event }) })
  registries.push(registry)
  const room = registry.create(host, 5)
  expect(room.code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/)
  registry.join(room.code.toLowerCase(), guest)
  registry.start(room.code, host.id)
  await Bun.sleep(700)
  registry.dispose()
  const events = seen.map(entry => entry.event)
  expect(events.slice(0, 2)).toEqual(['lobby', 'start'])
  expect(events.filter(event => event === 'turn').length).toBeGreaterThanOrEqual(2)
  const after = seen.length
  await Bun.sleep(400)
  expect(seen.length).toBe(after)
  expect(() => registry.get('NOPE1')).toThrow('No match has that code')
})

test('a host who opens a second lobby replaces the first, so abandoned codes do not pile up', () => {
  const registry = new Rooms(() => {})
  registries.push(registry)
  const first = registry.create(host, 1), second = registry.create(host, 2)
  expect(registry.size).toBe(1)
  expect(() => registry.get(first.code)).toThrow('No match')
  expect(registry.get(second.code)).toBe(second)
})

test('a client on other game rules refuses the snapshot with a clear reason instead of playing a different game', () => {
  const room = started()
  const envelope = structuredClone(room.snapshot().envelope) as { rules: { version: string } }
  envelope.rules.version = 'other-rules'
  expect(() => sessionFromSnapshot(envelope)).toThrow('which this build does not provide')
  room.close()
})

test('when one side loses its last castle the match ends, the other seat has won, and the room stops taking turns', () => {
  const room = started()
  const mirror = sessionFromSnapshot(room.snapshot().envelope)
  const castle = [...mirror.state.buildings.values()].find(b => b.owner === 2 && b.type === 'castle')!
  mirror.dispose()
  room.submit(guest.id, 'demolish', { building: castle.id })
  let turns = 0
  while (room.status === 'running' && turns++ < 40) room.step()
  expect(room.status).toBe('over')
  expect(room.outcomeOf(1)).toBe('won')
  expect(room.outcomeOf(2)).toBe('lost')
  expect(() => room.step()).toThrow('not running')
  expect(() => room.submit(host.id, 'settings', { settings: {} })).toThrow('not running')
  expect(room.describe().outcome).toEqual({ 1: 'won', 2: 'lost' })
  room.close()
})

test('a guest who leaves the lobby frees the seat, and a host who leaves closes the match for everyone', () => {
  const seen: string[] = []
  const registry = new Rooms((_code, event) => { seen.push(event) })
  registries.push(registry)
  const room = registry.create(host, 9)
  registry.join(room.code, guest)
  registry.leave(room.code, guest.id)
  expect(room.seats).toHaveLength(1)
  registry.join(room.code, { id: 3, name: 'Third' })
  expect(room.seats.map(seat => seat.name)).toEqual(['West', 'Third'])
  registry.leave(room.code, host.id)
  expect(seen).toEqual(['lobby', 'lobby', 'lobby', 'closed'])
  expect(() => registry.get(room.code)).toThrow('No match')
})

test('the server and clients agree on a changed site order and reject a rival changing it back', () => {
  const room = started()
  const mirror = sessionFromSnapshot(room.snapshot().envelope)
  const sync = () => {
    const turn = room.step()
    for (const command of turn.commands) expect(mirror.enqueue(command)).toBeNull()
    mirror.advance(turn.ticks)
    expect(mirror.checksum()).toBe(turn.checksum)
  }
  try {
    for (const building of ['woodcutter', 'sawmill']) {
      const { x, y } = siteFor(room, 1, building)
      room.submit(host.id, 'build', { building, x, y })
      sync()
    }
    const buildings = [...mirror.state.buildings.values()].filter(b => b.owner === 1)
    const hut = buildings.find(b => b.type === 'woodcutter')!, mill = buildings.find(b => b.type === 'sawmill')!
    expect(hut.order).toBeLessThan(mill.order)
    room.submit(host.id, 'prioritize-site', { building: mill.id })
    sync()
    expect(mill.order).toBeLessThan(hut.order)
    room.submit(guest.id, 'prioritize-site', { building: hut.id })
    sync()
    expect(mirror.state.results.find(entry => entry.player === 2 && entry.seq === 0)?.ok).toBe(false)
    expect(mill.order).toBeLessThan(hut.order)
  }
  finally { mirror.dispose(); room.close() }
})

test('a failing simulation tick marks the room over and publishes over with status over', () => {
  const events: { event: string, status?: string }[] = []
  const registry = new Rooms((_code, event, data) => {
    events.push({ event, status: (data as { status?: string } | undefined)?.status })
  })
  registries.push(registry)
  const room = registry.create(host, 9)
  registry.join(room.code, guest)
  registry.start(room.code, host.id)
  const originalStep = room.step.bind(room)
  room.step = () => { throw new Error('Simulated tick failure') }
  try {
    expect(registry.tick(room)).toBeNull()
    expect(room.status).toBe('over')
    expect(events.some(e => e.event === 'error')).toBe(true)
    expect(events.some(e => e.event === 'over' && e.status === 'over')).toBe(true)
    expect(() => room.submit(host.id, 'settings', {})).toThrow('not running')
  }
  finally { room.step = originalStep }
})

test('starting a match clears any stale lobby disconnect state and reaping clears idle rooms cleanly', () => {
  const registry = new Rooms(() => {})
  registries.push(registry)
  const room = registry.create(host, 9)
  registry.join(room.code, guest)
  registry.disconnect(room.code, guest.id)
  registry.start(room.code, host.id)
  expect(room.describe().seats.every(seat => seat.connected)).toBe(true)
  room.touched = Date.now() - 7 * 60 * 60_000
  registry.reap()
  expect(registry.size).toBe(0)
})

test('hosts can add and remove AI bot seats for co-op or skirmish, bots act during server turns, and network saves preserve AI seats', () => {
  const room = new Room('COOP1', host, 42, { maxPlayers: 4, template: 'continent', size: 'small' })
  try {
    room.join(guest, { civilization: 'egyptian', team: 1 })
    // Non-host cannot add or remove AI players.
    expect(() => room.addBot(guest.id, { civilization: 'asian', team: 2, difficulty: 'normal' })).toThrow('Only the host')
    const bot1 = room.addBot(host.id, { civilization: 'asian', team: 2, difficulty: 'hard' })
    const bot2 = room.addBot(host.id, { civilization: 'amazon', team: 2, difficulty: 'easy' })
    expect(bot1.player).toBe(3)
    expect(bot1.bot).toEqual({ difficulty: 'hard' })
    expect(bot2.player).toBe(4)
    expect(room.describe().seats.map(s => ({ p: s.player, team: s.team, bot: s.bot }))).toEqual([
      { p: 1, team: 1, bot: null },
      { p: 2, team: 1, bot: null },
      { p: 3, team: 2, bot: { difficulty: 'hard' } },
      { p: 4, team: 2, bot: { difficulty: 'easy' } },
    ])
    expect(() => room.addBot(host.id, { civilization: 'roman', team: 2 })).toThrow('full')
    expect(() => room.removeBot(guest.id, 4)).toThrow('Only the host')
    room.removeBot(host.id, 4)
    expect(room.seats).toHaveLength(3)
    room.addBot(host.id, { civilization: 'amazon', team: 2, difficulty: 'normal' })

    room.start(host.id)
    expect(room.describe().setup.kind).toBe('skirmish')
    // Run enough turns for the deterministic AI players to start building.
    for (let i = 0; i < 40; i++) room.step()
    const snap = sessionFromSnapshot(room.snapshot().envelope)
    const botBuildings = [...snap.state.buildings.values()].filter(b => (b.owner === 3 || b.owner === 4) && b.type !== 'castle')
    snap.dispose()
    expect(botBuildings.length).toBeGreaterThan(0)

    // Sealed network save + restore must preserve bot seats and keep advancing turns cleanly.
    const saved = room.networkSave()
    const restored = Room.fromNetworkSave(saved)
    try {
      expect(restored.describe().seats.filter(s => s.bot !== null)).toHaveLength(2)
      const nextTurn = restored.step()
      expect(nextTurn.n).toBe(room.turn + 1)
    }
    finally { restored.close() }
  }
  finally { room.close() }
})

test('Rooms.tick publishes turn frames only to human seats and skips AI bot seats', () => {
  const turnSeats: number[] = []
  const registry = new Rooms((_code, event, _data, _team, seat) => {
    if (event === 'turn' && seat !== undefined) turnSeats.push(seat)
  })
  registries.push(registry)
  const room = registry.create(host, 42, { maxPlayers: 4 })
  registry.addBot(room.code, host.id, { civilization: 'egyptian', team: 2, difficulty: 'normal' })
  registry.start(room.code, host.id)
  registry.tick(room)
  expect(turnSeats).toContain(1)
  expect(turnSeats).not.toContain(2)
})
