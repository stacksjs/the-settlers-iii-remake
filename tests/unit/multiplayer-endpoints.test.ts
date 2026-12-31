import { describe, expect, test } from 'bun:test'
import { RoomError } from '../../app/Multiplayer/Room'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { ROMAN_ENGINEERING, rulesIdentity } from '@stacksjs/ts-game-engine/simulation'

describe('multiplayer content negotiation, multi-faction lobbies, disconnect/reconnect clocks, and network save registry (S3-093..S3-096)', () => {
  test('negotiates rules digests on create/join and rejects mismatched clients with 409', () => {
    const events: { code: string, event: string }[] = []
    const registry = new Rooms((code, event) => { events.push({ code, event }) })
    const validDigest = rulesIdentity(ROMAN_ENGINEERING).digest

    // Mismatched host rules digest is refused immediately.
    expect(() => registry.create({ id: 1, name: 'Host' }, 7, { rulesDigest: '0000bad' })).toThrow(RoomError)

    const room = registry.create({ id: 1, name: 'Host' }, 7, { rulesDigest: validDigest })
    expect(room.negotiatedRules.digest).toBe(validDigest)

    // Mismatched guest rules digest is refused with 409.
    expect(() => registry.join(room.code, { id: 2, name: 'Guest' }, { rulesDigest: 'wrong-digest' })).toThrow(RoomError)
    expect(room.seats.length).toBe(1)

    // Matching digest joins cleanly.
    registry.join(room.code, { id: 2, name: 'Guest' }, { rulesDigest: validDigest })
    expect(room.seats.length).toBe(2)
    registry.dispose()
  })

  test('runs a 4-player multi-faction skirmish lobby, pauses/resumes timers on disconnect/reconnect, and restores saved matches', () => {
    const events: string[] = []
    const registry = new Rooms((_code, event) => { events.push(event) })
    const room = registry.create({ id: 1, name: 'Rome' }, 42, { maxPlayers: 4, template: 'continent', size: 'small', civilization: 'roman', team: 1 })
    registry.join(room.code, { id: 2, name: 'Egypt' }, { civilization: 'egyptian', team: 2 })
    registry.join(room.code, { id: 3, name: 'Asia' }, { civilization: 'asian', team: 1 })
    registry.join(room.code, { id: 4, name: 'Amazon' }, { civilization: 'amazon', team: 2 })

    expect(room.describe().seats.length).toBe(4)
    expect(room.describe().maxPlayers).toBe(4)

    registry.start(room.code, 1)
    const t1 = registry.tick(room)!
    expect(t1.n).toBe(1)

    // Disconnect player 2 -> room pauses & publishes 'paused'.
    registry.disconnect(room.code, 2)
    expect(room.status).toBe('paused')
    expect(events).toContain('paused')

    // Reconnect player 2 from turn 0 -> resumes & serves incremental turn 1.
    const rec = registry.reconnect(room.code, 2, 0)
    expect(room.status).toBe('running')
    expect(rec.payload.mode).toBe('turns')
    if (rec.payload.mode === 'turns') expect(rec.payload.turns.map(t => t.n)).toEqual([1])
    expect(events).toContain('resumed')

    // Fog-filtered view for player 1 excludes player 2's castle.
    const view1 = room.viewFor(1)
    expect(view1.player).toBe(1)
    expect(view1.buildings.some(b => b.owner === 2)).toBe(false)

    // Export authoritative network save, tear down registry, and restore into a fresh registry.
    const saved = registry.networkSave(room.code, 1)
    registry.dispose()

    const freshRegistry = new Rooms()
    // Non-seated user cannot restore someone else's match.
    expect(() => freshRegistry.restoreMatch({ id: 999, name: 'Intruder' }, saved)).toThrow(RoomError)

    const restored = freshRegistry.restoreMatch({ id: 1, name: 'Rome' }, JSON.parse(JSON.stringify(saved)))
    expect(restored.code).toBe(room.code)
    expect(restored.turn).toBe(1)
    expect(restored.seats.length).toBe(4)
    const t2 = freshRegistry.tick(restored)!
    expect(t2.n).toBe(2)

    freshRegistry.dispose()
  })
})
