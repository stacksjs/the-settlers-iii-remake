import type { Session } from '../../resources/game/engine'
import { expect, test } from 'bun:test'
import { audit, createSession, describeMap, restore, ROMAN_ENGINEERING, save } from '../../resources/game/engine'
import { neighbours } from '../../resources/game/engine/geometry'
import { order } from '../fixtures/engine'

// S3-038: neighbouring players contesting the same neutral land. Two castles
// face each other across a neutral strip, each with pioneers standing on it.
const width = 96, row = 40
const rome = { x: 23, y: row }, rival = { x: 73, y: row }

function frontier(extra: { rivalTower?: boolean, pioneers?: number } = {}): Session {
  const pioneers = extra.pioneers ?? 1
  const standing = (x: number) => Array.from({ length: pioneers }, (_, index) => ({ profession: 'pioneer', x, y: row + index }))
  return createSession({
    rules: ROMAN_ENGINEERING, seed: 5,
    map: describeMap(ROMAN_ENGINEERING, { width, height: 96, seed: 5, base: 'grass', features: [] }),
    players: [
      { name: 'Rome', civilization: 'roman', start: rome, scenario: { buildings: [{ type: 'castle', ...rome }], settlers: standing(48) } },
      { name: 'Rival', civilization: 'roman', start: rival, scenario: { buildings: [{ type: 'castle', ...rival }, ...(extra.rivalTower ? [{ type: 'small-tower', x: 58, y: row }] : [])], settlers: standing(48) } },
    ],
  })
}

const owners = (session: Session): number[] => [...session.state.map.owner]
/** Neutral tiles that touch both players' land: either pioneer may claim them, only one can. */
function contested(session: Session): number[] {
  const map = session.state.map
  return owners(session).flatMap((owner, tile) => {
    if (owner !== 0) return []
    const around = new Set(neighbours(map, tile).map(t => map.owner[t]))
    return around.has(1) && around.has(2) ? [tile] : []
  })
}

test('two castles leave a neutral strip that both players border', () => {
  const session = frontier()
  expect(session.skipped).toEqual({})
  const land = owners(session)
  expect(land.filter(owner => owner === 1).length).toBeGreaterThan(0)
  expect(land.filter(owner => owner === 2).length).toBeGreaterThan(0)
  expect(contested(session).length).toBeGreaterThan(0)
  expect(audit(session.context)).toEqual([])
})

test('rival pioneers split contested land without ever taking a tile the other owns', () => {
  const session = frontier({ pioneers: 2 })
  const start = owners(session), shared = contested(session)
  order(session, 'specialists', { profession: 'pioneer', x: 48, y: row, count: 2 }, 1)
  order(session, 'specialists', { profession: 'pioneer', x: 48, y: row, count: 2 }, 2)
  // Ownership is sampled every tick: once a tile has an owner it keeps that
  // owner, whoever's pioneer arrives next.
  const first = new Map<number, number>()
  for (let tick = 0; tick < 1500; tick++) {
    session.advance(1)
    const now = session.state.map.owner
    for (let tile = 0; tile < now.length; tile++) {
      const owner = now[tile]!
      if (start[tile] !== 0) { if (owner !== start[tile]) throw new Error(`Tile ${tile} changed from ${start[tile]} to ${owner} at tick ${session.state.tick}`) }
      else if (owner !== 0) {
        const claimed = first.get(tile)
        if (claimed === undefined) first.set(tile, owner)
        else if (claimed !== owner) throw new Error(`Tile ${tile} passed from ${claimed} to ${owner} at tick ${session.state.tick}`)
      }
    }
  }
  const claimedBy = (player: number): number => [...first.values()].filter(owner => owner === player).length
  expect(claimedBy(1)).toBeGreaterThan(0)
  expect(claimedBy(2)).toBeGreaterThan(0)
  // Every tile both players bordered at the start went to exactly one of them or stayed neutral.
  for (const tile of shared) expect([0, 1, 2]).toContain(session.state.map.owner[tile]!)
  // A claim always extends the claimant's own land: no isolated enclave appears.
  for (const [tile, owner] of first) expect(neighbours(session.state.map, tile).some(t => session.state.map.owner[t] === owner)).toBe(true)
  expect(audit(session.context)).toEqual([])
})

test('a pioneer whose target the rival claimed first leaves it alone and keeps working', () => {
  const session = frontier(), start = owners(session)
  const target = contested(session).find(tile => Math.floor(tile / width) === row) ?? contested(session)[0]!
  const x = target % width, y = Math.floor(target / width)
  order(session, 'specialists', { profession: 'pioneer', x, y, count: 1 }, 1)
  // The rival takes the tile while Rome's pioneer is still walking or digging.
  session.state.map.owner[target] = 2
  session.advance(600)
  expect(session.state.map.owner[target]).toBe(2)
  const pioneer = [...session.state.settlers.values()].find(s => s.owner === 1 && s.profession === 'pioneer')!
  expect(pioneer.diagnostic).not.toBe('unreachable')
  // He went on to other border land instead of stopping at the lost tile.
  expect(owners(session).filter((owner, tile) => owner === 1 && start[tile] === 0).length).toBeGreaterThan(0)
  expect(audit(session.context)).toEqual([])
})

test('a guard tower beside the border claims neutral land only', () => {
  const plain = owners(frontier()), towered = owners(frontier({ rivalTower: true }))
  let gained = 0
  for (let tile = 0; tile < plain.length; tile++) {
    if (plain[tile] === towered[tile]) continue
    // The only permitted difference is neutral land becoming the tower owner's.
    expect([plain[tile], towered[tile]]).toEqual([0, 2])
    gained++
  }
  expect(gained).toBeGreaterThan(0)
  expect(towered.filter(owner => owner === 1).length).toBe(plain.filter(owner => owner === 1).length)
})

test('a contested frontier replays identically and survives a save in the middle of the dispute', () => {
  const run = (): Session => {
    const session = frontier({ pioneers: 2 })
    order(session, 'specialists', { profession: 'pioneer', x: 48, y: row, count: 2 }, 1)
    order(session, 'specialists', { profession: 'pioneer', x: 48, y: row, count: 2 }, 2)
    return session
  }
  const whole = run(), again = run(), split = run()
  whole.advance(900); again.advance(900)
  expect(again.checksum()).toBe(whole.checksum())
  split.advance(317)
  const restored = restore(JSON.parse(JSON.stringify(save(split))), ROMAN_ENGINEERING)
  restored.advance(900 - 317)
  expect(restored.checksum()).toBe(whole.checksum())
  expect(owners(restored)).toEqual(owners(whole))
})
