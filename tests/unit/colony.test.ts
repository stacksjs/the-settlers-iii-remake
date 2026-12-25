import { expect, test } from 'bun:test'
import { audit, PUBLISHED_RULES, restore, save } from '../../resources/game/engine'
import { sinkShip } from '../../resources/game/engine/naval'
import { embarkCandidates, pioneerMuster, pioneersAshore, seats } from '../../resources/game/ferry'
import { colonyPort } from '../fixtures/colony'
import { conserved, order, place, until } from '../fixtures/engine'

function waitingFerry() {
  const port = colonyPort()
  const { s, ferry } = port
  order(s, 'move-ship', { ship: ferry.id, x: 43, y: ferry.y })
  until(s, () => ferry.x === 43, 200)
  return port
}

test('a carrier walks to the ferry, boards only on arrival and survives a mid-walk checkpoint', () => {
  const { s, ferry } = waitingFerry()
  try {
    order(s, 'call-carrier', { ship: ferry.id })
    const walker = [...s.state.settlers.values()].find(p => p.program?.kind === 'boarding')!
    expect(walker.next).toBeGreaterThanOrEqual(0)
    expect(ferry.passengers).toHaveLength(0)
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      until(s, () => ferry.passengers.length === 1, 600)
      copy.advance(s.state.tick - copy.state.tick)
      expect(copy.checksum()).toBe(s.checksum())
      expect(ferry.passengers).toEqual([walker.id])
      expect(walker.aboard).toBe(ferry.id)
      expect(audit(copy.context)).toEqual([])
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('cancelling, sailing and losing a ferry release the walkers on land without losing people', () => {
  for (const event of ['cancel', 'sail', 'sink']) {
    const { s, ferry, cargo } = waitingFerry()
    try {
      const population = s.view(1).population
      expect(() => order(s, 'call-carrier', { ship: cargo.id })).toThrow()
      order(s, 'call-carrier', { ship: ferry.id })
      order(s, 'call-carrier', { ship: ferry.id })
      if (event === 'sink') sinkShip(s.context, ferry)
      else if (event === 'sail') {
        order(s, 'move-ship', { ship: ferry.id, x: 54, y: 45 })
        expect(() => order(s, 'call-carrier', { ship: ferry.id })).toThrow(/stop/)
      }
      else order(s, 'cancel-boarding', { ship: ferry.id })
      expect([...s.state.settlers.values()].some(p => p.program?.kind === 'boarding')).toBe(false)
      s.advance(600)
      expect(s.view(1).population).toBe(population)
      expect(ferry.passengers).toHaveLength(0)
      expect(conserved(s)).toBe(true)
      expect(audit(s.context)).toEqual([])
    }
    finally { s.dispose() }
  }
})

test('walkers reserve seats, and loading rejects a missing or moving ferry', () => {
  const { s, ferry, cargo } = colonyPort()
  try {
    const capacity = seats(s, ferry)
    for (let n = 0; n < capacity; n++) order(s, 'call-carrier', { ship: ferry.id })
    expect(ferry.passengers.length).toBeLessThan(capacity)
    expect(seats(s, ferry)).toBe(0)
    expect(pioneerMuster(s, 1, ferry.id)).toBeNull()
    expect(() => order(s, 'call-carrier', { ship: ferry.id })).toThrow(/seats/)
    const broken = structuredClone(save(s))
    const walker = broken.state.settlers.find(p => p.program?.kind === 'boarding')!
    walker.program!.ref = cargo.id
    expect(() => restore(broken, PUBLISHED_RULES)).toThrow(/boarding order/)
    const moving = structuredClone(save(s))
    moving.state.ships!.find(ship => ship.id === ferry.id)!.path.push(43 * 96 + 41)
    expect(() => restore(moving, PUBLISHED_RULES)).toThrow(/boarding order/)
    until(s, () => ferry.passengers.length === capacity, 1000, false)
    expect(new Set(ferry.passengers).size).toBe(capacity)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('a previous Roman save keeps its rules, with no crew controls or carrier orders', () => {
  const old = PUBLISHED_RULES.find(p => p.id === 'roman-engineering' && p.version === '0.29.0')!
  const { s, ferry } = colonyPort(old)
  try {
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      expect(copy.rules.version).toBe(old.version)
      expect(pioneersAshore(copy, 1)).toEqual([])
      expect(pioneerMuster(copy, 1, ferry.id)).toBeNull()
      expect(() => order(copy, 'call-carrier', { ship: ferry.id })).toThrow()
      expect(audit(copy.context)).toEqual([])
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('a human can settle an island, land tools and build a working store through ordinary orders', () => {
  const { s, ferry, dock, cargo } = colonyPort()
  try {
    const muster = pioneerMuster(s, 1, ferry.id)!
    expect(muster).toBeTruthy()
    order(s, 'specialists', muster)
    for (let i = 0; i < 5; i++) order(s, 'call-carrier', { ship: ferry.id })
    until(s, () => ferry.passengers.length === 5 && pioneersAshore(s, 1).some(p => !p.busy && p.x === muster.x), 1000)
    const pioneers = embarkCandidates(s, 1, ferry, [], true)
    expect(pioneers).toHaveLength(1)
    order(s, 'embark-ship', { ship: ferry.id, settlers: pioneers })
    // A second pioneer is equipped on the mainland and must stay there.
    order(s, 'specialists', muster)
    until(s, () => pioneersAshore(s, 1).some(p => !p.busy && p.x === muster.x), 1000)
    order(s, 'move-ship', { ship: ferry.id, x: 54, y: 44 })
    expect(() => order(s, 'disembark-ship', { ship: ferry.id })).toThrow(/stop/)
    const saved = restore(save(s), PUBLISHED_RULES)
    try {
      until(s, () => ferry.x === 54 && ferry.y === 44 && ferry.next < 0 && !ferry.path.length, 600)
      saved.advance(s.state.tick - saved.state.tick)
      expect(saved.checksum()).toBe(s.checksum())
    }
    finally { saved.dispose() }
    expect(() => order(s, 'disembark-ship', { ship: ferry.id, x: -1 })).toThrow()
    order(s, 'disembark-ship', { ship: ferry.id })
    const p = pioneersAshore(s, 1).find(p => p.id === pioneers[0])!
    expect(p.x).toBeGreaterThanOrEqual(55)
    expect(p.home).toBe(false)
    const named = { profession: 'pioneer', count: 1, settler: p.id }
    expect(() => order(s, 'dismiss', named)).toThrow()
    expect(() => order(s, 'specialists', { ...named, x: p.x, y: p.y, settler: cargo.id })).toThrow()
    order(s, 'specialists', { ...named, x: p.x, y: p.y })
    until(s, () => s.state.map.owner[p.y * 96 + p.x] === 1, 200)
    order(s, 'sea-route', { ship: cargo.id, fromHarbor: dock.id, x: p.x, y: p.y, orders: [
      { good: 'hammer', amount: 1 }, { good: 'shovel', amount: 1 }, { good: 'stone', amount: 2 }, { good: 'plank', amount: 2 },
    ] })
    // Extend the claim inland until the full store footprint fits.
    for (const [dx, dy] of [[3, 0], [3, -3], [6, -1], [6, 2], [3, 2], [8, 4], [8, 0], [6, -3], [3, 4], [0, 3]] as const) {
      until(s, () => pioneersAshore(s, 1).some(a => a.id === p.id && !a.busy), 3000, false)
      order(s, 'specialists', { ...named, x: p.x + dx, y: p.y + dy })
    }
    until(s, () => pioneersAshore(s, 1).some(a => a.id === p.id && !a.busy && a.home), 3000, false)
    order(s, 'dismiss', named)
    expect(pioneersAshore(s, 1).map(s => s.x)).toEqual([muster.x])
    const store = place(s, 'storage', { x: p.x + 3, y: p.y })
    until(s, () => s.state.buildings.get(store)?.phase === 'active', 7000, false)
    expect(s.state.buildings.get(store)!.x).toBeGreaterThanOrEqual(55)
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})
