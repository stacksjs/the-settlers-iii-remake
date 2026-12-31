import { describe, expect, it } from 'bun:test'
import { computeFightingPower, diagnoseSupplyChains, EconomyTimeline, sparklinePoints } from '@stacksjs/ts-game-engine/analysis/analytics'
import { evaluateBlueprints } from '../../resources/game/blueprints'
import { catalog, newSession } from '../../resources/game/controller'

describe('fighting power, supply-chain advisor, economy timeline, and blueprints', () => {
  it('computes real Kampfkraft fighting power from world state and wealth rules', () => {
    const session = newSession(42, 'roman')
    const power = computeFightingPower(session, 1)
    expect(power.homePercent).toBeGreaterThanOrEqual(50)
    expect(power.foreignPercent).toBeGreaterThanOrEqual(40)
    expect(power.basePercent).toBeGreaterThanOrEqual(50)
    expect(power.goldBonusPercent).toBeGreaterThanOrEqual(0)
    expect(power.homeGroundBonusPercent).toBe(Math.max(0, power.homePercent - power.foreignPercent))
    expect(power.good).toBe('gold')
    expect(power.goldAvailable).toBeGreaterThanOrEqual(0)
    session.dispose()
  })

  it('diagnoses missing starter chains and provides actionable remedies', () => {
    const session = newSession(42, 'roman')
    const chains = diagnoseSupplyChains(session, 1)
    expect(chains.length).toBeGreaterThanOrEqual(4)
    const timber = chains.find(c => c.id === 'timber')
    expect(timber?.status).toBe('missing')
    expect(timber?.action?.kind).toBe('build')
    expect(timber?.action && 'building' in timber.action ? timber.action.building : null).toBe('woodcutter')
    session.dispose()
  })

  it('records economy timeline samples and generates normalized SVG polyline coordinates', () => {
    const session = newSession(42, 'roman')
    const timeline = new EconomyTimeline(10, 8)
    timeline.record(session, 1)
    expect(timeline.list().length).toBe(1)
    expect(timeline.list()[0]?.population).toBeGreaterThan(0)

    const line = sparklinePoints([100, 150, 220, 300], 180, 48, 4)
    expect(line.split(' ').length).toBe(4)
    expect(line.startsWith('4.0,')).toBe(true)
    session.dispose()
  })

  it('evaluates settlement blueprints against live building counts and goods stock', () => {
    const list = evaluateBlueprints(
      catalog,
      { woodcutter: { active: 1, sites: 0 } },
      [{ key: 'plank', amount: 20 }, { key: 'stone', amount: 15 }],
    )
    const timber = list.find(bp => bp.id === 'timber-starter')
    expect(timber).toBeDefined()
    expect(timber?.completed).toBe(1)
    expect(timber?.total).toBe(3)
    expect(timber?.nextBuilding).toBe('forester')
  })
})
