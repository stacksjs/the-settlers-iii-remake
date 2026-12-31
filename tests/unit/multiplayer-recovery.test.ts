import { SeatReader } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import { describe, expect, test } from 'bun:test'
import { Room, RoomError, sessionFromSnapshot } from '../../app/Multiplayer/Room'

describe('multiplayer disconnect/pause, reconnect catch-up, fog views, and network saves (S3-093..S3-096)', () => {
  test('pauses on disconnect, catches up reconnecting client via turn log or stale snapshot, and keeps checksum parity', () => {
    const room = new Room('MATCH-01', { id: 101, name: 'Host' }, 7)
    room.join({ id: 202, name: 'Guest' })
    room.start(101)

    // Keep a server-side replay for determinism and an independent seat reader for delivery.
    const initialSnap = room.snapshot()
    const client1 = sessionFromSnapshot(initialSnap.envelope)
    const reader = new SeatReader(2)
    reader.open(room.snapshotFor(202).envelope).dispose()

    // Submit a legal diplomacy order and advance 3 turns.
    room.submit(101, 'diplomacy', { target: 2, status: 'peace' })
    const t1 = room.step()
    reader.open(room.turnFor(202)).dispose()
    const t2 = room.step()
    room.turnFor(202)
    const t3 = room.step()
    room.turnFor(202)

    // A trusted replay still reaches the complete authoritative checksum.
    for (const turn of [t1, t2, t3]) {
      for (const cmd of turn.commands) client1.enqueue(cmd)
      client1.advance(turn.ticks)
      expect(client1.checksum()).toBe(turn.checksum)
    }

    // Client 2 disconnects at turn 1 (during active match) -> room pauses cleanly.
    room.markDisconnected(202)
    expect(room.status).toBe('paused')
    expect(() => room.step()).toThrow(RoomError)

    // Client 2 reconnects with lastSeenTurn = 1 -> room resumes and sends incremental catch-up turns [2, 3].
    const catchup = room.reconnect(202, 1)
    expect(room.status).toBe('running')
    expect(catchup.mode).toBe('turns')
    if (catchup.mode === 'turns') {
      expect(catchup.turns.map(t => t.n)).toEqual([2, 3])
      for (const frame of catchup.turns) {
        const copy = reader.open(frame)
        if (frame.n === 3) expect(copy.view(2)).toEqual(room.viewFor(202))
        copy.dispose()
      }
    }

    // Stale client requesting turn -1 gets a fresh seat snapshot.
    const stale = room.reconnect(202, -1)
    expect(stale.mode).toBe('snapshot')

    // Fog-filtered views strictly separate players' sight.
    const view1 = room.viewFor(101)
    const view2 = room.viewFor(202)
    expect(view1.player).toBe(1)
    expect(view2.player).toBe(2)
    expect(view1.buildings.some(b => b.owner === 2)).toBe(false)
    expect(view2.buildings.some(b => b.owner === 1)).toBe(false)
    expect(() => room.viewFor(999)).toThrow(RoomError)

    room.close()
    client1.dispose()
  })

  test('networkSave and Room.fromNetworkSave restore an active match with identical turn, checksum, and deterministic continuation', () => {
    const original = new Room('SAVE-42', { id: 10, name: 'Alice' }, 11)
    original.join({ id: 20, name: 'Bob' })
    original.start(10)
    original.submit(10, 'diplomacy', { target: 2, status: 'ally' })
    original.step()
    original.step()

    const saved = original.networkSave()
    const restored = Room.fromNetworkSave(JSON.parse(JSON.stringify(saved)))

    expect(restored.code).toBe('SAVE-42')
    expect(restored.turn).toBe(original.turn)
    expect(restored.tick).toBe(original.tick)
    expect(restored.seats).toEqual(original.seats)

    // Both rooms execute the exact same next turn -> identical checksums.
    const nextA = original.step()
    const nextB = restored.step()
    expect(nextB.checksum).toBe(nextA.checksum)

    // Reject malformed network save cleanly.
    expect(() => Room.fromNetworkSave({ version: 99 })).toThrow(RoomError)
    expect(() => Room.fromNetworkSave({ version: 1, code: 'X', seed: 1, turn: 0, seats: [], envelope: {} })).toThrow(RoomError)

    original.close()
    restored.close()
  })
})
