import type { EditorValidationIssue, ScenarioDocument } from './editor'
import { createScenarioEditor, importScenario } from './editor'
import { audit, ROMAN_ENGINEERING } from './engine'

export type EditorTool = 'terrain' | 'elevation' | 'object' | 'deposit' | 'start'

export interface EditorViewState {
  id: string
  name: string
  width: number
  height: number
  tool: EditorTool
  terrainId: string
  elevationDelta: number
  objectId: string | null
  depositGood: string
  brushRadius: number
  activePlayer: number
  canUndo: boolean
  canRedo: boolean
  issues: EditorValidationIssue[]
  status: string
}

export const TERRAIN_COLORS: Record<string, string> = {
  'grass': '#3c7a38',
  'dry-grass': '#8c7a3d',
  'desert': '#c8b468',
  'earth': '#7c5a3c',
  'mountain': '#6b6d70',
  'snow': '#d9e3e8',
  'sand': '#d1c575',
  'flattened': '#326930',
  'river-1': '#3d7be6',
  'water': '#1f54b8',
}

export function createEditorController(initial?: Partial<Pick<ScenarioDocument, 'id' | 'name' | 'author' | 'width' | 'height'>>) {
  let editor = createScenarioEditor(ROMAN_ENGINEERING, {
    id: initial?.id ?? 'custom-valley',
    name: initial?.name ?? 'Custom Settlement Map',
    author: initial?.author ?? 'Mapmaker',
    width: initial?.width ?? 48,
    height: initial?.height ?? 48,
  })
  let tool: EditorTool = 'terrain'
  let terrainId = 'mountain'
  let elevationDelta = 2
  let objectId: string | null = 'tree'
  let depositGood = 'coal'
  let brushRadius = 2
  let activePlayer = 1
  let status = 'Select a brush and click the map preview to edit.'

  const snapshot = (): EditorViewState => ({
    id: editor.doc.id,
    name: editor.doc.name,
    width: editor.doc.width,
    height: editor.doc.height,
    tool,
    terrainId,
    elevationDelta,
    objectId,
    depositGood,
    brushRadius,
    activePlayer,
    canUndo: editor.canUndo,
    canRedo: editor.canRedo,
    issues: editor.validate(),
    status,
  })

  return {
    get doc(): ScenarioDocument { return editor.doc },
    snapshot,
    setTool(next: EditorTool): EditorViewState { tool = next; status = `Active tool: ${next}`; return snapshot() },
    setTerrain(next: string): EditorViewState { terrainId = next; tool = 'terrain'; status = `Terrain brush: ${next}`; return snapshot() },
    setElevationDelta(delta: number): EditorViewState { elevationDelta = delta; tool = 'elevation'; status = `Elevation brush: ${delta > 0 ? `+${delta}` : delta}`; return snapshot() },
    setObject(next: string | null): EditorViewState { objectId = next; tool = 'object'; status = `Object brush: ${next ?? 'erase'}`; return snapshot() },
    setDeposit(good: string): EditorViewState { depositGood = good; tool = 'deposit'; status = `Deposit brush: ${good}`; return snapshot() },
    setRadius(radius: number): EditorViewState { brushRadius = Math.max(0, Math.min(6, Math.floor(radius))); return snapshot() },
    setActivePlayer(playerId: number): EditorViewState { activePlayer = playerId; tool = 'start'; status = `Placing start for Player ${playerId}`; return snapshot() },
    setName(name: string): EditorViewState { editor.doc.name = name.trim() || 'Untitled Scenario'; return snapshot() },

    applyAt(x: number, y: number): EditorViewState {
      try {
        if (tool === 'terrain') editor.paintTerrain(x, y, brushRadius, terrainId)
        else if (tool === 'elevation') editor.sculptElevation(x, y, brushRadius, elevationDelta)
        else if (tool === 'object') editor.placeObject(x, y, objectId)
        else if (tool === 'deposit') editor.setDeposit(x, y, depositGood, 40)
        else if (tool === 'start') editor.setPlayerStart(activePlayer, x, y)
        status = `Applied ${tool} at (${x}, ${y}).`
      }
      catch (err) {
        status = err instanceof Error ? err.message : 'Edit failed.'
      }
      return snapshot()
    },

    undo(): EditorViewState {
      status = editor.undo() ? 'Undid last edit.' : 'Nothing to undo.'
      return snapshot()
    },

    redo(): EditorViewState {
      status = editor.redo() ? 'Redid edit.' : 'Nothing to redo.'
      return snapshot()
    },

    exportJson(): { ok: true, json: string, state: EditorViewState } | { ok: false, error: string, state: EditorViewState } {
      try {
        const json = editor.exportScenario()
        status = `Exported valid scenario (${json.length} bytes).`
        return { ok: true, json, state: snapshot() }
      }
      catch (err) {
        const error = err instanceof Error ? err.message : 'Scenario is invalid.'
        status = error
        return { ok: false, error, state: snapshot() }
      }
    },

    importJson(raw: string): { ok: true, state: EditorViewState } | { ok: false, error: string, state: EditorViewState } {
      try {
        const doc = importScenario(raw, ROMAN_ENGINEERING)
        editor = createScenarioEditor(ROMAN_ENGINEERING, doc)
        status = `Imported "${doc.name}" (${doc.width}x${doc.height}).`
        return { ok: true, state: snapshot() }
      }
      catch (err) {
        const error = err instanceof Error ? err.message : 'Import failed.'
        status = error
        return { ok: false, error, state: snapshot() }
      }
    },

    testPlay(seed = 1): { ok: true, checksum: string, buildings: number, settlers: number, state: EditorViewState } | { ok: false, error: string, state: EditorViewState } {
      try {
        const session = editor.compileToSession(seed)
        session.advance(5)
        const issues = audit(session.context)
        const checksum = session.checksum()
        const buildings = session.state.buildings.size
        const settlers = session.state.settlers.size
        session.dispose()
        if (issues.length) {
          const error = `Audit failed: ${issues.join('; ')}`
          status = error
          return { ok: false, error, state: snapshot() }
        }
        status = `Playability verified: ${buildings} buildings, ${settlers} settlers, checksum ${checksum}.`
        return { ok: true, checksum, buildings, settlers, state: snapshot() }
      }
      catch (err) {
        const error = err instanceof Error ? err.message : 'Scenario failed playability check.'
        status = error
        return { ok: false, error, state: snapshot() }
      }
    },

    renderPreview(canvas: HTMLCanvasElement): void {
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const { width, height, terrain, elevation, objects, deposits, players } = editor.doc
      const cell = Math.max(4, Math.floor(Math.min(canvas.width / width, canvas.height / height)))
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const t = y * width + x
          ctx.fillStyle = TERRAIN_COLORS[terrain[t]!] ?? '#3c7a38'
          ctx.fillRect(x * cell, y * cell, cell, cell)
          if (elevation[t]! > 0) {
            ctx.fillStyle = `rgba(255,255,255,${Math.min(0.35, elevation[t]! * 0.025)})`
            ctx.fillRect(x * cell, y * cell, cell, cell)
          }
          if (objects[t] === 'tree') {
            ctx.fillStyle = '#1b4720'
            ctx.fillRect(x * cell + 1, y * cell + 1, Math.max(2, cell - 2), Math.max(2, cell - 2))
          }
          else if (objects[t] === 'stone') {
            ctx.fillStyle = '#b9bcc2'
            ctx.fillRect(x * cell + 1, y * cell + 1, Math.max(2, cell - 2), Math.max(2, cell - 2))
          }
        }
      }
      for (const dep of deposits) {
        ctx.fillStyle = dep.good === 'goldore' ? '#f0c43c' : dep.good === 'ironore' ? '#d4795a' : '#262626'
        ctx.fillRect(dep.x * cell, dep.y * cell, cell, cell)
      }
      for (const p of players) {
        ctx.fillStyle = p.id === 1 ? '#dc2626' : '#2563eb'
        ctx.fillRect(p.start.x * cell - 2, p.start.y * cell - 2, cell + 4, cell + 4)
      }
    },

    tileFromPoint(canvas: HTMLCanvasElement, clientX: number, clientY: number): { x: number, y: number } | null {
      const rect = canvas.getBoundingClientRect()
      const { width, height } = editor.doc
      const cell = Math.max(4, Math.floor(Math.min(canvas.width / width, canvas.height / height)))
      const scaleX = canvas.width / Math.max(1, rect.width)
      const scaleY = canvas.height / Math.max(1, rect.height)
      const x = Math.floor(((clientX - rect.left) * scaleX) / cell)
      const y = Math.floor(((clientY - rect.top) * scaleY) / cell)
      if (x < 0 || y < 0 || x >= width || y >= height) return null
      return { x, y }
    },
  }
}
