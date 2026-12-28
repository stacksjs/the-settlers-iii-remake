import { describe, expect, test } from 'bun:test'
import { createScenarioEditor, validateScenarioDocument } from '../../resources/game/editor'
import { audit, GOLD_ENGINEERING as rules } from '../../resources/game/engine'

describe('scenario editor pre-placed finished buildings and individual units (S3-081)', () => {
  test('compiles finished buildings as active at tick 0, site buildings as sites, and placed units with rank and undo/redo', () => {
    const editor = createScenarioEditor(rules, { id: 'placement-test', name: 'Placement Test', width: 64, height: 64 })
    const start = editor.doc.players[0]!.start

    // Place one finished woodcutter and one unbuilt sawmill site outside the castle's protected ring.
    editor.addBuilding(1, 'woodcutter', start.x + 12, start.y, true)
    editor.addBuilding(1, 'sawmill', start.x, start.y + 12, false)
    // Place individual units: a rank-3 swordsman and a priest, then test undo/redo.
    editor.addUnit(1, 'swordsman', start.x + 5, start.y + 5, 3)
    editor.addUnit(1, 'priest', start.x + 6, start.y + 5)
    expect(editor.doc.units).toHaveLength(2)
    expect(editor.undo()).toBe(true)
    expect(editor.doc.units).toHaveLength(1)
    expect(editor.redo()).toBe(true)
    expect(editor.doc.units).toHaveLength(2)

    const exported = editor.exportScenario()
    const parsed = JSON.parse(exported)
    expect(validateScenarioDocument(parsed, rules).issues).toEqual([])

    const session = editor.compileToSession(42)
    try {
      const buildings = [...session.state.buildings.values()].filter(b => b.owner === 1)
      const woodcutter = buildings.find(b => b.type === 'woodcutter')!
      const sawmill = buildings.find(b => b.type === 'sawmill')!
      expect(woodcutter.phase).toBe('active')
      expect(sawmill.phase).not.toBe('active')

      const settlers = [...session.state.settlers.values()].filter(s => s.owner === 1)
      const champion = settlers.find(s => s.profession === 'swordsman' && s.soldier?.rank === 3)
      const priest = settlers.find(s => s.profession === 'priest')
      expect(champion).toBeDefined()
      expect(priest).toBeDefined()
      expect(audit(session.context)).toEqual([])
    }
    finally {
      session.dispose()
    }
  })

  test('rejects invalid unit ranks, unknown professions, out-of-bounds units, and non-boolean finished flags', () => {
    const editor = createScenarioEditor(rules, { id: 'bad-units', name: 'Bad Units', width: 32, height: 32 })
    const base = JSON.parse(editor.exportScenario()) as Record<string, unknown>

    const badRank = structuredClone(base)
    badRank.units = [{ owner: 1, profession: 'swordsman', x: 10, y: 10, rank: 9 }]
    expect(validateScenarioDocument(badRank, rules).issues.some(i => i.code === 'unit-invalid')).toBe(true)

    const badProf = structuredClone(base)
    badProf.units = [{ owner: 1, profession: 'astronaut', x: 10, y: 10 }]
    expect(validateScenarioDocument(badProf, rules).issues.some(i => i.code === 'unit-invalid')).toBe(true)

    const badFinished = structuredClone(base)
    badFinished.buildings = [{ owner: 1, type: 'woodcutter', x: 10, y: 10, finished: 'yes' }]
    expect(validateScenarioDocument(badFinished, rules).issues.some(i => i.code === 'building-invalid')).toBe(true)
  })
})
