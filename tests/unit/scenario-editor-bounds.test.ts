import { expect, test } from 'bun:test'
import { createScenarioEditor, importScenario, MAX_START_GOODS, MAX_START_SETTLERS, validateScenarioDocument } from '../../resources/game/editor'
import { ROMAN_ENGINEERING } from '../../resources/game/engine'

const fresh = () => createScenarioEditor(ROMAN_ENGINEERING)
const codes = (doc: unknown): string[] => validateScenarioDocument(doc, ROMAN_ENGINEERING).issues.map(issue => issue.code)
const withPlayer = (change: (player: Record<string, unknown>) => void): unknown => {
  const doc = JSON.parse(fresh().exportScenario())
  change(doc.players[0])
  return doc
}

test('an imported scenario cannot ask for unbounded or unknown start settlers and goods', () => {
  expect(codes(JSON.parse(fresh().exportScenario()))).toEqual([])
  // Before the check, a count like this ran one loop turn per settler while the session was built.
  expect(codes(withPlayer((p) => { p.settlers = { carrier: 1e12 } }))).toContain('player-settlers')
  expect(codes(withPlayer((p) => { p.settlers = { carrier: MAX_START_SETTLERS, builder: 1 } }))).toContain('player-settlers')
  expect(codes(withPlayer((p) => { p.settlers = { carrier: MAX_START_SETTLERS } }))).toEqual([])
  for (const settlers of [{ dragon: 1 }, { carrier: -1 }, { carrier: 1.5 }, { carrier: '3' }, null, [], 'many'])
    expect(codes(withPlayer((p) => { p.settlers = settlers }))).toContain('player-settlers')
  expect(codes(withPlayer((p) => { p.goods = { plank: MAX_START_GOODS + 1 } }))).toContain('player-goods')
  for (const goods of [{ unobtainium: 1 }, { plank: -1 }, { plank: 0.5 }, null, []])
    expect(codes(withPlayer((p) => { p.goods = goods }))).toContain('player-goods')
  expect(() => importScenario(JSON.stringify(withPlayer((p) => { p.settlers = { carrier: 1e12 } })), ROMAN_ENGINEERING)).toThrow()
})

test('a scenario building becomes a real site, and one the rules refuse is reported', () => {
  const editor = fresh(), start = editor.doc.players[0]!.start
  editor.addBuilding(1, 'woodcutter', start.x + 10, start.y)
  const session = editor.compileToSession(3)
  const sites = [...session.state.buildings.values()].filter(b => b.type === 'woodcutter')
  expect(sites.map(b => [b.owner, b.phase === 'active'])).toEqual([[1, false]])
  expect(session.skipped).toEqual({})

  // The same building far outside the player's land is refused by placement and counted, not dropped unseen.
  const far = fresh(), other = far.doc.players[1]!.start
  far.addBuilding(1, 'woodcutter', other.x + 5, other.y + 3)
  const refused = far.compileToSession(3)
  expect([...refused.state.buildings.values()].some(b => b.type === 'woodcutter')).toBe(false)
  expect(refused.skipped).toEqual({ 'building woodcutter': 1 })
})
