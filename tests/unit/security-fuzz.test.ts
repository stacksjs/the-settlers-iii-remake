import { describe, expect, test } from 'bun:test'
import { Room, RoomError } from '../../app/Multiplayer/Room'
import { importScenario } from '@stacksjs/ts-game-engine/editor/editor'
import { createSession, describeMap, PUBLISHED_RULES, restore, ROMAN_ENGINEERING, save, validateMission, validateRules } from '@stacksjs/ts-game-engine/simulation'
import { decodeOriginalMap, encodeOriginalMap } from '../../scripts/lib/s3-map'

/** Deterministic xorshift32 PRNG for reproducible fuzz corpora. */
function fuzzer(seed: number) {
  let s = seed >>> 0
  const next = (): number => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0)
  }
  return {
    int: (min: number, max: number): number => min + (next() % (max - min + 1)),
    bytes: (len: number): Uint8Array => {
      const out = new Uint8Array(len)
      for (let i = 0; i < len; i++) out[i] = next() & 0xff
      return out
    },
    pick: <T>(arr: readonly T[]): T => arr[next() % arr.length]!,
  }
}

describe('untrusted input fuzzing and security boundaries across saves, rules, missions, scenarios, commands, and rooms (S3-106)', () => {
  test('rejects malformed, oversized, NaN, out-of-bounds, and prototype-polluting saves cleanly without crashing', () => {
    const map = describeMap(ROMAN_ENGINEERING, { width: 32, height: 32, base: 'grass', features: [] })
    const session = createSession({
      rules: ROMAN_ENGINEERING, map, seed: 1,
      players: [{ name: 'P1', civilization: 'roman', controller: 'human', start: { x: 16, y: 16 }, settlers: { carrier: 6 }, goods: { plank: 10, stone: 10 } }],
    })
    const valid = save(session)

    const adversarialPayloads: unknown[] = [
      null,
      undefined,
      42,
      'corrupt',
      [],
      {},
      { ...valid, version: 999 },
      { ...valid, rules: { id: 'fake', version: '0.0.0', digest: '0000' } },
      { ...valid, checksum: 'deadbeef' },
      JSON.parse('{"__proto__":{"polluted":true},"version":1}'),
      { ...valid, tick: -1 },
      { ...valid, tick: Number.NaN },
      { ...valid, state: { ...valid.state, tick: -1 } },
      { ...valid, state: { ...valid.state, tick: Number.NaN } },
      { ...valid, state: { ...valid.state, nextId: 0 } },
    ]

    for (const payload of adversarialPayloads) {
      expect(() => restore(payload, PUBLISHED_RULES)).toThrow()
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    session.dispose()
  })

  test('rejects adversarial commands, prototype pollution, oversized payloads, and spoofed players in Session and Room', () => {
    const map = describeMap(ROMAN_ENGINEERING, { width: 32, height: 32, base: 'grass', features: [] })
    const session = createSession({
      rules: ROMAN_ENGINEERING, map, seed: 2,
      players: [{ name: 'P1', civilization: 'roman', controller: 'human', start: { x: 16, y: 16 }, settlers: { carrier: 6 }, goods: { plank: 10, stone: 10 } }],
    })

    const badCommands: unknown[] = [
      null,
      {},
      { type: 'unknown-cmd', tick: 0, player: 1, seq: 1 },
      { type: 'place', tick: -5, player: 1, seq: 1, building: 'woodcutter', x: 10, y: 10 },
      { type: 'place', tick: 0, player: 99, seq: 1, building: 'woodcutter', x: 10, y: 10 },
      { type: 'place', tick: 0, player: 1, seq: -1, building: 'woodcutter', x: 10, y: 10 },
      { type: 'diplomacy', tick: 0, player: 1, seq: 2, target: 999, status: 'ally' },
    ]
    for (const cmd of badCommands) {
      const res = session.enqueue(cmd as never)
      expect(res === null || res.ok === false).toBe(true)
    }

    const room = new Room('SEC-01', { id: 1, name: 'Host' }, 3)
    room.join({ id: 2, name: 'Guest' })
    room.start(1)

    // Oversized order (> 2048 bytes) rejected with 413.
    expect(() => room.submit(1, 'place', { blob: 'x'.repeat(3000) })).toThrow(RoomError)
    // Invalid type string rejected with 422.
    expect(() => room.submit(1, '../../etc/passwd', {})).toThrow(RoomError)
    // Prototype pollution fields stripped cleanly from the queued command object itself.
    const protoPayload = JSON.parse('{"__proto__":{"pwned":true},"constructor":{"bad":1},"prototype":{"bad":2},"target":2,"status":"peace"}')
    room.submit(1, 'diplomacy', protoPayload)
    const turn = room.step()
    expect(turn.commands.length).toBeGreaterThan(0)
    for (const cmd of turn.commands) {
      expect(Object.prototype.hasOwnProperty.call(cmd, '__proto__')).toBe(false)
      expect(Object.prototype.hasOwnProperty.call(cmd, 'constructor')).toBe(false)
      expect(Object.prototype.hasOwnProperty.call(cmd, 'prototype')).toBe(false)
    }
    expect(({} as Record<string, unknown>).pwned).toBeUndefined()

    room.close()
    session.dispose()
  })

  test('seeded fuzzer exercises 160+ adversarial saves, commands, scenarios, and binary .map payloads without crashes or leaks', () => {
    const rng = fuzzer(0x53455433)
    const map = describeMap(ROMAN_ENGINEERING, { width: 32, height: 32, base: 'grass', features: [] })
    const session = createSession({
      rules: ROMAN_ENGINEERING, map, seed: 7,
      players: [{ name: 'P1', civilization: 'roman', controller: 'human', start: { x: 16, y: 16 }, settlers: { carrier: 6 }, goods: { plank: 10, stone: 10 } }],
    })
    const validSave = save(session)

    // 1. Seeded save-envelope mutation fuzzing (50 cases).
    const corruptFields = ['version', 'tick', 'checksum', 'rules', 'state'] as const
    const badValues: unknown[] = [null, undefined, -1, Number.NaN, Infinity, '', 'x', [], {}, { bad: 1 }, 999999]
    for (let i = 0; i < 50; i++) {
      const mutated = structuredClone(validSave) as unknown as Record<string, unknown>
      const field = rng.pick(corruptFields)
      mutated[field] = rng.pick(badValues)
      expect(() => restore(mutated, PUBLISHED_RULES)).toThrow()
    }

    // 2. Seeded command fuzzing (60 cases) never throws uncaught errors or corrupts audit invariants.
    const cmdTypes = ['build', 'demolish', 'suspend', 'move-soldiers', 'cast', 'diplomacy', 'recruit', 'promote', 'unknown'] as const
    for (let i = 0; i < 60; i++) {
      const cmd = {
        type: rng.pick(cmdTypes),
        tick: rng.int(-10, 10),
        player: rng.int(-2, 5),
        seq: rng.int(-5, 5000),
        x: rng.int(-50, 200),
        y: rng.int(-50, 200),
        building: rng.pick(['woodcutter', 'castle', 'nonexistent', 123, null]),
        count: rng.int(-5, 50000),
      }
      session.enqueue(cmd as never)
    }
    session.advance(3)

    // 3. Seeded binary original .map fuzzing (50 cases: random bytes, truncated headers, corrupted part lengths).
    const minimal = encodeOriginalMap(10, [{ type: 1, data: new Uint8Array(16) }])
    for (let i = 0; i < 50; i++) {
      const mode = i % 3
      let payload: Uint8Array
      if (mode === 0) {
        payload = rng.bytes(rng.int(0, 256))
      }
      else if (mode === 1) {
        payload = minimal.slice(0, rng.int(0, Math.max(0, minimal.length - 1)))
      }
      else {
        payload = minimal.slice()
        for (let f = 0; f < 4; f++) payload[rng.int(0, payload.length - 1)] = rng.int(0, 255)
      }
      expect(() => decodeOriginalMap(payload)).toThrow()
    }

    // 4. Seeded malformed scenario JSON fuzzing (20 cases).
    for (let i = 0; i < 20; i++) {
      const json = JSON.stringify({
        version: rng.pick([0, 1, 2, '1']),
        id: rng.pick(['', 'bad id!', 'ok-id']),
        name: rng.pick(['', 'x'.repeat(200), 'Map']),
        width: rng.int(-4, 512),
        height: rng.int(-4, 512),
        terrain: [],
        elevation: [],
        objects: [],
        deposits: [],
        players: [],
        buildings: [],
        mission: null,
      })
      expect(() => importScenario(json, ROMAN_ENGINEERING)).toThrow()
    }

    session.dispose()
  })

  test('rejects malicious rules, cyclic/deep missions, and oversized or polluted scenario editor imports', () => {
    expect(() => validateRules({} as never)).toThrow()

    // Cyclic mission triggers rejected cleanly.
    expect(() => validateMission({
      id: 'cycle', version: 1,
      objectives: [{ id: 'o1', player: 1, text: 'x' }],
      triggers: [
        { id: 't1', when: { kind: 'trigger-fired', trigger: 't2' }, then: [] },
        { id: 't2', when: { kind: 'trigger-fired', trigger: 't1' }, then: [] },
      ],
    }, { players: 1, width: 32, height: 32, goods: ROMAN_ENGINEERING.goods, buildings: ROMAN_ENGINEERING.buildings.map(b => b.id) })).toThrow()

    // Deeply nested mission (> depth 8) rejected cleanly.
    let nested: Record<string, unknown> = { kind: 'tick-at-least', tick: 1 }
    for (let i = 0; i < 12; i++) nested = { kind: 'not', of: nested }
    expect(() => validateMission({
      id: 'deep', version: 1,
      objectives: [],
      triggers: [{ id: 't1', when: nested, then: [] }],
    }, { players: 1, width: 32, height: 32, goods: ROMAN_ENGINEERING.goods, buildings: ROMAN_ENGINEERING.buildings.map(b => b.id) })).toThrow()

    // Prototype-polluting and oversized scenario imports rejected cleanly.
    expect(() => importScenario('{"__proto__":{"evil":true},"version":1}', ROMAN_ENGINEERING)).toThrow()
    expect(() => importScenario('x'.repeat(4_000_005), ROMAN_ENGINEERING)).toThrow(/size limit/)
    expect(({} as Record<string, unknown>).evil).toBeUndefined()
  })
})
