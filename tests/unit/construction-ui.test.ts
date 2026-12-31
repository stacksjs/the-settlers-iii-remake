import { expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { scene } from '@stacksjs/ts-game-engine/rendering/scene'
import { workplaces } from '../../resources/game/workplace'
import { anchors, place, session, until } from '../fixtures/engine'

test('construction queue exposes phase, percent, and material delivery summary through leveling and building', () => {
  const s = session({ goods: { plank: 10, stone: 10, hammer: 2, shovel: 2 }, settlers: { carrier: 12 } })
  try {
    const id = place(s, 'woodcutter', anchors.west)
    const initial = workplaces(s, 1, id)
    expect(initial.sites).toHaveLength(1)
    const site0 = initial.sites[0]!
    expect(site0.id).toBe(id)
    expect(['leveling', 'building']).toContain(site0.phase)
    expect(site0.percent).toBeGreaterThanOrEqual(0)
    expect(site0.percent).toBeLessThanOrEqual(100)
    expect(site0.materials).toContain('plank 0/2')

    const snap = snapshot(s, id, '', 1, null, false, true)
    expect(snap.buildingCounts.woodcutter).toEqual({ active: 0, sites: 1 })
    const woodEntry = snap.catalog.find(c => c.id === 'woodcutter')
    expect(woodEntry?.rawCost.plank).toBe(2)

    // Advance until builders start raising the structure or complete it
    until(s, () => {
      const b = s.state.buildings.get(id)
      return !b || b.phase === 'building' || b.phase === 'active'
    }, 400)

    const items = scene(s, { player: 1 })
    const siteItem = items.find(i => i.kind === 'site' && i.entity === id)
    if (siteItem) {
      expect(siteItem.reveal).toBeGreaterThanOrEqual(0)
      expect(siteItem.reveal).toBeLessThanOrEqual(1)
    }

    // Active building with a shortage projects stalled=true for its owner, cleared when paused
    const castle = [...s.state.buildings.values()].find(b => b.owner === 1 && b.type === 'castle')!
    castle.shortage = 'inputs'
    expect(scene(s, { player: 1 }).find(i => i.kind === 'building' && i.entity === castle.id)?.stalled).toBe(true)
    castle.suspended = true
    expect(scene(s, { player: 1 }).find(i => i.kind === 'building' && i.entity === castle.id)?.stalled).toBeUndefined()
  }
  finally {
    s.dispose()
  }
})
