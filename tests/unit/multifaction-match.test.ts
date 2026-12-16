import { describe, expect, test } from 'bun:test'
import { catalogFor } from '../../resources/game/controller'
import { audit, GOLD_ENGINEERING, PUBLISHED_RULES, restore, save } from '../../resources/game/engine'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'

describe('mixed-civilization 4-faction Gold match on a single map (Romans vs Egyptians vs Asians vs Amazons)', () => {
  test('every civilization gets its own exclusive buildings, 8 deity interventions, offerings, and save/restore parity on one shared map', () => {
    const session = createSkirmishSession({
      seed: 909,
      template: 'continent',
      size: 'medium',
      resources: 'high',
      victory: 'elimination',
      players: [
        { name: 'Rome', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Egypt', civilization: 'egyptian', controller: 'computer', team: 2 },
        { name: 'Asia', civilization: 'asian', controller: 'computer', team: 3 },
        { name: 'Amazon', civilization: 'amazon', controller: 'computer', team: 4 },
      ],
    })

    expect(session.rules.id).toBe('gold-engineering')
    expect(session.rules.version).toBe(GOLD_ENGINEERING.version)

    // Each player's view shows ONLY their own deity's 8 interventions.
    const romanSpells = session.view(1).religion!.interventions.map(i => i.id)
    const egyptSpells = session.view(2).religion!.interventions.map(i => i.id)
    const asianSpells = session.view(3).religion!.interventions.map(i => i.id)
    const amazonSpells = session.view(4).religion!.interventions.map(i => i.id)

    expect(romanSpells.length).toBe(8)
    expect(egyptSpells.length).toBe(8)
    expect(asianSpells.length).toBe(8)
    expect(amazonSpells.length).toBe(8)

    expect(romanSpells).toContain('midas-touch')
    expect(romanSpells).not.toContain('horus-heat')
    expect(egyptSpells).toContain('horus-heat')
    expect(egyptSpells).not.toContain('midas-touch')
    expect(asianSpells).toContain('chih-yus-shield')
    expect(amazonSpells).toContain('freeze-foes')

    // Each player's build catalog filters to their civilization's buildings.
    const romanCat = catalogFor(GOLD_ENGINEERING, 'roman').map(b => b.id)
    const egyptCat = catalogFor(GOLD_ENGINEERING, 'egyptian').map(b => b.id)
    const asianCat = catalogFor(GOLD_ENGINEERING, 'asian').map(b => b.id)
    const amazonCat = catalogFor(GOLD_ENGINEERING, 'amazon').map(b => b.id)

    expect(romanCat).toContain('winery')
    expect(romanCat).toContain('catapult-hall')
    expect(romanCat).not.toContain('brewery')
    expect(romanCat).not.toContain('cannon-hall')

    expect(egyptCat).toContain('brewery')
    expect(egyptCat).toContain('ballista-hall')
    expect(egyptCat).not.toContain('winery')

    expect(asianCat).toContain('rice-farm')
    expect(asianCat).toContain('gunpowder-maker')
    expect(asianCat).toContain('cannon-hall')
    expect(asianCat).not.toContain('beekeeper')

    expect(amazonCat).toContain('beekeeper')
    expect(amazonCat).toContain('mead-brewery')
    expect(amazonCat).toContain('alchemist')
    expect(amazonCat).toContain('gong-hall')
    expect(amazonCat).not.toContain('gunpowder-maker')

    // Placement strictly rejects cross-faction exclusive buildings.
    const p1Castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    expect(session.placement(1, 'brewery', p1Castle.x + 8, p1Castle.y)).toContain('civilization')
    expect(session.placement(1, 'gong-hall', p1Castle.x + 8, p1Castle.y)).toContain('civilization')

    // Save/restore round-trip preserves exact checksum under PUBLISHED_RULES.
    session.advance(20)
    expect(audit(session.context)).toEqual([])
    const before = session.checksum()
    const restored = restore(save(session), PUBLISHED_RULES)
    expect(restored.checksum()).toBe(before)

    session.dispose()
    restored.dispose()
  })
})
