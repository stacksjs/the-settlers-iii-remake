import { expect, test } from 'bun:test'
import { audit, PUBLISHED_RULES, restore, save } from '@stacksjs/ts-game-engine/simulation'
import { embarkCandidates, pioneerMuster, pioneersAshore } from '@stacksjs/ts-game-engine/command/ferry'
import { suggestedPlot } from '@stacksjs/ts-game-engine/command/site-plan'
import { cargoForSite } from '../../resources/game/trade-planner'
import { colonyPort } from '../fixtures/colony'
import { conserved, order, until } from '../fixtures/engine'

function landing() {
  const { s, ferry, dock, cargo } = colonyPort()
  order(s, 'specialists', pioneerMuster(s, 1, ferry.id)!)
  for (let n = 0; n < 5; n++) order(s, 'call-carrier', { ship: ferry.id })
  until(s, () => ferry.passengers.length === 5 && embarkCandidates(s, 1, ferry, [], true).length === 1, 1000)
  const settlers = embarkCandidates(s, 1, ferry, [], true)
  order(s, 'embark-ship', { ship: ferry.id, settlers })
  order(s, 'move-ship', { ship: ferry.id, x: 54, y: 44 })
  until(s, () => ferry.next < 0 && !ferry.path.length, 600)
  order(s, 'disembark-ship', { ship: ferry.id })
  const p = pioneersAshore(s, 1)[0]!
  order(s, 'specialists', { profession: 'pioneer', count: 1, settler: p.id, x: p.x, y: p.y })
  const pioneer = s.state.settlers.get(p.id)!
  until(s, () => !pioneer.program && pioneer.next < 0, 3000, false)
  return { s, dock, cargo, pioneer, shore: { x: p.x, y: p.y } }
}

test('one site claim crosses the entire storage footprint through pioneer work and survives a save', () => {
  const { s, dock, cargo, pioneer, shore } = landing()
  try {
    const candidate = suggestedPlot(s, 1, pioneer.id, 'storage')
    expect(candidate).toBeTruthy()
    const plot = { building: 'storage', ...candidate! }
    expect(s.placement(1, plot.building, plot.x, plot.y)).toContain('territory')
    const ground = () => s.state.map.owner.filter(v => v === 1).length
    const before = ground()
    order(s, 'claim-site', { ...plot, settler: pioneer.id })
    expect(pioneer.program?.kind).toBe('claim-site')
    expect(ground()).toBe(before)
    const pack = cargoForSite(s, 'storage', true)
    expect(pack).toEqual([{ good: 'hammer', amount: 1 }, { good: 'shovel', amount: 1 }, { good: 'plank', amount: 2 }, { good: 'stone', amount: 2 }])
    order(s, 'sea-route', { ship: cargo.id, fromHarbor: dock.id, ...shore, orders: pack })
    until(s, () => ground() >= before + 8, 1400, false)
    const invalid = structuredClone(save(s))
    invalid.state.settlers.find(a => a.id === pioneer.id)!.plot!.x = -1
    expect(() => restore(invalid, PUBLISHED_RULES)).toThrow(/site is invalid/)
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      until(s, () => !pioneer.program && pioneer.next < 0, 7000, false)
      copy.advance(s.state.tick - copy.state.tick)
      expect(copy.checksum()).toBe(s.checksum())
      expect(s.placement(1, plot.building, plot.x, plot.y)).toBeNull()
      expect(ground()).toBeGreaterThan(before + 40)
      expect([...s.state.buildings.values()].some(b => b.x >= 55)).toBe(false)
      order(s, 'build', plot)
      expect(pioneer.plot).toBeUndefined()
      until(s, () => [...s.state.buildings.values()].some(b => b.x === plot.x && b.y === plot.y && b.phase === 'active'), 7000, false)
      // Once the crew works inland, idle mainland carriers are nearer to the
      // beach than the island carriers. Only the latter can collect these loads.
      for (const [building, tool, stone, plank] of [['woodcutter', 'axe', 2, 2], ['sawmill', 'saw', 4, 3]] as const) {
        until(s, () => !cargo.route, 2000, false)
        const supplies = cargoForSite(s, building, false)
        expect(supplies).toEqual([{ good: tool, amount: 1 }, { good: 'plank', amount: plank }, { good: 'stone', amount: stone }])
        order(s, 'sea-route', { ship: cargo.id, fromHarbor: dock.id, ...shore, orders: supplies })
        const next = suggestedPlot(s, 1, pioneer.id, building)
        expect(next).toBeTruthy()
        const site = { building, ...next! }
        order(s, 'claim-site', { ...site, settler: pioneer.id })
        until(s, () => !pioneer.program && pioneer.next < 0, 7000, false)
        order(s, 'build', site)
        until(s, () => [...s.state.buildings.values()].some(b => b.type === building && b.phase === 'active' && b.x >= 55), 6000, false)
      }
      until(s, () => !!s.state.ledger[1]!.produced.plank, 4000, false)
      expect(s.state.ledger[1]!.produced.log).toBeGreaterThan(0)
      expect(s.state.ledger[1]!.consumed.log).toBeGreaterThan(0)
      expect(audit(s.context)).toEqual([])
      expect(conserved(s)).toBe(true)
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('an invalid site cannot dispatch a settler and cancellation preserves exactly the land earned', () => {
  const { s, pioneer, cargo } = landing()
  try {
    const plan = { building: 'storage', x: 61, y: 42, settler: pioneer.id }
    for (const fields of [{ settler: cargo.id }, { x: 95 }, { building: 'castle' }, { x: 79 }, { y: -1 }])
      expect(() => order(s, 'claim-site', { ...plan, ...fields })).toThrow()
    order(s, 'claim-site', plan)
    s.advance(300)
    expect(() => order(s, 'claim-site', plan)).toThrow()
    order(s, 'cancel-claim', { settler: pioneer.id })
    const earned = s.state.map.owner.slice()
    s.advance(800)
    expect(pioneer.program).toBeNull()
    expect(pioneer.plot).toBeUndefined()
    expect(s.state.map.owner).toEqual(earned)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})
