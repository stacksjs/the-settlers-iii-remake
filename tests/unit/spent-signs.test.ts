import type { Session } from '../../resources/game/engine'
import type { RulesProfile } from '../../resources/game/engine/rules'
import { expect, test } from 'bun:test'
import { createSession } from '../../resources/game/engine'
import { PUBLISHED_RULES } from '../../resources/game/engine/catalog'
import { area } from '../../resources/game/engine/geometry'
import { anchors, landscape, order, place, rules, until } from '../fixtures/engine'

/** A coal mine dug to exhaustion, with the player's survey signs standing on every tile of its deposit. */
function dugOut(profile: RulesProfile): { s: Session, tiles: number[] } {
  const s = createSession({ rules: profile, seed: 1, map: landscape(), players: [{ name: 'Rome', civilization: 'roman', start: anchors.castle, goods: { plank: 30, stone: 30, bread: 8, pickaxe: 2, hammer: 3, shovel: 2 } }] })
  order(s, 'settings', { settings: { stored: ['coal'] } })
  const b = s.state.buildings.get(place(s, 'coal-mine', anchors.mountain))!
  const coal = s.context.goodIndex.get('coal')!
  until(s, () => b.phase === 'active', 6000)
  const tiles = area(s.state.map, b, 2).filter(t => s.state.map.resource[t] === coal && s.state.map.resourceAmount[t]! > 0)
  for (const tile of tiles) s.state.players[0]!.signs.push({ tile, good: 'coal', amount: s.state.map.resourceAmount[tile]!, until: 1_000_000 })
  until(s, () => b.shortage === 'exhausted', 20_000)
  return { s, tiles }
}

test('a survey sign over ore the player\'s own mine has dug out reads empty (S3-045)', () => {
  const { s, tiles } = dugOut(rules)
  expect(tiles.length).toBeGreaterThan(0)
  const signs = s.view(1).signs.filter(sign => tiles.includes(sign.tile))
  expect(signs.length).toBe(tiles.length)
  expect(signs.every(sign => sign.amount === 0)).toBe(true)
}, 60_000)

test('the rules before 0.26.0 leave such a sign as it was written', () => {
  const before = PUBLISHED_RULES.find(profile => profile.id === 'roman-engineering' && profile.version === '0.25.0')!
  const { s, tiles } = dugOut(before)
  const signs = s.view(1).signs.filter(sign => tiles.includes(sign.tile))
  expect(signs.length).toBe(tiles.length)
  expect(signs.every(sign => sign.amount > 0)).toBe(true)
}, 60_000)
