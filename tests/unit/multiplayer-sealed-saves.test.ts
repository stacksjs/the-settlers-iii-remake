import { describe, expect, test } from 'bun:test'
import { Room, RoomError } from '../../app/Multiplayer/Room'
import { PAUSE_LIMIT_MS, Rooms } from '../../app/Multiplayer/Rooms'

const status = (run: () => unknown): number => {
  try { run() }
  catch (error) { return error instanceof RoomError ? error.status : -1 }
  return 0
}
const running = (registry: Rooms, seed = 11): Room => {
  const room = registry.create({ id: 1, name: 'Host' }, seed)
  registry.join(room.code, { id: 2, name: 'Guest' })
  registry.start(room.code, 1)
  registry.tick(room)
  return room
}

describe('network saves are the server\'s own', () => {
  test('a save leaves the server sealed and comes back as the same match', () => {
    const registry = new Rooms(() => {})
    const room = running(registry), checksum = room.snapshot().envelope
    const saved = registry.networkSave(room.code, 1)
    // Nothing of the world, the seats or the seed is readable in what the player holds.
    expect(Object.keys(saved).sort()).toEqual(['code', 'sealed', 'turn', 'version'])
    expect(JSON.stringify(saved)).not.toContain('"seats"')
    expect(JSON.stringify(saved)).not.toContain('"envelope"')
    registry.dispose()

    const fresh = new Rooms(() => {})
    const restored = fresh.restoreMatch({ id: 2, name: 'Guest' }, JSON.parse(JSON.stringify(saved)))
    expect([restored.code, restored.turn, restored.status]).toEqual([room.code, 1, 'running'])
    expect(restored.snapshot().envelope).toEqual(checksum)
    fresh.dispose()
  })

  test('a match a player wrote themselves is refused, however well formed', () => {
    const registry = new Rooms(() => {})
    const room = running(registry)
    // The plain envelope the room itself would accept: before sealing, uploading this made a forged match authoritative.
    const forged = room.networkSave()
    forged.seats[1] = { ...forged.seats[1]!, userId: 999, name: 'Intruder' }
    registry.dispose()

    const fresh = new Rooms(() => {})
    expect(status(() => fresh.restoreMatch({ id: 999, name: 'Intruder' }, forged))).toBe(422)
    expect(status(() => fresh.restoreMatch({ id: 999, name: 'Intruder' }, { version: 1, code: forged.code, turn: 1, sealed: Buffer.from(JSON.stringify(forged)).toString('base64') }))).toBe(422)
    for (const junk of [null, 7, [], {}, { version: 1 }, { version: 1, sealed: '' }, { version: 1, sealed: 'not base64!' }, { version: 2, sealed: 'AAAA' }, { version: 1, sealed: 'A'.repeat(64) }])
      expect(status(() => fresh.restoreMatch({ id: 1, name: 'Host' }, junk))).toBe(422)
    expect(status(() => fresh.get(forged.code))).toBe(404)
    fresh.dispose()
  })

  test('one altered byte of a sealed save is refused', () => {
    const registry = new Rooms(() => {})
    const saved = registry.networkSave(running(registry).code, 1)
    registry.dispose()
    const bytes = Buffer.from(saved.sealed, 'base64')
    for (const at of [0, 12, bytes.length >> 1, bytes.length - 1]) {
      const altered = Buffer.from(bytes)
      altered[at]! ^= 1
      expect(status(() => new Rooms(() => {}).restoreMatch({ id: 1, name: 'Host' }, { ...saved, sealed: altered.toString('base64') }))).toBe(422)
    }
  })

  test('a save cannot replace a match the server still holds, and only its players may restore it', () => {
    const registry = new Rooms(() => {})
    const room = running(registry)
    const saved = registry.networkSave(room.code, 1)
    registry.tick(room)
    expect(status(() => registry.restoreMatch({ id: 1, name: 'Host' }, saved))).toBe(409)
    // The live match is untouched: still the same room, one turn ahead of the save.
    expect(registry.get(room.code)).toBe(room)
    expect(room.turn).toBe(2)
    registry.dispose()
    expect(status(() => new Rooms(() => {}).restoreMatch({ id: 3, name: 'Stranger' }, saved))).toBe(403)
  })
})

describe('a pause has a limit', () => {
  test('a player who leaves pauses the match, and it goes on without them when the limit runs out', () => {
    const events: string[] = []
    const registry = new Rooms((_code, event) => { events.push(event) })
    const room = running(registry)
    registry.disconnect(room.code, 2)
    expect(room.status).toBe('paused')
    expect(status(() => room.step())).toBe(409)
    expect(PAUSE_LIMIT_MS).toBeGreaterThan(0)

    expect(registry.expirePause(room.code)).toBe(true)
    expect(room.status).toBe('running')
    expect(events.slice(-2)).toEqual(['paused', 'resumed'])
    expect(registry.tick(room)!.n).toBe(2)
    // Nothing left to expire, and the player who was away can still come back to their seat.
    expect(registry.expirePause(room.code)).toBe(false)
    expect(registry.reconnect(room.code, 2, 1).payload.mode).toBe('turns')
    expect(room.status).toBe('running')
    registry.dispose()
  })

  test('coming back before the limit resumes at once and leaves no limit behind', () => {
    const registry = new Rooms(() => {})
    const room = running(registry)
    registry.disconnect(room.code, 2)
    registry.reconnect(room.code, 2, 1)
    expect(room.status).toBe('running')
    expect(registry.expirePause(room.code)).toBe(false)
    registry.dispose()
  })
})

describe('when a match is over', () => {
  const withOutcomes = (outcomes: Record<number, 'playing' | 'won' | 'lost'>, teams: number[]): Room => {
    const registry = new Rooms(() => {})
    const room = registry.create({ id: 1, name: 'A' }, 5, { maxPlayers: 4 })
    for (const id of [2, 3, 4]) registry.join(room.code, { id, name: `P${id}` })
    room.seats.forEach((seat, i) => { seat.team = teams[i]! })
    room.outcomeOf = (player: number) => outcomes[player] ?? 'playing'
    return room
  }
  test('one defeat does not end a match other teams still contest', () => {
    expect(withOutcomes({ 2: 'lost' }, [1, 2, 3, 4]).decided()).toBe(false)
    expect(withOutcomes({ 2: 'lost' }, [1, 1, 2, 2]).decided()).toBe(false)
    expect(withOutcomes({ 3: 'lost' }, [1, 1, 2, 2]).decided()).toBe(false)
  })
  test('it ends when one team is left, or as soon as somebody has won', () => {
    expect(withOutcomes({ 3: 'lost', 4: 'lost' }, [1, 1, 2, 2]).decided()).toBe(true)
    expect(withOutcomes({ 2: 'lost', 3: 'lost', 4: 'lost' }, [1, 2, 3, 4]).decided()).toBe(true)
    expect(withOutcomes({ 1: 'won' }, [1, 2, 3, 4]).decided()).toBe(true)
  })
})
