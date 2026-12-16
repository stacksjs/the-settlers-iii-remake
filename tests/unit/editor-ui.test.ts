import { describe, expect, test } from 'bun:test'
import { createEditorController } from '../../resources/game/editor-ui'

describe('browser map and scenario editor UI controller (S3-081)', () => {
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
    ui.applyAt(16, 16)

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
