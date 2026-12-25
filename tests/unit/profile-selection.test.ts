import { expect, test } from 'bun:test'
import { createReplayPlayer, PUBLISHED_RULES, record, restore, rulesFor, rulesIdentity, save, type RulesProfile } from '../../resources/game/engine'
import { indexProfiles, publishedVersion } from '../../resources/game/engine/profile-selection'
import { rules, session } from '../fixtures/engine'

test('save and replay selection ignore unrelated rules, preserve exact digest checks and isolate playback', () => {
  const s = session()
  const tape = record(s)
  tape.advance(3)
  const raw = save(s)
  let reads = 0
  const other: RulesProfile = { ...rules, version: 'unknown', get goods() { reads++; return rules.goods } }
  const copy = structuredClone(rules)
  const incompatible = structuredClone(rules)
  incompatible.buildings[0]!.vision++
  const available = [other, incompatible, copy]
  expect(() => restore(raw, [other, incompatible])).toThrow('does not provide')
  const loaded = restore(raw, available)
  expect(loaded.checksum()).toBe(s.checksum())
  expect(loaded.rules).toBe(copy)
  const player = createReplayPlayer(tape.replay(), available)
  copy.buildings[0]!.vision++
  expect(player.world().rules.buildings[0]!.vision).toBe(rules.buildings[0]!.vision)
  expect(player.advance(3).result?.ok).toBe(true)
  expect(reads).toBe(0)
  player.dispose()
  loaded.dispose()
  s.dispose()
})

test('opening a current settlement and replay does not expand the historical catalog', () => {
  const s = session()
  const identity = rulesIdentity(s.rules)
  const loads: string[] = []
  const first = PUBLISHED_RULES[0]!
  const catalog = indexProfiles([first, rules].map(profile => ({
    id: profile.id, version: profile.version, load() { loads.push(profile.version); return profile },
  })))
  expect(loads).toEqual([])
  const copy = restore(save(s), catalog)
  const player = createReplayPlayer(record(s).replay(), catalog)
  expect(rulesFor(identity)).toBe(s.rules)
  expect(rulesFor({ ...identity, digest: 'invalid' })).toBeNull()
  expect(copy.rules).toBe(s.rules)
  expect(loads).toEqual([rules.version])
  expect(publishedVersion(catalog, rules.id, 'missing')).toBeUndefined()
  expect(first.version).toBe('0.2.0')
  expect(publishedVersion(catalog, first.id, first.version)).toBe(first)
  expect([...catalog]).toEqual([first, rules])
  expect(loads).toEqual([rules.version, first.version])
  player.dispose()
  copy.dispose()
  s.dispose()
})

test('catalog entries must have unique, accurate version labels', () => {
  const entry = { id: rules.id, version: 'mislabeled', load: () => rules }
  expect(() => indexProfiles([entry, entry])).toThrow('Duplicate rules profile')
  const catalog = indexProfiles([entry])
  expect(() => publishedVersion(catalog, entry.id, entry.version)).toThrow('does not match')
})
