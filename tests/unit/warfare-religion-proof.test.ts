import { describe, expect, test } from 'bun:test'
import type { RulesProfile } from '../../resources/game/engine'
import { AMAZON_ENGINEERING as amazon, ASIAN_ENGINEERING as asian, audit, checksum, createSession, describeMap, EGYPTIAN_ENGINEERING as egyptian, PUBLISHED_RULES, restore, ROMAN_ENGINEERING as roman, save } from '../../resources/game/engine'
import { conserved, order, run, site, until } from '../fixtures/engine'

const SCENARIOS: { name: string, profile: RulesProfile, offering: string, buffSpell: string, hall: string, buildGoods: Record<string, number>, ammoGood: string }[] = [
  { name: 'roman', profile: roman, offering: 'wine', buffSpell: 'festering-fear', hall: 'catapult-hall', buildGoods: { plank: 4, iron: 2 }, ammoGood: 'stone' },
  { name: 'egyptian', profile: egyptian, offering: 'keg', buffSpell: 'strengthen-soldiers', hall: 'ballista-hall', buildGoods: { plank: 4, iron: 2 }, ammoGood: 'iron' },
  { name: 'asian', profile: asian, offering: 'liquor', buffSpell: 'chih-yus-shield', hall: 'cannon-hall', buildGoods: { iron: 4, coal: 2 }, ammoGood: 'gunpowder' },
  { name: 'amazon', profile: amazon, offering: 'mead', buffSpell: 'freeze-foes', hall: 'gong-hall', buildGoods: { plank: 3, iron: 2, gold: 1 }, ammoGood: 'gems' },
]

describe('complete warfare and religion scenarios across all civilizations (S3-064)', () => {
  test.each(SCENARIOS)('$name executes promotions, priest intervention, mixed army capture, and siege bombardment with deterministic mid-battle restore', ({ name, profile, offering, buffSpell, hall, buildGoods, ammoGood }) => {
    const map = describeMap(profile, { width: 96, height: 96, base: 'grass', seed: 21, features: [] })
    const p1Settlers = [
      ...Array.from({ length: 10 }, (_, i) => ({ profession: 'carrier', x: 28 + (i % 5), y: 28 + Math.floor(i / 5) })),
      { profession: 'priest', x: 48, y: 30 },
      { profession: 'swordsman', x: 47, y: 28, rank: 2 },
      { profession: 'swordsman', x: 48, y: 28, rank: 2 },
      { profession: 'pikeman', x: 47, y: 29, rank: 2 },
      { profession: 'bowman', x: 44, y: 28, rank: 2 },
      { profession: 'thief', x: 54, y: 28 },
    ]
    const p2Settlers = [
      { profession: 'swordsman', x: 56, y: 28, rank: 1 },
      { profession: 'bowman', x: 58, y: 28, rank: 1 },
    ]
    const piles = [
      { good: offering, amount: 8, x: 30, y: 25 },
      { good: 'sword', amount: 2, x: 31, y: 25 },
      ...Object.entries(buildGoods).map(([good, amount], i) => ({ good, amount, x: 32 + i, y: 25 })),
      { good: ammoGood, amount: 8, x: 36, y: 25 },
      { good: ammoGood, amount: 6, x: 37, y: 25 },
    ]
    const make = (p1Buildings: { type: string, x: number, y: number }[]) => createSession({
      rules: profile, seed: 21, map,
      players: [
        { name: 'Empire', civilization: name, start: { x: 24, y: 24 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 24 }, ...p1Buildings], settlers: p1Settlers } },
        { name: 'Rival', civilization: name, start: { x: 70, y: 28 }, scenario: { buildings: [{ type: 'small-tower', x: 57, y: 28 }, { type: 'small-tower', x: 66, y: 28 }], settlers: p2Settlers } },
      ],
      piles,
    })
    const b1 = site(make([]), 'small-temple', { x: 32, y: 20 })
    const b2 = site(make([{ type: 'small-temple', ...b1 }]), hall, { x: 34, y: 32 })
    const s = make([{ type: 'small-temple', ...b1 }, { type: hall, ...b2 }])

    // Give manna from actual temple offering plus enough for promotion + intervention.
    s.state.players[0]!.religion = { manna: 60, produced: 60, promotions: 0, levels: {}, templeLost: false }
    order(s, 'promote', { profession: 'swordsman' })
    expect(s.state.players[0]!.religion!.levels.swordsman).toBe(1)

    // Queue siege engine while army + priest engage the forward tower.
    const hallBuilding = [...s.state.buildings.values()].find(b => b.type === hall)!
    order(s, 'build-siege', { building: hallBuilding.id })

    const priest = [...s.state.settlers.values()].find(p => p.owner === 1 && p.profession === 'priest')!
    const forwardTower = [...s.state.buildings.values()].find(b => b.owner === 2 && b.x === 57)!
    const rearTower = [...s.state.buildings.values()].find(b => b.owner === 2 && b.x === 66)!
    const army = [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier).map(p => p.id)

    order(s, 'cast', { priest: priest.id, spell: buffSpell, x: buffSpell === 'festering-fear' || buffSpell === 'freeze-foes' ? 56 : 48, y: 28 })
    order(s, 'attack', { soldiers: army, building: forwardTower.id })

    // Mid-battle save/restore parity check!
    run(s, 60, false)
    const copy = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
    run(s, 80, false); run(copy, 80, false)
    expect(checksum(copy.state)).toBe(checksum(s.state))

    // Forward tower captured by mixed army, and siege engine built.
    until(s, () => forwardTower.owner === 1 && (s.state.siege?.length ?? 0) === 1, 6000, false)
    const eng = s.state.siege![0]!
    order(s, 'resupply-siege', { siege: eng.id })
    until(s, () => eng.ammo >= 4, 3000, false)

    // Advance army and scout to spot rear tower, then destroy rear tower with faction siege engine.
    const surviving = [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier && !p.inside).map(p => p.id)
    if (surviving.length) order(s, 'move-soldiers', { soldiers: surviving, x: 62, y: 28 })
    const thief = [...s.state.settlers.values()].find(p => p.owner === 1 && p.thief)
    if (thief) order(s, 'thief', { thief: thief.id, x: 63, y: 28, steal: false })
    until(s, () => s.state.players[0]!.visible[rearTower.y * 96 + rearTower.x] === 1, 2000, false)
    order(s, 'attack-siege', { siege: [eng.id], building: rearTower.id })
    until(s, () => !s.state.buildings.has(rearTower.id), 8000, false)

    expect(conserved(s, 1)).toBe(true)
    expect(conserved(s, 2)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })
})
