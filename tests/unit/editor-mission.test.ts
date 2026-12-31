import { expect, test } from 'bun:test'
import { compileLocalScenario, createEditorController } from '../../resources/game/editor-ui'
import { audit, type MissionDefinition, GOLD_ENGINEERING, PUBLISHED_RULES, verify } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { snapshot } from '../../resources/game/controller'

test('create a two-goal settlement, undo mixed edits, export, restore and win it with identical replay orders', () => {
  const ui = createEditorController()
  const before = JSON.stringify(ui.doc)
  ui.setName('Forest watch')
  ui.setObject('tree')
  ui.applyAt(28, 14)
  ui.setBuilding('woodcutter')
  ui.applyAt(22, 12)
  ui.addGoal({ kind: 'buildings-at-least', player: 1, building: 'woodcutter', count: 1 })
  ui.addGoal({ kind: 'goods-at-least', player: 1, good: 'log', amount: 1 })
  expect(ui.snapshot().goals).toHaveLength(2)
  const after = JSON.stringify(ui.doc)
  for (let i = 0; i < 5; i++) ui.undo()
  expect(JSON.stringify(ui.doc)).toBe(before)
  for (let i = 0; i < 5; i++) ui.redo()
  expect(JSON.stringify(ui.doc)).toBe(after)
  const copy = createEditorController()
  expect(copy.importJson(after).ok).toBe(true)
  expect(copy.snapshot().goals).toHaveLength(2)
  const s = compileLocalScenario(copy.doc)
  const game = createLocalGame(s)
  try {
    game.startRecording()
    expect(snapshot(s, null, '', 1).goalProgress?.value).toContain('0 / 1')
    game.advance(100)
    const saved = restoreLocalGame(game.save())
    try {
      let ticks = 0
      while (s.view(1).mission?.outcome === 'playing' && ticks < 5000) { game.advance(20); ticks += 20 }
      saved.advance(ticks)
      expect(s.view(1).mission?.outcome).toBe('won')
      expect(s.view(1).mission?.objectives.map(o => o.status)).toEqual(['complete', 'complete'])
      expect(saved.session.checksum()).toBe(s.checksum())
      expect(audit(s.context)).toEqual([])
      expect(verify(game.stopRecording()!, PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
    }
    finally { saved.session.dispose() }
  }
  finally { s.dispose() }
})

test('production and stock goals for the same good survive editing, a partial save and replay', () => {
  const ui = createEditorController()
  ui.generate('forest-watch', 41, 2)
  ui.setStock('goods', 'log', 4)
  ui.setObject('tree')
  ui.applyAt(29, 15)
  ui.addGoal({ kind: 'goods-produced', player: 1, good: 'log', amount: 2 })
  expect(ui.snapshot().goals.map(g => g.text)).toContain('Produce log × 2')
  const copy = createEditorController()
  expect(copy.importJson(JSON.stringify(ui.doc)).ok).toBe(true)
  expect(copy.snapshot().goals).toEqual(ui.snapshot().goals)
  const game = createLocalGame(compileLocalScenario(copy.doc))
  const s = game.session
  try {
    game.startRecording()
    game.advance(21)
    expect(s.state.mission?.objectives).toMatchObject({ 'goal-2': 'complete', 'goal-3': 'open' })
    expect(snapshot(s, null, '', 1).stockGoals).toEqual([{ objective: 'goal-3', good: 'log', have: 0, need: 2, production: true }])
    while (!s.state.ledger[1]?.produced.log && s.state.tick < 3000) game.advance(10)
    expect(snapshot(s, null, '', 1).goalProgress?.value).toContain('1 / 2')
    const resumed = restoreLocalGame(game.save())
    try {
      expect(snapshot(resumed.session, null, '', 1).goalProgress?.value).toContain('1 / 2')
      while (s.view(1).mission?.outcome === 'playing' && s.state.tick < 4000) game.advance(20)
      resumed.advance(s.state.tick - resumed.session.state.tick)
      expect(s.view(1).mission?.outcome).toBe('won')
      expect(resumed.session.checksum()).toBe(s.checksum())
      expect(audit(s.context)).toEqual([])
      expect(verify(game.stopRecording()!, PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
    }
    finally { resumed.session.dispose() }
  }
  finally { s.dispose() }
})

test('deadline failure is final, completed goals stay complete, and an invalid goal leaves history untouched', () => {
  const ui = createEditorController()
  ui.addGoal({ kind: 'population-at-least', player: 1, count: 1 })
  ui.addGoal({ kind: 'goods-at-least', player: 1, good: 'gold', amount: 100 })
  ui.setDeadline(1)
  const previous = JSON.stringify(ui.doc.mission)
  ui.addGoal({ kind: 'buildings-at-least', player: 1, building: 'no-such-building', count: 0 })
  expect(JSON.stringify(ui.doc.mission)).toBe(previous)
  ui.undo()
  expect(ui.snapshot().deadline).toBe(0)
  ui.redo()
  const s = compileLocalScenario(ui.doc)
  try {
    s.advance(GOLD_ENGINEERING.tickRate * 60 + 40)
    expect(s.view(1).mission?.outcome).toBe('lost')
    expect(s.view(1).mission?.objectives.map(o => o.status)).toEqual(['complete', 'failed'])
    expect(snapshot(s, null, '', 1).resultLabel).toBe('hud.deadline')
  }
  finally { s.dispose() }
})

test('imported mission scripts remain intact through ordinary edits and can be restored after clearing', () => {
  const ui = createEditorController()
  const mission: MissionDefinition = { id: 'complex', version: 1, objectives: [], triggers: [{ id: 'announce', when: { kind: 'tick-at-least', tick: 40 }, then: [{ kind: 'message', player: 1, text: 'Dawn' }] }] }
  expect(ui.importJson(JSON.stringify({ ...ui.doc, mission })).ok).toBe(true)
  expect(ui.snapshot().advanced).toBe(true)
  ui.addGoal({ kind: 'tick-at-least', tick: 600 })
  expect(ui.doc.mission).toEqual(mission)
  ui.clearMission()
  expect(ui.doc.mission).toBeNull()
  ui.undo()
  expect(ui.doc.mission).toEqual(mission)
})

test('editable resource maps for every generator retain teams, factions and stock in local games', () => {
  const ui = createEditorController()
  for (const template of ['continent', 'archipelago', 'highlands', 'riverlands'] as const) {
    ui.generate(template, 41, 4)
    const generated = JSON.stringify(ui.doc)
    expect(ui.doc.players).toHaveLength(4)
    expect(ui.doc.deposits.length).toBeGreaterThan(0)
    expect(ui.doc.objects).toContain('tree')
    ui.setActivePlayer(2)
    ui.configurePlayer({ civilization: 'amazon', team: 1 })
    ui.setStock('goods', 'gold', 2)
    ui.setStock('settlers', 'carrier', 30)
    const updated = JSON.stringify(ui.doc)
    expect(ui.testPlay().ok).toBe(true)
    ui.setStock('goods', 'gold', -1)
    expect(JSON.stringify(ui.doc)).toBe(updated)
    for (let i = 0; i < 3; i++) ui.undo()
    expect(JSON.stringify(ui.doc)).toBe(generated)
    expect(ui.importJson(updated).ok).toBe(true)
    const s = compileLocalScenario(ui.doc)
    try {
      expect(s.state.players[1]?.civilization).toBe('amazon')
      expect(Object.values(s.state.diplomacy ?? {})).toContain('ally')
      expect(s.view(2).goods.gold).toBe(2)
      expect(s.view(2).professions.carrier).toBe(30)
    }
    finally { s.dispose() }
  }
})

test('opening check identifies the rejected site and reports the simulation reason', () => {
  const ui = createEditorController()
  ui.setBuilding('woodcutter')
  ui.applyAt(17, 12)
  expect(ui.testPlay().state.status).toContain('Another building is in the way')
  ui.setBuilding(null)
  ui.applyAt(17, 12)
  expect(ui.testPlay().ok).toBe(true)
  ui.undo()
  expect(ui.testPlay().ok).toBe(false)
})

test('the Forest watch example matches the scenario built through the browser', () => {
  const ui = createEditorController()
  ui.generate('forest-watch', 41, 2)
  const exported = ui.exportJson()
  if (!exported.ok) throw new Error(exported.error)
  expect(Bun.SHA256.hash(exported.json, 'hex')).toBe('d8312f542dc4974a6075c2c8efab50d7562be6508063dae0539317e97cdba1d9')
})

test('a timed defense wins at the deadline, and an earlier impossible deadline is rejected', () => {
  const ui = createEditorController()
  ui.addGoal({ kind: 'tick-at-least', tick: GOLD_ENGINEERING.tickRate * 120 })
  expect(ui.setDeadline(1).deadline).toBe(0)
  expect(ui.setDeadline(2).deadline).toBe(2)
  const s = compileLocalScenario(ui.doc)
  try {
    s.advance(GOLD_ENGINEERING.tickRate * 120)
    expect(s.view(1).mission?.outcome).toBe('playing')
    s.advance(1)
    expect(s.view(1).mission?.outcome).toBe('won')
    expect(s.state.mission?.fired).not.toContain('deadline')
  }
  finally { s.dispose() }
})

test('imports reject overlapping deposits and player names that would break restore without changing the map', () => {
  const ui = createEditorController()
  const before = JSON.stringify(ui.doc)
  const dep = { good: 'goldore', amount: 40, x: 15, y: 25 }
  expect(ui.importJson(JSON.stringify({ ...ui.doc, deposits: [dep, dep] })).ok).toBe(false)
  const players = ui.doc.players.map(p => ({ ...p, name: 'a'.repeat(65) }))
  expect(ui.importJson(JSON.stringify({ ...ui.doc, players })).ok).toBe(false)
  expect(JSON.stringify(ui.doc)).toBe(before)
})
