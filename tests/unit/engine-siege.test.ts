import { describe, expect, test } from 'bun:test'
import type { RulesProfile } from '../../resources/game/engine'
import { AMAZON_ENGINEERING as amazon, ASIAN_ENGINEERING as asian, audit, checksum, createSession, describeMap, EGYPTIAN_ENGINEERING as egyptian, PUBLISHED_RULES, restore, ROMAN_ENGINEERING as roman, save } from '../../resources/game/engine'
import { siegePassable } from '../../resources/game/engine/siege'
import { indexOf } from '../../resources/game/engine/geometry'
import { conserved, order, run, site, until } from '../fixtures/engine'

const FACTIONS: { name: string, profile: RulesProfile, hall: string, kind: 'catapult' | 'ballista' | 'cannon' | 'war-gong', buildGoods: Record<string, number>, ammoGood: string }[] = [
  { name: 'roman', profile: roman, hall: 'catapult-hall', kind: 'catapult', buildGoods: { plank: 6, iron: 4 }, ammoGood: 'stone' },
  { name: 'egyptian', profile: egyptian, hall: 'ballista-hall', kind: 'ballista', buildGoods: { plank: 6, iron: 4 }, ammoGood: 'iron' },
  { name: 'asian', profile: asian, hall: 'cannon-hall', kind: 'cannon', buildGoods: { iron: 6, coal: 4 }, ammoGood: 'gunpowder' },
  { name: 'amazon', profile: amazon, hall: 'gong-hall', kind: 'war-gong', buildGoods: { plank: 4, iron: 4, gold: 2 }, ammoGood: 'gems' },
]

describe('faction siege production, terrain rules, ammunition, and destruction (S3-062)', () => {
  test.each(FACTIONS)('$name builds a $kind from delivered materials, loads physical $ammoGood, and destroys an enemy tower', ({ name, profile, hall, kind, buildGoods, ammoGood }) => {
    const map = describeMap(profile, { width: 96, height: 96, base: 'grass', seed: 11, features: [] })
    const carriers = Array.from({ length: 12 }, (_, i) => ({ profession: 'carrier', x: 30 + (i % 6), y: 30 + Math.floor(i / 6) }))
    const piles = [
      ...Object.entries(buildGoods).map(([good, amount], i) => ({ good, amount, x: 32 + i, y: 26 })),
      { good: ammoGood, amount: 8, x: 38, y: 26 },
    ]
    const make = (buildings: { type: string, x: number, y: number }[]) => createSession({
      rules: profile, seed: 11, map,
      players: [
        { name: 'Attacker', civilization: name, start: { x: 24, y: 24 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 24 }, ...buildings], settlers: [...carriers, { profession: 'thief', x: 59, y: 28 }] } },
        { name: 'Defender', civilization: name, start: { x: 66, y: 28 }, scenario: { buildings: [{ type: 'small-tower', x: 62, y: 28 }], settlers: [{ profession: 'swordsman', x: 66, y: 34 }] } },
      ],
      piles,
    })
    const hallSpot = site(make([]), hall, { x: 34, y: 32 })
    const s = make([{ type: hall, ...hallSpot }])
    const hallBuilding = [...s.state.buildings.values()].find(b => b.type === hall)!
    const enemyTower = [...s.state.buildings.values()].find(b => b.owner === 2 && b.type === 'small-tower')!

    order(s, 'build-siege', { building: hallBuilding.id })
    until(s, () => (s.state.siege?.length ?? 0) === 1, 6000, false)
    const eng = s.state.siege![0]!
    expect(eng.kind).toBe(kind)
    expect(eng.ammo).toBe(0)
    expect(conserved(s, 1)).toBe(true)

    // Resupply with physical ammunition from the player's stock.
    order(s, 'resupply-siege', { siege: eng.id })
    until(s, () => eng.ammo >= 4, 3000, false)
    expect(s.state.ledger[1]!.consumed[ammoGood]).toBeGreaterThan(0)
    expect(conserved(s, 1)).toBe(true)

    // Bombard and destroy the enemy small tower, saving and restoring mid-siege.
    order(s, 'attack-siege', { siege: [eng.id], building: enemyTower.id })
    until(s, () => !!s.state.projectiles?.some(p => p.target === enemyTower.id), 6000, false)
    const shot = s.state.projectiles!.find(p => p.target === enemyTower.id)!
    expect(enemyTower.health ?? 100).toBe(100)
    expect(shot.damage).toBe(profile.buildings.find(b => b.id === hall)!.siege!.damage)
    const snap = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
    const travel = shot.arrives - s.state.tick
    run(s, travel, false); run(snap, travel, false)
    expect(enemyTower.health ?? 100).toBe(100)
    run(s, 1, false); run(snap, 1, false)
    expect(enemyTower.health).toBe(100 - shot.damage)
    expect(checksum(snap.state)).toBe(checksum(s.state))

    until(s, () => !s.state.buildings.has(enemyTower.id), 6000, false)
    expect(conserved(s, 1)).toBe(true)
    expect(conserved(s, 2)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })

  test('siege routes around mountains and forest walls, refuses impassable destinations, and stops firing when ammo is exhausted', () => {
    // Build a vertical wall of mountain + forest at x=46 from y=22..36, with open pass at y=39.
    const features: Parameters<typeof describeMap>[1]['features'] = [
      { kind: 'terrain', id: 'mountain', x: 46, y: 26, radius: 3 },
      { kind: 'object', id: 'tree', x: 46, y: 33, radius: 3, density: 1 },
    ]
    const map = describeMap(roman, { width: 96, height: 96, base: 'grass', seed: 7, features })
    const make = (buildings: { type: string, x: number, y: number }[]) => createSession({
      rules: roman, seed: 7, map,
      players: [
        { name: 'Rome', civilization: 'roman', start: { x: 24, y: 28 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 28 }, ...buildings], settlers: [{ profession: 'carrier', x: 30, y: 30 }, { profession: 'carrier', x: 31, y: 30 }, { profession: 'thief', x: 60, y: 28 }] } },
        { name: 'Foe', civilization: 'roman', start: { x: 64, y: 28 }, scenario: { buildings: [{ type: 'castle', x: 64, y: 28 }], settlers: [] } },
      ],
      piles: [{ good: 'plank', amount: 4, x: 34, y: 28 }, { good: 'iron', amount: 2, x: 35, y: 28 }, { good: 'stone', amount: 1, x: 36, y: 28 }],
    })
    const hallSpot = site(make([]), 'catapult-hall', { x: 36, y: 30 })
    const s = make([{ type: 'catapult-hall', ...hallSpot }])
    const hall = [...s.state.buildings.values()].find(b => b.type === 'catapult-hall')!
    const enemyCastle = [...s.state.buildings.values()].find(b => b.owner === 2 && b.type === 'castle')!

    order(s, 'build-siege', { building: hall.id })
    until(s, () => (s.state.siege?.length ?? 0) === 1, 6000, false)
    const cat = s.state.siege![0]!

    // Refuses moving onto a mountain tile.
    expect(siegePassable(s.context, indexOf(s.state.map, 46, 26))).toBe(false)
    const badSeq = 999
    s.enqueue({ tick: s.state.tick, player: 1, seq: badSeq, type: 'move-siege', siege: [cat.id], x: 46, y: 26 })
    s.advance(1)
    expect(s.state.results.find(r => r.seq === badSeq)?.ok).toBe(false)

    // Load exactly 1 stone -> 1 shot only.
    order(s, 'resupply-siege', { siege: cat.id })
    until(s, () => cat.ammo === 1 && !cat.resupply, 3000, false)

    // Route around the mountain/forest wall to (52, 28), verifying every step stays siege-passable.
    order(s, 'move-siege', { siege: [cat.id], x: 52, y: 28 })
    until(s, () => {
      expect(siegePassable(s.context, indexOf(s.state.map, cat.x, cat.y))).toBe(true)
      return cat.x === 52 && cat.y === 28
    }, 4000, false)

    // Attack enemy castle with 1 stone: deals 1 hit, exhausts ammo, and deals zero further damage.
    order(s, 'attack-siege', { siege: [cat.id], building: enemyCastle.id })
    until(s, () => cat.ammo === 0, 2000, false)
    expect(enemyCastle.health ?? 200).toBe(200)
    until(s, () => (enemyCastle.health ?? 200) < 200, 40, false)
    const healthAfterOneShot = enemyCastle.health!
    expect(healthAfterOneShot).toBe(165)
    run(s, 300, false)
    expect(enemyCastle.health).toBe(healthAfterOneShot)
    expect(s.state.events.some(e => e.player === 1 && e.type === 'siege-out-of-ammo')).toBe(true)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })
})
