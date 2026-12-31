import { expect, test } from 'bun:test'
import { createCampaignSession } from '../../resources/game/campaigns'
import { snapshot, suggestedSite } from '../../resources/game/controller'
import { audit, PUBLISHED_RULES, restore, save, stepAI } from '@stacksjs/ts-game-engine/simulation'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'

// Public site suggestions and player commands exercise a complete generated tutorial.
// Browser input and the original tutorial map have separate coverage.
test('the suggested timber works can complete the tutorial across a save and reload', () => {
  const { session, spec } = createCampaignSession('tutorial')
  const castle = session.view(1).buildings.find(b => b.owner === 1 && b.type === 'castle')!
  let seq = 0
  for (const [building, hint] of [['woodcutter', 'Woodcutter'], ['sawmill', 'Sawmill'], ['storage', 'Storage area']] as const) {
    expect(snapshot(session, null, '', 0).tutorialTip).toContain(hint)
    const site = suggestedSite(session, 1, building, castle)
    expect(site).not.toBeNull()
    expect(session.enqueue({ type: 'build', tick: session.state.tick, player: 1, seq: seq++, building, ...site! })).toBeNull()
    session.advance(1)
  }
  expect(snapshot(session, null, '', 0).tutorialTip).toContain('Transport')
  expect(session.enqueue({ type: 'settings', tick: session.state.tick, player: 1, seq, settings: { stored: ['plank'] } })).toBeNull()
  session.advance(1)
  expect(session.state.results.every(r => r.ok)).toBe(true)
  expect(snapshot(session, null, '', 0).tutorialTip).toContain('Play')

  const opponent = createFullAI(2, { difficulty: spec.opponents[0]!.difficulty })
  const sequence = { next: 1 }
  function play(world: typeof session, seconds: number): void {
    for (let i = 0; i < seconds * world.rules.tickRate; i++) {
      stepAI(world, opponent, sequence)
      world.advance(1)
    }
  }
  for (let i = 0; i < 120; i++) {
    play(session, 1)
    if (session.view(1).mission?.objectives.find(o => o.id === 'build-wood')?.status === 'complete') break
  }
  expect(session.view(1).mission?.objectives.find(o => o.id === 'build-wood')?.status).toBe('complete')
  expect(session.view(1).mission?.outcome).toBe('playing')
  const restored = restore(JSON.parse(JSON.stringify(save(session))), PUBLISHED_RULES)
  expect(restored.checksum()).toBe(session.checksum())
  session.dispose()
  expect(snapshot(restored, null, '', 4).tutorialTip).toContain('/ 57')
  for (let i = 0; i < 120 && restored.view(1).mission?.outcome === 'playing'; i++) play(restored, 1)
  const view = restored.view(1)
  expect(view.goods.plank).toBeGreaterThanOrEqual(57)
  expect(view.mission?.outcome).toBe('won')
  expect(snapshot(restored, null, '', 4).tutorialTip).toBe('')
  expect(audit(restored.context)).toEqual([])
  restored.dispose()
}, 15000)
