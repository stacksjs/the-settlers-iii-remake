import { describe, expect, test } from 'bun:test'
import type { RulesProfile } from '../../resources/game/engine'
import { AMAZON_ENGINEERING as amazon, ASIAN_ENGINEERING as asian, audit, checksum, createSession, describeMap, EGYPTIAN_ENGINEERING as egyptian, PUBLISHED_RULES, restore, ROMAN_ENGINEERING as roman, save } from '../../resources/game/engine'
import { conserved, order, run, site, until } from '../fixtures/engine'

const SCENARIOS: { name: string, profile: RulesProfile, offering: string, buffSpell: string, effectKind: 'fear' | 'morale' | 'shield' | 'frozen', hall: string, buildGoods: Record<string, number>, ammoGood: string }[] = [
  { name: 'roman', profile: roman, offering: 'wine', buffSpell: 'festering-fear', effectKind: 'fear', hall: 'catapult-hall', buildGoods: { plank: 4, iron: 2 }, ammoGood: 'stone' },
  { name: 'egyptian', profile: egyptian, offering: 'keg', buffSpell: 'strengthen-soldiers', effectKind: 'morale', hall: 'ballista-hall', buildGoods: { plank: 4, iron: 2 }, ammoGood: 'iron' },
  { name: 'asian', profile: asian, offering: 'liquor', buffSpell: 'chih-yus-shield', effectKind: 'shield', hall: 'cannon-hall', buildGoods: { iron: 4, coal: 2 }, ammoGood: 'gunpowder' },
  { name: 'amazon', profile: amazon, offering: 'mead', buffSpell: 'freeze-foes', effectKind: 'frozen', hall: 'gong-hall', buildGoods: { plank: 3, iron: 2, gold: 1 }, ammoGood: 'gems' },
]

describe('complete warfare and religion scenarios across all civilizations (S3-064)', () => {
  test.each(SCENARIOS)('$name earns manna via temple offerings, promotes and recruits a rank-2 soldier, applies priest intervention, captures a tower, and bombards with siege', ({ name, profile, offering, buffSpell, effectKind, hall, buildGoods, ammoGood }) => {
    const map = describeMap(profile, { width: 96, height: 96, base: 'grass', seed: 21, features: [] })
    const p1Settlers = [
      ...Array.from({ length: 14 }, (_, i) => ({ profession: 'carrier', x: 28 + (i % 7), y: 28 + Math.floor(i / 7) })),
      { profession: 'priest', x: 40, y: 28 },
      { profession: 'swordsman', x: 34, y: 27, rank: 1 },
      { profession: 'swordsman', x: 35, y: 27, rank: 1 },
      { profession: 'swordsman', x: 36, y: 27, rank: 1 },
      { profession: 'pikeman', x: 34, y: 28, rank: 1 },
      { profession: 'bowman', x: 35, y: 28, rank: 1 },
      { profession: 'thief', x: 34, y: 29 },
    ]
    const p2Settlers = [
      { profession: 'swordsman', x: 56, y: 28, rank: 1 },
      { profession: 'bowman', x: 58, y: 28, rank: 1 },
    ]
    const piles = [
      { good: offering, amount: 8, x: 30, y: 25 },
      { good: offering, amount: 8, x: 31, y: 25 },
      { good: offering, amount: 8, x: 32, y: 25 },
      { good: offering, amount: 8, x: 33, y: 25 },
      { good: 'sword', amount: 2, x: 34, y: 25 },
      ...Object.entries(buildGoods).map(([good, amount], i) => ({ good, amount, x: 35 + i, y: 25 })),
      { good: ammoGood, amount: 8, x: 39, y: 25 },
      { good: ammoGood, amount: 6, x: 40, y: 25 },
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
    const b2 = site(make([{ type: 'small-temple', ...b1 }]), 'small-temple', { x: 22, y: 32 })
    const b3 = site(make([{ type: 'small-temple', ...b1 }, { type: 'small-temple', ...b2 }]), 'barracks', { x: 28, y: 34 })
    const b4 = site(make([{ type: 'small-temple', ...b1 }, { type: 'small-temple', ...b2 }, { type: 'barracks', ...b3 }]), hall, { x: 36, y: 34 })
    const s = make([
      { type: 'small-temple', ...b1 },
      { type: 'small-temple', ...b2 },
      { type: 'barracks', ...b3 },
      { type: hall, ...b4 },
    ])

    // Pause barracks until promotion completes so newly recruited swordsmen enter at rank 2.
    const barracks = [...s.state.buildings.values()].find(b => b.type === 'barracks')!
    order(s, 'suspend', { building: barracks.id, suspended: true })

    // Earn real manna through temple offering consumption (no scripted manna injection!).
    const spellRule = profile.religion!.interventions!.find(i => i.id === buffSpell)!
    const neededManna = profile.religion!.promotions[0]! + spellRule.manna
    until(s, () => (s.state.players[0]!.religion?.manna ?? 0) >= neededManna, 18_000, false)
    expect(s.state.ledger[1]!.consumed[offering]).toBeGreaterThanOrEqual(neededManna)

    // Promote swordsmen using earned manna, then resume barracks and order a real rank-2 swordsman recruitment.
    order(s, 'promote', { profession: 'swordsman' })
    expect(s.state.players[0]!.religion!.levels.swordsman).toBe(1)
    order(s, 'suspend', { building: barracks.id, suspended: false })
    order(s, 'recruit', { profession: 'swordsman', count: 1 })
    until(s, () => [...s.state.settlers.values()].some(p => p.owner === 1 && p.profession === 'swordsman' && p.soldier?.rank === 2), 8_000, false)

    // Queue siege engine while army + priest engage the forward tower.
    const hallBuilding = [...s.state.buildings.values()].find(b => b.type === hall)!
    order(s, 'build-siege', { building: hallBuilding.id })

    const priest = [...s.state.settlers.values()].find(p => p.owner === 1 && p.profession === 'priest')!
    const castle = [...s.state.buildings.values()].find(b => b.owner === 1 && b.type === 'castle')!
    const forwardTower = [...s.state.buildings.values()].find(b => b.owner === 2 && b.x === 57)!
    const rearTower = [...s.state.buildings.values()].find(b => b.owner === 2 && b.x === 66)!

    // Release spare garrisoned soldiers from the castle so the promoted field army marches together.
    const insideCastle = [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier && p.inside === castle.id)
    for (let i = 0; i < insideCastle.length - 1; i++) {
      order(s, 'garrison', { building: castle.id, action: 'release', soldier: insideCastle[i]!.id })
    }
    const thief = [...s.state.settlers.values()].find(p => p.owner === 1 && p.thief)!
    order(s, 'thief', { thief: thief.id, x: 54, y: 28, steal: false })
    const army = [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier && !p.inside).map(p => p.id)
    expect(army.length).toBeGreaterThanOrEqual(4)
    order(s, 'move-soldiers', { soldiers: army, x: 47, y: 28 })
    until(s, () => s.state.players[0]!.visible[forwardTower.y * 96 + forwardTower.x] === 1
      && army.some(id => { const u = s.state.settlers.get(id); return !!u && !u.inside && u.x >= 44 }), 2000, false)

    const isEnemySpell = buffSpell === 'festering-fear' || buffSpell === 'freeze-foes'
    if (isEnemySpell) {
      // Engage the forward tower first so enemy defenders sally out into the field, then curse them.
      order(s, 'attack', { soldiers: army, building: forwardTower.id })
      until(s, () => [...s.state.settlers.values()].some(p => p.owner === 2 && p.soldier && !p.inside), 1200, false)
      const foe = [...s.state.settlers.values()].find(p => p.owner === 2 && p.soldier && !p.inside)!
      order(s, 'cast', { priest: priest.id, spell: buffSpell, x: foe.x, y: foe.y })
      until(s, () => !priest.cast, 1200, false)
    }
    else {
      const ally = [...s.state.settlers.values()].find(p => p.owner === 1 && p.soldier && !p.inside && p.x >= 44)!
      order(s, 'cast', { priest: priest.id, spell: buffSpell, x: ally.x, y: ally.y })
      until(s, () => !priest.cast, 1200, false)
      order(s, 'attack', { soldiers: army, building: forwardTower.id })
    }
    // Assert the intervention actually succeeded, incremented casts, and applied its real combat effect!
    expect(s.state.players[0]!.religion!.casts?.[buffSpell] ?? 0).toBe(1)
    expect(s.state.events.some(e => e.type === 'intervention' && e.player === 1)).toBe(true)
    const affectedSoldiers = [...s.state.settlers.values()].filter(p => p.effects?.some(eff => eff.kind === effectKind && eff.until > s.state.tick))
    expect(affectedSoldiers.length).toBeGreaterThan(0)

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
    const scout = [...s.state.settlers.values()].find(p => p.owner === 1 && p.thief)
    if (scout) order(s, 'thief', { thief: scout.id, x: 63, y: 28, steal: false })
    until(s, () => s.state.players[0]!.visible[rearTower.y * 96 + rearTower.x] === 1, 2000, false)
    order(s, 'attack-siege', { siege: [eng.id], building: rearTower.id })
    until(s, () => !s.state.buildings.has(rearTower.id), 8000, false)

    expect(conserved(s, 1)).toBe(true)
    expect(conserved(s, 2)).toBe(true)
    expect(audit(s.context)).toEqual([])
  })
})
