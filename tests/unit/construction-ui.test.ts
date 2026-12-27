import { expect, test } from 'bun:test'
import { scene } from '../../resources/game/scene'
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
  }
  finally {
    s.dispose()
  }
})
