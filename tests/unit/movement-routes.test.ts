import { expect, test } from 'bun:test'
import { audit, PUBLISHED_RULES, restore, save } from '../../resources/game/engine'
import { neighbours } from '../../resources/game/engine/geometry'
import { movementRoute, route } from '../../resources/game/engine/routing'
import { anchors, order, place, session } from '../fixtures/engine'

test('the legacy crowd shares failed searches and a cold restore keeps every tick intact', async () => {
  const s = restore(await Bun.file(new URL('../fixtures/rest-neutral-tile.json', import.meta.url)).json(), PUBLISHED_RULES)
  s.advance(1)
  expect(s.checksum()).toBe('f5184e9d')
  const failures = s.context.landPaths?.failedMoves
  expect(failures?.size).toBeGreaterThan(0)
  expect(failures?.size).toBeLessThan(12)
  const copy = restore(save(s), PUBLISHED_RULES)
  try {
    expect(copy.context.landPaths?.failedMoves?.size ?? 0).toBe(0)
    for (let i = 1; i < 80; i++) {
      s.advance(1)
      copy.advance(1)
      expect(copy.checksum()).toBe(s.checksum())
    }
    expect(s.checksum()).toBe('ee9fa40a')
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose(); copy.dispose() }
})

test('a failed direct march permits approaching beside the site and clears after demolition', () => {
  const s = session()
  try {
    const id = place(s, 'woodcutter', anchors.west)
    const ctx = s.context
    const from = s.view(1).buildings.find(b => b.type === 'castle')!.door
    const goal = ctx.index.buildingAt.findIndex((b, tile) => b === id && neighbours(s.state.map, tile).some(t => route(ctx, from, t, { territory: 1 }).ok))
    expect(goal).toBeGreaterThan(0)
    const blocked = movementRoute(ctx, from, goal, 1)
    expect(blocked.ok).toBe(false)
    expect(movementRoute(ctx, from, goal, 1)).toBe(blocked)
    expect(movementRoute(ctx, from, goal, 1, true).ok).toBe(true)
    expect(movementRoute(ctx, from, goal, 1, false, 2).ok).toBe(true)
    order(s, 'demolish', { building: id })
    const direct = movementRoute(ctx, from, goal, 1)
    expect(direct.ok).toBe(true)
    expect(direct).toEqual(route(ctx, from, goal, { territory: 1 }))
  }
  finally { s.dispose() }
})

test('an owned-only search cannot prevent a soldier crossing a neutral boundary', () => {
  const s = session()
  try {
    const from = s.view(1).buildings[0]!.door, goal = 80 * s.state.map.width + 80
    expect(movementRoute(s.context, from, goal, 1).ok).toBe(false)
    expect(movementRoute(s.context, from, goal, 0).ok).toBe(true)
  }
  finally { s.dispose() }
})
