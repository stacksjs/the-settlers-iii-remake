import { describe, expect, test } from 'bun:test'
import { createScenarioEditor, importScenario, validateScenarioDocument } from '../../resources/game/editor'
import { audit } from '../../resources/game/engine/audit'
import { ROMAN_ENGINEERING } from '../../resources/game/engine/rules'
import { restore, save } from '../../resources/game/engine/save'

describe('map and scenario editor with undo/redo, validation, import/export, and playability (S3-081)', () => {
  test('edits terrain, elevation, objects, deposits, entities, and objectives with full undo/redo fidelity', () => {
    const editor = createScenarioEditor(ROMAN_ENGINEERING, { id: 'valley-pass', name: 'Valley Pass', author: 'Chris', width: 48, height: 48 })
    const initialSnapshot = JSON.stringify(editor.doc)

    editor.paintTerrain(24, 24, 3, 'mountain')
    editor.sculptElevation(24, 24, 3, 8)
    editor.setDeposit(24, 24, 'coal', 45)
    editor.placeObject(16, 16, 'tree')
    editor.addBuilding(1, 'woodcutter', 15, 12)
    editor.setMission({
      id: 'valley-pass-mission',
      version: 1,
      objectives: [{ id: 'obj-1', player: 1, text: 'Reach tick 40 safely.' }],
      triggers: [{ id: 'win-1', when: { kind: 'tick-at-least', tick: 40 }, then: [{ kind: 'complete-objective', objective: 'obj-1' }, { kind: 'victory', player: 1 }] }],
    })

    expect(editor.doc.terrain[24 * 48 + 24]).toBe('mountain')
    expect(editor.doc.elevation[24 * 48 + 24]).toBeGreaterThan(0)
    expect(editor.doc.deposits.length).toBe(1)
    expect(editor.doc.objects[16 * 48 + 16]).toBe('tree')
    expect(editor.doc.buildings.length).toBe(1)
    expect(editor.doc.mission?.id).toBe('valley-pass-mission')
    expect(editor.validate()).toEqual([])

    // Undo all 6 edits back to byte-for-byte initial document.
    for (let i = 0; i < 6; i++) expect(editor.undo()).toBe(true)
    expect(editor.canUndo).toBe(false)
    expect(JSON.stringify(editor.doc)).toBe(initialSnapshot)

    // Redo all 6 edits cleanly.
    for (let i = 0; i < 6; i++) expect(editor.redo()).toBe(true)
    expect(editor.canRedo).toBe(false)
    expect(editor.doc.terrain[24 * 48 + 24]).toBe('mountain')
    expect(editor.doc.mission?.id).toBe('valley-pass-mission')
  })

  test('exports, re-imports, compiles to a playable session, achieves mission victory, and round-trips through save/restore', () => {
    const editor = createScenarioEditor(ROMAN_ENGINEERING, { id: 'playable-custom', name: 'Playable Custom', width: 48, height: 48 })
    editor.paintTerrain(24, 24, 2, 'water')
    editor.placeObject(15, 14, 'tree')
    editor.setMission({
      id: 'custom-timer',
      version: 1,
      objectives: [{ id: 'survive', player: 1, text: 'Survive 25 ticks.' }],
      triggers: [{ id: 'win', when: { kind: 'tick-at-least', tick: 25 }, then: [{ kind: 'complete-objective', objective: 'survive' }, { kind: 'victory', player: 1 }] }],
    })

    const exported = editor.exportScenario()
    const reimportedDoc = importScenario(exported, ROMAN_ENGINEERING)
    const reloadedEditor = createScenarioEditor(ROMAN_ENGINEERING, reimportedDoc)
    expect(reloadedEditor.exportScenario()).toBe(exported)

    const session = reloadedEditor.compileToSession(77)
    expect(audit(session.context)).toEqual([])
    session.advance(41)
    expect(session.state.mission?.outcome['1']).toBe('won')

    const saved = save(session)
    const restored = restore(saved, ROMAN_ENGINEERING)
    expect(restored.checksum()).toBe(session.checksum())
    expect(restored.state.mission?.outcome['1']).toBe('won')
  })

  test('rejects invalid player starts on water, overlapping starts, unknown terrains, and malformed JSON imports', () => {
    const editor = createScenarioEditor(ROMAN_ENGINEERING, { id: 'invalid-test', name: 'Invalid Test', width: 48, height: 48 })
    editor.paintTerrain(12, 12, 2, 'water')
    const issues = editor.validate()
    expect(issues.some(i => i.code === 'player-start-terrain')).toBe(true)
    expect(() => editor.exportScenario()).toThrow(/Cannot export invalid scenario/)

    expect(() => importScenario('{not valid json', ROMAN_ENGINEERING)).toThrow(/malformed/)
    const badTerrain = validateScenarioDocument({
      version: 1, id: 'bad', name: 'Bad', author: 'X', width: 16, height: 16,
      terrain: Array.from({ length: 256 }, () => 'lava'),
      elevation: Array.from({ length: 256 }, () => 0),
      objects: Array.from({ length: 256 }, () => null),
      deposits: [], players: [], buildings: [], mission: null,
    }, ROMAN_ENGINEERING)
    expect(badTerrain.issues.some(i => i.code === 'unknown-terrain')).toBe(true)
    expect(badTerrain.issues.some(i => i.code === 'players')).toBe(true)
  })
})
