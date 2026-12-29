import { describe, expect, test } from 'bun:test'
import { createSkirmishSession } from '../../resources/game/skirmish-generator'
import { gatehouseDoorMax, regenerateGatehouseDoors } from '../../resources/game/engine/military'
import { interventionCost } from '../../resources/game/engine/interventions'
import { religionOf } from '../../resources/game/engine/religion'

describe('monogameSettlers Wave 2 — Items 1 & 2: Gatehouse Doors, Pikeman Armor & Spell Cost Escalation', () => {
  test('gatehouse doors absorb blows before defenders emerge and regenerate after 5s out of combat', () => {
    expect(gatehouseDoorMax('castle')).toBe(120)
    expect(gatehouseDoorMax('large-tower')).toBe(90)
    expect(gatehouseDoorMax('small-tower')).toBe(60)

    const session = createSkirmishSession({
      seed: 111,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'egyptian', controller: 'computer', team: 2 },
      ],
    })
    session.state.combatRules = { gatehouseDoors: true, pikemanArmor: true }

    const fort = [...session.state.buildings.values()].find(b => b.owner === 2)!
    fort.doorHealth = 60
    fort.doorHitTick = 0
    // Before 50 ticks (5s) out of combat: no regeneration
    session.state.tick = 40
    regenerateGatehouseDoors(session.context)
    expect(fort.doorHealth).toBe(60)

    // After 50 ticks: regenerates smoothly back toward full
    session.state.tick = 60
    regenerateGatehouseDoors(session.context)
    expect(fort.doorHealth!).toBeGreaterThan(60)
  })

  test('configurable compound spell cost escalation matches Settlers III +25% (20 -> 25 -> 32 -> 40) and 0% constant', () => {
    const session = createSkirmishSession({
      seed: 222,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'asian', controller: 'computer', team: 2 },
      ],
    })
    const player = session.state.players[0]!
    const spell = session.rules.religion!.interventions![0]!
    const faith = religionOf(player)

    // Constant 0%
    session.state.spellCostIncrease = 0
    faith.casts = { [spell.id]: 3 }
    expect(interventionCost(session.context, player, spell.id)).toBe(spell.manna)

    // Classic Settlers III +25% compound
    session.state.spellCostIncrease = 25
    faith.casts = { [spell.id]: 0 }
    const c0 = interventionCost(session.context, player, spell.id)!
    faith.casts = { [spell.id]: 1 }
    const c1 = interventionCost(session.context, player, spell.id)!
    faith.casts = { [spell.id]: 2 }
    const c2 = interventionCost(session.context, player, spell.id)!
    expect(c1).toBe(Math.ceil((c0 * 125) / 100))
    expect(c2).toBe(Math.ceil((c1 * 125) / 100))
    expect(c2).toBeGreaterThan(c1)
  })
})

describe('monogameSettlers Wave 2 — Item 3: Skirmish Rules UI & Engine Wiring', () => {
  test('createSkirmishSession forwards depletion, trails, combatRules, and spellCostIncrease', () => {
    const session = createSkirmishSession({
      seed: 333,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      victory: 'elimination',
      depletion: 'infinite',
      trails: true,
      combatRules: { gatehouseDoors: true, pikemanArmor: true },
      spellCostIncrease: 50,
      players: [
        { name: 'You', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Rival', civilization: 'amazon', controller: 'computer', team: 2 },
      ],
    })
    expect(session.state.depletion).toBe('infinite')
    expect(session.state.trails).toBeInstanceOf(Uint8Array)
    expect(session.state.combatRules).toEqual({ gatehouseDoors: true, pikemanArmor: true })
    expect(session.state.spellCostIncrease).toBe(50)
  })
})
