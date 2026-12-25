import { describe, expect, test } from 'bun:test'
import { createLocalGame, restartLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { compileLocalScenario, createEditorController } from '../../resources/game/editor-ui'

describe('browser map and scenario editor UI controller (S3-081)', () => {
  test('reaches the last tile of a maximum-width map and ignores the empty margin', () => {
    const ui = createEditorController({ width: 256, height: 128 })
    const canvas = {
      width: 384, height: 384,
      getBoundingClientRect: () => ({ left: 12, top: 20, width: 512, height: 512 }),
    } as HTMLCanvasElement
    expect(ui.tileFromPoint(canvas, 523, 275)).toEqual({ x: 255, y: 127 })
    expect(ui.tileFromPoint(canvas, 523, 276)).toBeNull()
    expect(ui.tileFromPoint(canvas, 524, 20)).toBeNull()
  })

  test('applies terrain, elevation, object, deposit, and start brushes with undo/redo, live validation, export/import, and playability verification', () => {
    const ui = createEditorController({ id: 'ui-valley', name: 'UI Valley', width: 48, height: 48 })
    expect(ui.snapshot().issues).toEqual([])

    ui.setTerrain('mountain')
    ui.applyAt(24, 24)
    ui.setElevationDelta(3)
    ui.applyAt(24, 24)
    ui.setDeposit('ironore')
    ui.applyAt(24, 24)
    ui.setObject('tree')
    ui.applyAt(23, 16)

    expect(ui.snapshot().canUndo).toBe(true)
    expect(ui.doc.terrain[24 * 48 + 24]).toBe('mountain')
    expect(ui.doc.elevation[24 * 48 + 24]).toBeGreaterThan(0)
    expect(ui.doc.deposits.length).toBe(1)

    // Painting water on player 1 start triggers a live validation error and blocks export.
    ui.setTerrain('water')
    ui.applyAt(12, 12)
    expect(ui.snapshot().issues.some(i => i.code === 'player-start-terrain')).toBe(true)
    expect(ui.exportJson().ok).toBe(false)

    // Undoing restores validity.
    ui.undo()
    expect(ui.snapshot().issues).toEqual([])

    const exported = ui.exportJson()
    expect(exported.ok).toBe(true)
    if (exported.ok) {
      const imported = ui.importJson(exported.json)
      expect(imported.ok).toBe(true)
    }

    const playCheck = ui.testPlay(19)
    expect(playCheck.ok).toBe(true)
    if (playCheck.ok) {
      expect(playCheck.buildings).toBe(2)
      expect(playCheck.settlers).toBeGreaterThan(0)
    }
  })
})

test('local verification requires exactly one human in seat 1', () => {
  const ui = createEditorController()
  const [first, second] = ui.doc.players
  for (const [a, b] of [['computer', 'human'], ['computer', 'computer'], ['human', 'human']] as const) {
    first!.controller = a
    second!.controller = b
    expect(ui.testPlay()).toMatchObject({ ok: false, error: expect.stringContaining('seat 1') })
  }
})

test('editor import and local play use Egyptian goods and interventions', () => {
  const ui = createEditorController()
  ui.doc.players[1]!.goods.gems = 1
  expect(ui.importJson(JSON.stringify(ui.doc)).ok).toBe(true)
  const session = compileLocalScenario(ui.doc)
  try {
    expect(session.view(2).religion?.interventions.map(i => i.id)).toContain('horus-heat')
  }
  finally { session.dispose() }
})

test('restart restores the editor opening after its starting sites were ordered', async () => {
  const ui = createEditorController()
  ui.doc.buildings.push({ owner: 1, type: 'woodcutter', x: 15, y: 4 })
  const game = createLocalGame(compileLocalScenario(ui.doc))
  const start = game.session.checksum()
  expect(game.session.state.tick).toBe(1)
  await game.rememberOpening()
  game.advance(30)
  const restored = restoreLocalGame(game.save())
  const again = await restartLocalGame(restored, new AbortController().signal)
  expect(again.session.checksum()).toBe(start)
  expect(again.session.view(1).buildings.some(b => b.type === 'woodcutter')).toBe(true)
  for (const g of [game, restored, again]) g.session.dispose()
})

test('verification and local launch report an unplaced building at the castle', () => {
  const ui = createEditorController()
  ui.doc.buildings.push({ owner: 1, type: 'woodcutter', ...ui.doc.players[0]!.start })
  expect(ui.testPlay()).toMatchObject({ ok: false, error: expect.stringContaining('woodcutter') })
  expect(() => compileLocalScenario(ui.doc)).toThrow(/woodcutter/)
})

test('verification reports objects cleared by a castle and starting supplies or settlers without room', () => {
  const ui = createEditorController({ width: 36, height: 36 })
  const player = ui.doc.players[0]!
  ui.setObject('tree')
  ui.applyAt(player.start.x, player.start.y)
  player.goods = { plank: 9999 }
  player.settlers = { carrier: 1000 }
  const result = ui.testPlay()
  expect(result.ok).toBe(false)
  for (const item of ['tree', 'plank', 'carrier']) expect(result.state.status).toContain(item)
})
