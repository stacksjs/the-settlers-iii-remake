import { describe, expect, test } from 'bun:test'
import { audit, checksum, DEFAULT_START, restore, save } from '../../resources/game/engine'
import { anchors, conserved, landscape, order, place, rules, run, session, until } from '../fixtures/engine'

describe('sustainable Roman economy proof (S3-050)', () => {
  test('starts from DEFAULT_START and sustains a complete food-to-metal-to-weapon economy with induced shortage recovery and zero grants', () => {
    // Rich Roman homeland with forest, granite, sea fish, river water, and coal + iron mountains.
    const ironMountain = { x: 24, y: 34 }
    const river = { x: 26, y: 50 }
    const quarrySpot = { x: 36, y: 27 }
    const map = landscape([
      { kind: 'terrain', id: 'river-1', ...river, radius: 1 },
      { kind: 'terrain', id: 'mountain', ...anchors.mountain, radius: 3 },
      { kind: 'resource', id: 'coal', ...anchors.mountain, radius: 3, amount: 4 },
      { kind: 'terrain', id: 'mountain', ...ironMountain, radius: 3 },
      { kind: 'resource', id: 'ironore', ...ironMountain, radius: 3, amount: 4 },
      { kind: 'object', id: 'tree', ...anchors.forest, radius: 4, density: 0.85 },
      { kind: 'object', id: 'stone', ...quarrySpot, radius: 2 },
    ])

    // Use exact DEFAULT_START stock — no grants, no hidden resources.
    const s = session({ map, seed: 42 })
    expect(s.state.ledger[1]!.created).toEqual(DEFAULT_START.goods)
    order(s, 'settings', { settings: { stored: ['plank', 'stone'] } })

    // Phase 1: Establish core timber & stone replenishment.
    const woodcutter = place(s, 'woodcutter', anchors.forest)
    const forester = place(s, 'forester', { x: 54, y: 55 })
    const stonecutter = place(s, 'stonecutter', quarrySpot)
    order(s, 'work-area', { building: stonecutter, ...quarrySpot })
    const sawmill = place(s, 'sawmill', anchors.north)
    const residence = place(s, 'small-residence', anchors.west)

    until(s, () => {
      const l = s.state.ledger[1]!
      return (l.produced.plank ?? 0) >= 8 && (l.produced.stone ?? 0) >= 8
        && s.state.buildings.get(forester)!.phase === 'active'
        && s.state.buildings.get(residence)!.residents >= 4
    }, 15_000, false)
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])

    // Phase 2: Build the full food and water chain (grain -> flour + water -> bread, plus fish).
    const fisher = place(s, 'fisher', anchors.water)
    order(s, 'work-area', { building: fisher, ...anchors.water })
    const farm = place(s, 'grain-farm', { x: 42, y: 50 })
    const waterworks = place(s, 'waterworks', { x: 30, y: 46 })
    order(s, 'work-area', { building: waterworks, ...river })
    const mill = place(s, 'mill', { x: 49, y: 32 })
    const bakery = place(s, 'bakery', { x: 38, y: 33 })

    until(s, () => {
      const l = s.state.ledger[1]!
      return (l.produced.fish ?? 0) >= 2
        && (l.produced.water ?? 0) >= 2
        && (l.produced.grain ?? 0) >= 2
        && (l.produced.flour ?? 0) >= 1
        && (l.produced.bread ?? 0) >= 1
    }, 25_000, false)
    expect(s.state.buildings.get(woodcutter)!.phase).toBe('active')
    expect(s.state.buildings.get(stonecutter)!.phase).toBe('active')
    expect(s.state.buildings.get(sawmill)!.phase).toBe('active')
    expect(s.state.buildings.get(fisher)!.phase).toBe('active')
    expect(s.state.buildings.get(farm)!.phase).toBe('active')
    expect(s.state.buildings.get(waterworks)!.phase).toBe('active')
    expect(s.state.buildings.get(mill)!.phase).toBe('active')
    expect(s.state.buildings.get(bakery)!.phase).toBe('active')
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])

    // Phase 3: Build mining, iron smelting, toolsmith, and weaponsmith.
    // Wait until produced planks and stone can afford the metal chain.
    until(s, () => {
      const l = s.state.ledger[1]!
      return (l.produced.plank ?? 0) >= 24 && (l.produced.stone ?? 0) >= 22
    }, 20_000, false)

    // Expand territory legally via a small guard tower before building heavy metal industry.
    const tower = place(s, 'small-tower', { x: 44, y: 22 })
    until(s, () => s.state.buildings.get(tower)!.phase === 'active', 12_000, false)

    const coalMine = place(s, 'coal-mine', anchors.mountain)
    const ironMine = place(s, 'iron-mine', ironMountain)
    const findSpot = (type: string, near: { x: number, y: number }): number => {
      for (let r = 0; r < 32; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
            const x = near.x + dx, y = near.y + dy
            if (!s.placement(1, type, x, y)) {
              order(s, 'build', { building: type, x, y }, 1)
              return Math.max(...[...s.state.buildings.values()].filter(b => b.type === type && b.owner === 1).map(b => b.id))
            }
          }
        }
      }
      throw new Error(`No valid ${type} site near ${near.x},${near.y}`)
    }
    const smelter = findSpot('iron-smelter', { x: 44, y: 20 })
    const toolsmith = findSpot('toolsmith', { x: 44, y: 20 })
    const weaponsmith = findSpot('weaponsmith', { x: 44, y: 20 })
    order(s, 'urgent-tool', { tool: 'pickaxe' })
    // Recover surplus idle builder hammers through legal workforce settings so smiths can be staffed.
    until(s, () => s.state.buildings.get(toolsmith)!.phase === 'active' && s.state.buildings.get(weaponsmith)!.phase === 'active', 20_000, false)
    order(s, 'settings', { settings: { builderLimit: 4 } })

    until(s, () => {
      const l = s.state.ledger[1]!
      return (l.produced.coal ?? 0) >= 4
        && (l.produced.ironore ?? 0) >= 2
        && (l.produced.iron ?? 0) >= 2
        && (l.produced.pickaxe ?? 0) >= 1
        && ((l.produced.sword ?? 0) + (l.produced.spear ?? 0) + (l.produced.bow ?? 0)) >= 1
    }, 35_000, false)

    // Verify zero grants: created goods never changed from DEFAULT_START.
    expect(s.state.ledger[1]!.created).toEqual(DEFAULT_START.goods)
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])

    // Mid-economy save/restore determinism check.
    const snapshot = JSON.parse(JSON.stringify(save(s)))
    const copy = restore(snapshot, rules)
    s.advance(100)
    copy.advance(100)
    expect(checksum(copy.state)).toBe(checksum(s.state))

    // Phase 4: Induced critical coal shortage & legal recovery via charcoal burner (no grants!).
    // Suspend coal mine and wait for iron smelter to drain all available coal and stall on inputs.
    const storage = findSpot('storage', { x: 44, y: 20 })
    until(s, () => s.state.buildings.get(storage)!.phase === 'active', 12_000, false)
    order(s, 'settings', { settings: { stored: ['plank', 'stone', 'iron', 'sword', 'spear', 'bow', 'pickaxe'] } })
    order(s, 'suspend', { building: coalMine, suspended: true })
    order(s, 'suspend', { building: toolsmith, suspended: true })
    order(s, 'suspend', { building: weaponsmith, suspended: true })
    const coalAtSuspend = s.state.ledger[1]!.produced.coal ?? 0
    until(s, () => {
      const b = s.state.buildings.get(smelter)!
      const coalForSmelter = [...s.state.stacks.values()].filter(st => st.owner === 1 && st.good === 'coal' && st.role !== 'input').reduce((n, st) => n + st.amount, 0)
        + [...s.state.stacks.values()].filter(st => st.building === smelter && st.good === 'coal').reduce((n, st) => n + st.amount, 0)
        + [...s.state.settlers.values()].filter(p => p.owner === 1 && p.cargo === 'coal').length
      return coalForSmelter === 0 && b.cycle === 0 && b.shortage === 'inputs'
    }, 30_000, false)

    // While stalled with zero coal, no phantom coal or iron can be created.
    const ironWhileStalled = s.state.ledger[1]!.produced.iron ?? 0
    const coalWhileStalled = s.state.ledger[1]!.produced.coal ?? 0
    expect(coalWhileStalled).toBeGreaterThanOrEqual(coalAtSuspend)
    run(s, 400, false)
    expect(s.state.ledger[1]!.produced.coal ?? 0).toBe(coalWhileStalled)
    expect(s.state.ledger[1]!.produced.iron ?? 0).toBe(ironWhileStalled)
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])

    // Legal recovery: build a Roman charcoal maker (5 planks -> 1 coal) while coal mine remains suspended!
    const charcoal = findSpot('charcoal-maker', { x: 44, y: 20 })
    until(s, () => s.state.buildings.get(charcoal)!.phase === 'active', 12_000, false)
    until(s, () => (s.state.ledger[1]!.produced.coal ?? 0) > coalWhileStalled && (s.state.ledger[1]!.produced.iron ?? 0) > ironWhileStalled, 20_000, false)

    // Still zero grants, full conservation, clean audit, and deterministic save/restore!
    expect(s.state.ledger[1]!.created).toEqual(DEFAULT_START.goods)
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])
    const recoveredCopy = restore(JSON.parse(JSON.stringify(save(s))), rules)
    s.advance(100)
    recoveredCopy.advance(100)
    expect(checksum(recoveredCopy.state)).toBe(checksum(s.state))
  }, 120_000)

  test('extends Roman economy through meat, gold smelting, winery, temple manna, and barracks recruitment with zero grants', () => {
    const goldMountain = { x: 24, y: 34 }
    const ironMountain = { x: 30, y: 20 }
    const river = { x: 26, y: 50 }
    const quarrySpot = { x: 36, y: 27 }
    const map = landscape([
      { kind: 'terrain', id: 'river-1', ...river, radius: 1 },
      { kind: 'terrain', id: 'mountain', ...anchors.mountain, radius: 3 },
      { kind: 'resource', id: 'coal', ...anchors.mountain, radius: 3, amount: 4 },
      { kind: 'terrain', id: 'mountain', ...goldMountain, radius: 3 },
      { kind: 'resource', id: 'goldore', ...goldMountain, radius: 3, amount: 4 },
      { kind: 'terrain', id: 'mountain', ...ironMountain, radius: 3 },
      { kind: 'resource', id: 'ironore', ...ironMountain, radius: 3, amount: 4 },
      { kind: 'object', id: 'tree', ...anchors.forest, radius: 4, density: 0.85 },
      { kind: 'object', id: 'stone', ...quarrySpot, radius: 3 },
      // Hill east of the castle gives the slopes Roman vineyards require.
      { kind: 'elevation', x: 52, y: 32, radius: 5, amount: 14 },
    ])

    const s = session({ map, seed: 43 })
    expect(s.state.ledger[1]!.created).toEqual(DEFAULT_START.goods)
    order(s, 'settings', { settings: { stored: ['plank', 'stone', 'meat', 'gold', 'wine'] } })
    const findSpot = (type: string, near: { x: number, y: number }): number => {
      for (let r = 0; r < 32; r++) {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
            const x = near.x + dx, y = near.y + dy
            if (!s.placement(1, type, x, y)) {
              order(s, 'build', { building: type, x, y }, 1)
              return Math.max(...[...s.state.buildings.values()].filter(b => b.type === type && b.owner === 1).map(b => b.id))
            }
          }
        }
      }
      throw new Error(`No valid ${type} site near ${near.x},${near.y}`)
    }

    // Timber, stone, residence, and tower expansion first.
    place(s, 'woodcutter', anchors.forest)
    const stonecutter = place(s, 'stonecutter', quarrySpot)
    order(s, 'work-area', { building: stonecutter, ...quarrySpot })
    place(s, 'sawmill', anchors.north)
    place(s, 'small-residence', anchors.west)
    until(s, () => (s.state.ledger[1]!.produced.plank ?? 0) >= 8 && (s.state.ledger[1]!.produced.stone ?? 0) >= 8, 18_000, false)
    const tower = findSpot('small-tower', { x: 40, y: 20 })
    until(s, () => s.state.buildings.get(tower)!.phase === 'active', 12_000, false)

    // Meat chain (grain + water -> pig -> meat) + winery + small temple + gold + iron/weapons + barracks.
    const waterworks = findSpot('waterworks', { x: 30, y: 46 })
    order(s, 'work-area', { building: waterworks, ...river })
    findSpot('grain-farm', { x: 42, y: 50 })
    findSpot('pig-farm', { x: 42, y: 46 })
    findSpot('slaughterhouse', { x: 36, y: 44 })
    const winery = findSpot('winery', { x: 50, y: 32 })
    order(s, 'work-area', { building: winery, x: 52, y: 32 })
    findSpot('small-temple', { x: 46, y: 26 })
    place(s, 'coal-mine', anchors.mountain)
    place(s, 'gold-mine', goldMountain)
    place(s, 'iron-mine', ironMountain)
    const goldSmelter = findSpot('gold-smelter', { x: 32, y: 34 })
    const ironSmelter = findSpot('iron-smelter', { x: 36, y: 24 })
    const weaponsmith = findSpot('weaponsmith', { x: 42, y: 24 })
    const barracks = findSpot('barracks', { x: 44, y: 20 })
    const initialSoldiers = [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier).length
    order(s, 'settings', { settings: { recruitAutomatic: true } })

    until(s, () => [goldSmelter, ironSmelter, weaponsmith, barracks].every(id => s.state.buildings.get(id)!.phase === 'active'), 35_000, false)
    // Release surplus idle builder hammers through legal settings so smelters and weaponsmith are staffed.
    order(s, 'settings', { settings: { builderLimit: 1 } })

    until(s, () => {
      const l = s.state.ledger[1]!
      const soldiers = [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier).length
      return (l.produced.pig ?? 0) >= 1
        && (l.produced.meat ?? 0) >= 1
        && (l.produced.gold ?? 0) >= 1
        && (l.produced.wine ?? 0) >= 1
        && (s.state.players[0]!.religion?.manna ?? 0) >= 1
        && soldiers > initialSoldiers
    }, 55_000, false)

    expect(s.state.ledger[1]!.created).toEqual(DEFAULT_START.goods)
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }, 120_000)
})
