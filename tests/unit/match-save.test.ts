import { describe, expect, test } from 'bun:test'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { forgetMatchSave, keepMatchSave, keptMatchSave } from '../../resources/game/multiplayer'

/** A device's storage, with room for a limited number of characters. */
function shelf(room = Infinity) {
  const held = new Map<string, string>()
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => { if (value.length > room) throw new Error('QuotaExceededError'); held.set(key, value) },
    removeItem: (key: string) => { held.delete(key) },
  }
}
function running(registry: Rooms) {
  const room = registry.create({ id: 1, name: 'Host' }, 11)
  registry.join(room.code, { id: 2, name: 'Guest' })
  registry.start(room.code, 1)
  registry.tick(room)
  return room
}

describe('a match kept on the player\'s device (S3-095)', () => {
  test('the kept save is the server\'s sealed one, and a server that lost the match takes it back', async () => {
    const registry = new Rooms(() => {}), room = running(registry), device = shelf()
    const kept = await keepMatchSave(room.code, device, async code => JSON.parse(JSON.stringify(registry.networkSave(code, 2))))
    expect(kept).toEqual({ version: 1, code: room.code, turn: 1, sealed: expect.any(String) })
    expect(keptMatchSave(device)).toEqual(kept)
    // Nothing of the world is readable in what the device holds.
    expect([...device.held.values()].join('')).not.toContain('"seats"')
    const world = room.snapshot().envelope
    registry.dispose()

    const fresh = new Rooms(() => {})
    const restored = fresh.restoreMatch({ id: 2, name: 'Guest' }, keptMatchSave(device))
    expect([restored.code, restored.turn, restored.status]).toEqual([room.code, 1, 'running'])
    expect(restored.snapshot().envelope).toEqual(world)
    fresh.dispose()
  })

  test('a later save replaces the earlier one, and forgetting leaves nothing', async () => {
    const registry = new Rooms(() => {}), room = running(registry), device = shelf()
    const fetchSave = async (code: string) => registry.networkSave(code, 1)
    await keepMatchSave(room.code, device, fetchSave)
    registry.tick(room)
    expect((await keepMatchSave(room.code, device, fetchSave)).turn).toBe(2)
    expect(keptMatchSave(device)?.turn).toBe(2)
    expect(device.held.size).toBe(1)
    forgetMatchSave(device)
    expect(keptMatchSave(device)).toBeNull()
    expect(device.held.size).toBe(0)
    registry.dispose()
  })

  test('an answer that is not a sealed save is refused and the earlier save stays', async () => {
    const registry = new Rooms(() => {}), room = running(registry), device = shelf()
    const first = await keepMatchSave(room.code, device, async code => registry.networkSave(code, 1))
    for (const junk of [null, 7, 'save', [], {}, { version: 2, code: room.code, turn: 1, sealed: 'AAAA' }, { version: 1, code: 'abc', turn: 1, sealed: 'AAAA' }, { version: 1, code: room.code, turn: -1, sealed: 'AAAA' }, { version: 1, code: room.code, turn: 1.5, sealed: 'AAAA' }, { version: 1, code: room.code, turn: 1, sealed: '' }])
      await expect(keepMatchSave(room.code, device, async () => junk)).rejects.toThrow('The server did not send a save of this match.')
    await expect(keepMatchSave(room.code, device, async () => { throw new Error('You are not in this match.') })).rejects.toThrow('You are not in this match.')
    expect(keptMatchSave(device)).toEqual(first)
    registry.dispose()
  })

  test('a device with no room says so and keeps the earlier save', async () => {
    const registry = new Rooms(() => {}), room = running(registry)
    const save = registry.networkSave(room.code, 1), device = shelf(JSON.stringify(save).length)
    await keepMatchSave(room.code, device, async () => save)
    registry.tick(room)
    registry.tick(room)
    const bigger = { ...registry.networkSave(room.code, 1), sealed: `${save.sealed}AAAA` }
    await expect(keepMatchSave(room.code, device, async () => bigger)).rejects.toThrow('This device has no room to keep the match.')
    expect(keptMatchSave(device)).toEqual(save)
    registry.dispose()
  })

  test('unreadable storage is treated as no save', () => {
    for (const raw of ['', '{', 'null', '[]', '{"version":1}', JSON.stringify({ version: 1, code: 'ABCDE', turn: 3 })]) {
      const device = shelf()
      device.held.set('the-settlers-iii-remake:match-save', raw)
      expect(keptMatchSave(device)).toBeNull()
    }
    const broken = { getItem: () => { throw new Error('SecurityError') }, setItem: () => {}, removeItem: () => { throw new Error('SecurityError') } }
    expect(keptMatchSave(broken)).toBeNull()
    expect(() => forgetMatchSave(broken)).not.toThrow()
  })
})
