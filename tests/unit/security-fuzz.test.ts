import { describe, expect, test } from 'bun:test'
import { Room, RoomError } from '../../app/Multiplayer/Room'
import { importScenario } from '../../resources/game/editor'
import { createSession, describeMap, PUBLISHED_RULES, restore, ROMAN_ENGINEERING, save, validateMission, validateRules } from '../../resources/game/engine'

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
    // Prototype pollution fields stripped cleanly and never pollute Object.prototype.
    const protoPayload = JSON.parse('{"__proto__":{"pwned":true},"target":2,"status":"peace"}')
    room.submit(1, 'diplomacy', protoPayload)
    room.step()
    expect(({} as Record<string, unknown>).pwned).toBeUndefined()

    room.close()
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
