import { describe, expect, test } from 'bun:test'
import { AMAZON_ENGINEERING as amazon, ASIAN_ENGINEERING as asian, EGYPTIAN_ENGINEERING as egyptian, qualificationGaps, ROMAN_ENGINEERING as roman } from '../../resources/game/engine'
import { MANUAL_CONSTRUCTION } from '../../resources/game/engine/manual-construction'

describe('civilization balance, construction asymmetries, and terrain behavior (S3-063)', () => {
  const all = [
    ['roman', roman],
    ['egyptian', egyptian],
    ['asian', asian],
    ['amazon', amazon],
  ] as const

  test('each civilization uses distinct manual wood/stone balances (Egypt stone-heavy, Asia wood-heavy, Rome/Amazon balanced)', () => {
    const costOf = (profile: typeof roman, id: string) => {
      const b = profile.buildings.find(x => x.id === id)!
      return { plank: b.cost.plank ?? 0, stone: b.cost.stone ?? 0 }
    }
    // Egyptians spend more stone than planks on castles & residences; Asians spend more planks than stone.
    expect(costOf(egyptian, 'castle').stone).toBeGreaterThan(costOf(egyptian, 'castle').plank)
    expect(costOf(asian, 'castle').plank).toBeGreaterThan(costOf(asian, 'castle').stone)
    expect(costOf(asian, 'woodcutter').stone).toBe(0)
    expect(costOf(roman, 'castle')).toEqual({ plank: MANUAL_CONSTRUCTION.common.Castle.roman[0], stone: MANUAL_CONSTRUCTION.common.Castle.roman[1] })
    expect(costOf(amazon, 'castle')).toEqual({ plank: MANUAL_CONSTRUCTION.common.Castle.amazon[0], stone: MANUAL_CONSTRUCTION.common.Castle.amazon[1] })
  })

  test('each civilization has its unique temple offering, eight interventions, and faction siege engine', () => {
    expect(roman.religion?.offering).toBe('wine')
    expect(egyptian.religion?.offering).toBe('keg')
    expect(asian.religion?.offering).toBe('liquor')
    expect(amazon.religion?.offering).toBe('mead')

    for (const [, profile] of all) {
      expect(profile.religion?.interventions?.length).toBe(8)
      expect(profile.buildings.filter(b => b.siege).length).toBe(1)
    }
    const spellSets = all.map(([, p]) => new Set(p.religion!.interventions!.map(i => i.id)))
    // Aside from shared Heavenly Presents, each faction has 7 distinct interventions.
    for (let i = 0; i < spellSets.length; i++) {
      for (let j = i + 1; j < spellSets.length; j++) {
        const shared = [...spellSets[i]!].filter(id => spellSets[j]!.has(id))
        expect(shared).toEqual(['heavenly-presents'])
      }
    }
    expect(roman.buildings.find(b => b.siege)?.siege?.kind).toBe('catapult')
    expect(egyptian.buildings.find(b => b.siege)?.siege?.kind).toBe('ballista')
    expect(asian.buildings.find(b => b.siege)?.siege?.kind).toBe('cannon')
    expect(amazon.buildings.find(b => b.siege)?.siege?.kind).toBe('war-gong')
  })

  test('terrain cultivation rules differentiate Roman sloped vines from Asian swamp rice', () => {
    const winery = roman.buildings.find(b => b.id === 'winery')!.workflow
    const rice = asian.buildings.find(b => b.id === 'rice-farm')!.workflow
    expect(winery.kind === 'cultivate' && winery.slope).toBe(2)
    expect(rice.kind === 'cultivate' && rice.ground).toContain('swamp')
    expect(rice.kind === 'cultivate' && rice.ground).toContain('mud-border')
    expect(rice.kind === 'cultivate' && rice.ground).not.toContain('moor')
  })

  test('qualification gaps explicitly surface every unverified and reference-remake placeholder per faction', () => {
    for (const [, profile] of all) {
      const gaps = qualificationGaps(profile)
      expect(gaps.length).toBeGreaterThan(40)
      expect(profile.fidelity).toBe('engineering')
    }
  })
})
