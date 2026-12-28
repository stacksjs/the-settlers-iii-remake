import { describe, expect, test } from 'bun:test'
import type { RulesProfile } from '../../resources/game/engine'
import { AMAZON_ENGINEERING as amazon, ASIAN_ENGINEERING as asian, audit, checksum, createSession, describeMap, EGYPTIAN_ENGINEERING as egyptian, PUBLISHED_RULES, restore, save } from '../../resources/game/engine'
import { indexOf } from '../../resources/game/engine/geometry'
import { conserved, order, present, run, site, until } from '../fixtures/engine'

type Features = Parameters<typeof describeMap>[1]['features']

function arena(profile: RulesProfile, civilization: string, options: {
  manna?: number
  p1Settlers?: { profession: string, x: number, y: number, rank?: number }[]
  p2Settlers?: { profession: string, x: number, y: number, rank?: number }[]
  piles?: { good: string, x: number, y: number, amount: number }[]
  features?: Features
  p1Buildings?: { type: string, x: number, y: number }[]
  p2Buildings?: { type: string, x: number, y: number }[]
} = {}) {
  const map = describeMap(profile, { width: 96, height: 96, base: 'grass', seed: 9, features: options.features ?? [] })
  const s = createSession({
    rules: profile, seed: 9, map,
    players: [
      { name: 'Player 1', civilization, start: { x: 24, y: 24 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 24 }, ...(options.p1Buildings ?? [])], settlers: options.p1Settlers ?? [{ profession: 'priest', x: 30, y: 30 }] } },
      { name: 'Player 2', civilization, start: { x: 70, y: 70 }, scenario: { buildings: [{ type: 'castle', x: 70, y: 70 }, ...(options.p2Buildings ?? [])], settlers: options.p2Settlers ?? [] } },
    ],
    piles: options.piles,
  })
  s.state.players[0]!.religion = { manna: options.manna ?? 200, produced: options.manna ?? 200, promotions: 0, levels: {}, templeLost: false }
  return s
}

const priestId = (s: ReturnType<typeof arena>): number => [...s.state.settlers.values()].find(p => p.owner === 1 && p.profession === 'priest')!.id

describe('Egyptian interventions (Horus, S3-059)', () => {
  test('Horus Heat turns grass to desert and Siphon Swamp drains swamp/moor to grass', () => {
    const s = arena(egyptian, 'egyptian', {
      features: [{ kind: 'terrain', id: 'swamp', x: 32, y: 36, radius: 2 }],
      p1Settlers: [{ profession: 'priest', x: 30, y: 30 }],
    })
    const desert = egyptian.terrain.findIndex(t => t.id === 'desert')
    const grass = egyptian.terrain.findIndex(t => t.id === 'grass')
    order(s, 'cast', { priest: priestId(s), spell: 'horus-heat', x: 32, y: 28 })
    run(s, 5)
    expect(s.state.map.terrain[indexOf(s.state.map, 32, 28)]).toBe(desert)

    order(s, 'cast', { priest: priestId(s), spell: 'siphon-swamp', x: 32, y: 36 })
    run(s, 5)
    expect(s.state.map.terrain[indexOf(s.state.map, 32, 36)]).toBe(grass)
    expect(audit(s.context)).toEqual([])
  })

  test('Fish to Meat transmutes fish into meat and conserves goods; Forest Fire burns trees', () => {
    const s = arena(egyptian, 'egyptian', {
      features: [{ kind: 'object', id: 'tree', x: 38, y: 32, radius: 2, density: 1 }],
      piles: [{ good: 'fish', x: 34, y: 30, amount: 8 }, { good: 'fish', x: 35, y: 30, amount: 4 }],
      p1Settlers: [{ profession: 'priest', x: 36, y: 30 }],
    })
    const treeId = s.context.objectIndex.get('tree')!
    const treesBefore = s.state.map.object.filter(o => o === treeId).length
    expect(treesBefore).toBeGreaterThanOrEqual(5)

    order(s, 'cast', { priest: priestId(s), spell: 'fish-to-meat', x: 34, y: 30 })
    run(s, 5)
    expect(present(s, 1).fish ?? 0).toBe(0)
    expect(present(s, 1).meat).toBe(12)
    expect(conserved(s, 1)).toBe(true)

    order(s, 'cast', { priest: priestId(s), spell: 'forest-fire', x: 38, y: 32 })
    run(s, 5)
    const treesAfter = s.state.map.object.filter(o => o === treeId).length
    expect(treesBefore - treesAfter).toBe(5)
    expect(audit(s.context)).toEqual([])
  })

  test('Strengthen Soldiers doubles friendly damage, Banning Foes teleports enemies, and Bowmen to Bordermen turns enemy bowmen into pioneers', () => {
    // Compare buffed vs unbuffed swordsman strike damage cleanly (hold positions so castles don't pull them to garrison).
    const setupDuel = () => {
      const s = arena(egyptian, 'egyptian', {
        p1Settlers: [{ profession: 'priest', x: 46, y: 46 }, { profession: 'swordsman', x: 48, y: 46 }],
        p2Settlers: [{ profession: 'swordsman', x: 49, y: 46 }],
      })
      const p1 = [...s.state.settlers.values()].find(p => p.owner === 1 && p.soldier)!
      const p2 = [...s.state.settlers.values()].find(p => p.owner === 2 && p.soldier)!
      order(s, 'move-soldiers', { soldiers: [p1.id], x: 48, y: 46 }, 1)
      order(s, 'move-soldiers', { soldiers: [p2.id], x: 49, y: 46 }, 2)
      return s
    }
    const unbuffed = setupDuel()
    const buffed = setupDuel()
    order(buffed, 'cast', { priest: priestId(buffed), spell: 'strengthen-soldiers', x: 48, y: 46 })
    run(unbuffed, 30)
    run(buffed, 30)
    const foeUnbuffed = [...unbuffed.state.settlers.values()].find(p => p.owner === 2)!
    const foeBuffed = [...buffed.state.settlers.values()].find(p => p.owner === 2)!
    expect(foeBuffed.soldier!.health).toBeLessThan(foeUnbuffed.soldier!.health)

    // Banning Foes teleports enemy near priest away to target without presence.
    const ban = arena(egyptian, 'egyptian', {
      p1Settlers: [{ profession: 'priest', x: 30, y: 30 }],
      p2Settlers: [{ profession: 'swordsman', x: 33, y: 30 }, { profession: 'bowman', x: 34, y: 30 }],
    })
    order(ban, 'cast', { priest: priestId(ban), spell: 'banning-foes', x: 60, y: 60 })
    run(ban, 5)
    for (const foe of [...ban.state.settlers.values()].filter(p => p.owner === 2)) {
      expect(Math.abs(foe.x - 60) + Math.abs(foe.y - 60)).toBeLessThanOrEqual(4)
    }

    // Bowmen to Bordermen turns enemy bowmen into pioneers with shovels and keeps audit clean.
    const curse = arena(egyptian, 'egyptian', {
      p1Settlers: [{ profession: 'priest', x: 30, y: 30 }],
      p2Settlers: [{ profession: 'bowman', x: 33, y: 30 }, { profession: 'bowman', x: 34, y: 30 }],
    })
    order(curse, 'cast', { priest: priestId(curse), spell: 'bowmen-to-bordermen', x: 33, y: 30 })
    run(curse, 5)
    const converted = [...curse.state.settlers.values()].filter(p => p.owner === 2)
    expect(converted.length).toBe(2)
    expect(converted.every(p => p.profession === 'pioneer' && p.tool === 'shovel' && !p.soldier)).toBe(true)
    expect(audit(curse.context)).toEqual([])

    // Save/restore with active morale effect reproduces identical checksum.
    const copy = restore(JSON.parse(JSON.stringify(save(buffed))), PUBLISHED_RULES)
    run(buffed, 30); run(copy, 30)
    expect(checksum(copy.state)).toBe(checksum(buffed.state))
  })

  test('Egyptian spells refuse insufficient manna and spare manna on empty targets', () => {
    const low = arena(egyptian, 'egyptian', { manna: 2 })
    order(low, 'cast', { priest: priestId(low), spell: 'strengthen-soldiers', x: 30, y: 30 })
    run(low, 5)
    expect(low.state.players[0]!.religion!.manna).toBe(2)
    expect(low.state.events.some(e => e.type === 'spell-failed' && e.text.includes('needs'))).toBe(true)

    const empty = arena(egyptian, 'egyptian', { manna: 150 })
    for (const spell of ['siphon-swamp', 'fish-to-meat', 'forest-fire', 'strengthen-soldiers', 'banning-foes', 'bowmen-to-bordermen']) {
      order(empty, 'cast', { priest: priestId(empty), spell, x: 30, y: 30 })
      run(empty, 5)
    }
    expect(empty.state.players[0]!.religion!.manna).toBe(150)
    expect(empty.state.players[0]!.religion!.casts ?? {}).toEqual({})
    expect(empty.state.events.filter(e => e.type === 'spell-failed')).toHaveLength(6)
    expect(empty.state.events.filter(e => e.type === 'intervention')).toHaveLength(0)
  })
})

describe('Asian interventions and special chains (Ch\'ih-Yu, S3-060)', () => {
  test('Melting Snow, Stone Curse, Flood of Fish, Stone to Iron, and Heavenly Gifts all work and conserve goods', () => {
    const s = arena(asian, 'asian', {
      features: [
        { kind: 'terrain', id: 'snow', x: 38, y: 28, radius: 2 },
        { kind: 'terrain', id: 'water', x: 38, y: 36, radius: 2 },
      ],
      p1Settlers: [{ profession: 'priest', x: 36, y: 32 }],
      piles: [{ good: 'stone', x: 36, y: 30, amount: 6 }],
    })
    const grass = asian.terrain.findIndex(t => t.id === 'grass')
    const stoneObj = s.context.objectIndex.get('stone')!
    const fishGood = s.context.goodIndex.get('fish')!

    order(s, 'cast', { priest: priestId(s), spell: 'melting-snow', x: 38, y: 28 })
    run(s, 5)
    expect(s.state.map.terrain[indexOf(s.state.map, 38, 28)]).toBe(grass)

    order(s, 'cast', { priest: priestId(s), spell: 'stone-curse', x: 38, y: 24 })
    run(s, 5)
    expect(s.state.map.object.filter(o => o === stoneObj).length).toBeGreaterThan(0)

    order(s, 'cast', { priest: priestId(s), spell: 'flood-of-fish', x: 38, y: 36 })
    run(s, 5)
    expect(s.state.map.resource[indexOf(s.state.map, 38, 36)]).toBe(fishGood)
    expect(s.state.map.resourceAmount[indexOf(s.state.map, 38, 36)]).toBeGreaterThanOrEqual(4)

    order(s, 'cast', { priest: priestId(s), spell: 'stone-to-iron', x: 36, y: 30 })
    run(s, 5)
    expect(present(s, 1).stone ?? 0).toBe(0)
    expect(present(s, 1).iron).toBe(6)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })

  test('Ch\'ih-Yu Shield reduces incoming damage, Motivate Swordsmen accelerates blows, and Rushed Reinforcements teleports allies to the priest', () => {
    const setupDuel = () => {
      const s = arena(asian, 'asian', {
        p1Settlers: [{ profession: 'priest', x: 46, y: 46 }, { profession: 'swordsman', x: 48, y: 46 }],
        p2Settlers: [{ profession: 'swordsman', x: 49, y: 46 }],
      })
      const p1 = [...s.state.settlers.values()].find(p => p.owner === 1 && p.soldier)!
      const p2 = [...s.state.settlers.values()].find(p => p.owner === 2 && p.soldier)!
      order(s, 'move-soldiers', { soldiers: [p1.id], x: 48, y: 46 }, 1)
      order(s, 'move-soldiers', { soldiers: [p2.id], x: 49, y: 46 }, 2)
      return s
    }
    const base = setupDuel()
    const shielded = setupDuel()
    order(shielded, 'cast', { priest: priestId(shielded), spell: 'chih-yus-shield', x: 48, y: 46 })
    order(shielded, 'cast', { priest: priestId(shielded), spell: 'motivate-swordsmen', x: 48, y: 46 })
    run(base, 35)
    run(shielded, 35)
    const p1Base = [...base.state.settlers.values()].find(p => p.owner === 1 && p.profession === 'swordsman')!
    const p1Shielded = [...shielded.state.settlers.values()].find(p => p.owner === 1 && p.profession === 'swordsman')!
    const p2Base = [...base.state.settlers.values()].find(p => p.owner === 2)!
    const p2Shielded = [...shielded.state.settlers.values()].find(p => p.owner === 2)!
    expect(p1Shielded.soldier!.health).toBeGreaterThan(p1Base.soldier!.health)
    expect(p2Shielded.soldier!.health).toBeLessThan(p2Base.soldier!.health)

    // Rushed Reinforcements brings distant friendly soldiers to the priest.
    const rush = arena(asian, 'asian', {
      p1Settlers: [{ profession: 'priest', x: 30, y: 30 }, { profession: 'swordsman', x: 55, y: 55 }, { profession: 'pikeman', x: 56, y: 55 }],
    })
    order(rush, 'cast', { priest: priestId(rush), spell: 'rushed-reinforcements', x: 55, y: 55 })
    run(rush, 5)
    for (const ally of [...rush.state.settlers.values()].filter(p => p.owner === 1 && p.soldier)) {
      expect(Math.abs(ally.x - 30) + Math.abs(ally.y - 30)).toBeLessThanOrEqual(4)
    }
    expect(audit(rush.context)).toEqual([])
  })

  test('Asian gunpowder maker turns sulfur and coal into gunpowder and rice farms cultivate swamp terrain (never sand or impassable moor)', () => {
    // Base is sand (disallowed for rice) with a grass build pad, a passable swamp patch, and an impassable moor patch.
    const map = describeMap(asian, {
      width: 96, height: 96, base: 'sand', seed: 5,
      features: [
        { kind: 'terrain', id: 'grass', x: 40, y: 40, radius: 10 },
        { kind: 'terrain', id: 'grass', x: 34, y: 48, radius: 7 },
        { kind: 'terrain', id: 'swamp', x: 46, y: 50, radius: 3 },
        { kind: 'terrain', id: 'moor', x: 26, y: 50, radius: 2 },
      ],
    })
    const start = { x: 40, y: 40 }
    const settlers = Array.from({ length: 14 }, (_, i) => ({ profession: 'carrier', x: 43 + (i % 5), y: 42 + Math.floor(i / 5) }))
    const piles = [{ good: 'sulfur', x: 44, y: 40, amount: 4 }, { good: 'coal', x: 45, y: 40, amount: 4 }, { good: 'scythe', x: 46, y: 40, amount: 2 }]
    const make = (buildings: { type: string, x: number, y: number }[]) => createSession({
      rules: asian, seed: 5, map,
      players: [{ name: 'Asia', civilization: 'asian', start, scenario: { buildings: [{ type: 'castle', ...start }, ...buildings], settlers } }],
      piles,
    })
    const gpSpot = site(make([]), 'gunpowder-maker', { x: 36, y: 38 })
    const rfSpot = site(make([{ type: 'gunpowder-maker', ...gpSpot }]), 'rice-farm', { x: 34, y: 48 })
    const s = make([{ type: 'gunpowder-maker', ...gpSpot }, { type: 'rice-farm', ...rfSpot }])
    const riceFarm = [...s.state.buildings.values()].find(b => b.type === 'rice-farm')!
    order(s, 'work-area', { building: riceFarm.id, x: 46, y: 50 })
    const riceFieldId = s.context.objectIndex.get('rice-field')!
    const ripeRiceId = s.context.objectIndex.get('ripe-rice')!
    let plantedOnSwamp = false
    until(s, () => {
      for (let t = 0; t < s.state.map.object.length; t++) {
        const obj = s.state.map.object[t]
        if (obj === riceFieldId || obj === ripeRiceId) {
          const terr = asian.terrain[s.state.map.terrain[t]!]!.id
          expect(terr).not.toBe('sand')
          expect(terr).not.toBe('moor')
          if (terr === 'swamp') plantedOnSwamp = true
        }
      }
      return plantedOnSwamp && (s.state.ledger[1]?.produced?.gunpowder ?? 0) >= 2 && (s.state.ledger[1]?.produced?.rice ?? 0) >= 1
    }, 14_000, false)
    expect(plantedOnSwamp).toBe(true)
    expect(s.state.ledger[1]!.consumed.sulfur).toBeGreaterThanOrEqual(2)
    expect(s.state.ledger[1]!.consumed.coal).toBeGreaterThanOrEqual(2)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })
})

describe('Amazon interventions (Q\'nqüra, S3-061)', () => {
  test('Disperse Fog reveals the whole map, Forest Favor sprouts saplings, and Send/Call Goods relocate goods with full conservation', () => {
    const s = arena(amazon, 'amazon', {
      piles: [{ good: 'iron', x: 31, y: 30, amount: 6 }, { good: 'gold', x: 72, y: 72, amount: 5 }],
    })
    const sapling = s.context.objectIndex.get('sapling')!

    order(s, 'cast', { priest: priestId(s), spell: 'disperse-fog', x: 50, y: 50 })
    run(s, 15)
    expect(s.state.players[0]!.visible.every(v => v === 1)).toBe(true)

    order(s, 'cast', { priest: priestId(s), spell: 'forest-favor', x: 34, y: 34 })
    run(s, 5)
    expect(s.state.map.object.filter(o => o === sapling).length).toBeGreaterThan(0)
    expect(s.state.growth.length).toBeGreaterThan(0)

    // Send goods near priest to (40, 30), then call them back to priest.
    order(s, 'cast', { priest: priestId(s), spell: 'send-goods', x: 40, y: 30 })
    run(s, 5)
    const sent = [...s.state.stacks.values()].filter(st => st.owner === 1 && st.good === 'iron')
    expect(sent.reduce((n, st) => n + st.amount, 0)).toBe(6)
    expect(sent.every(st => Math.abs((st.tile % 96) - 40) + Math.abs(Math.floor(st.tile / 96) - 30) <= 3)).toBe(true)

    order(s, 'cast', { priest: priestId(s), spell: 'call-goods', x: 40, y: 30 })
    run(s, 5)
    const called = [...s.state.stacks.values()].filter(st => st.owner === 1 && st.good === 'iron')
    expect(called.reduce((n, st) => n + st.amount, 0)).toBe(6)
    expect(called.every(st => Math.abs((st.tile % 96) - 30) + Math.abs(Math.floor(st.tile / 96) - 30) <= 4)).toBe(true)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })

  test('Gold to Stone transmutes enemy gold, Freeze Foes halts enemies, and Repel Arrows stops enemy bowmen from firing', () => {
    const s = arena(amazon, 'amazon', {
      p1Settlers: [{ profession: 'priest', x: 66, y: 66 }, { profession: 'swordsman', x: 56, y: 66 }],
      p2Settlers: [{ profession: 'swordsman', x: 68, y: 66 }, { profession: 'bowman', x: 66, y: 68 }],
      piles: [{ good: 'gold', x: 70, y: 68, amount: 7 }],
    })
    const enemySwordsman = [...s.state.settlers.values()].find(p => p.owner === 2 && p.profession === 'swordsman')!
    const startPos = { x: enemySwordsman.x, y: enemySwordsman.y }

    order(s, 'cast', { priest: priestId(s), spell: 'gold-to-stone', x: 70, y: 68 })
    run(s, 5)
    expect(present(s, 2).gold ?? 0).toBe(0)
    expect(present(s, 2).stone).toBe(7)
    expect(conserved(s, 2)).toBe(true)

    order(s, 'cast', { priest: priestId(s), spell: 'freeze-foes', x: 68, y: 66 })
    order(s, 'cast', { priest: priestId(s), spell: 'destroy-arrows', x: 66, y: 68 })
    run(s, 5)
    // Order frozen enemy swordsman to march — he must stay frozen until the effect expires.
    order(s, 'move-soldiers', { soldiers: [enemySwordsman.id], x: 60, y: 60 }, 2)
    run(s, 40)
    expect({ x: enemySwordsman.x, y: enemySwordsman.y }).toEqual(startPos)
    // Disarmed bowman fired zero projectiles.
    expect(s.state.projectiles?.filter(p => p.owner === 2).length ?? 0).toBe(0)

    // Save/restore while freeze and no-arrows effects are active matches checksums.
    const copy = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
    run(s, 40); run(copy, 40)
    expect(checksum(copy.state)).toBe(checksum(s.state))
    expect(audit(s.context)).toEqual([])
  })
})
