import type { EditorValidationIssue, MapBalanceReport, ScenarioDocument, ScenarioPlayer, SymmetryMode } from './editor'
import { createScenarioEditor, importScenario } from './editor'
import type { ScenarioEventTrigger, ScenarioGoal } from './editor-mission'
import { eventTriggerText, goalText, readGoals, scenarioMission } from './editor-mission'
import { paletteRGB } from './player-colors'
import { RACES } from './engine/faction-names'
import { generateSkirmishMap, RESOURCE_PRESETS, type SkirmishTemplate } from './skirmish-generator'
import { goodName } from './good-icons'
import type { Session } from './engine/runtime'
import { audit, economicAI, restore, save, stepAI } from './engine/runtime'
import { GOLD_ENGINEERING } from './engine/current-profiles'

// A synchronous write is required before leaving the editor. The reactive
// storage composable logs quota errors without reporting them to the caller.
const pendingScenarioKey = 'settlers-pending-scenario'

export function stageScenario(json: string): void {
  sessionStorage.setItem(pendingScenarioKey, json)
  try { sessionStorage.setItem('settlers-last-reviewed', json) }
  catch { /* The pending scenario has priority when storage is full. */ }
}

export function reviewedScenario(): string | null {
  try { return sessionStorage.getItem('settlers-last-reviewed') }
  catch { return null }
}

export function takeScenario(): string | null {
  const json = sessionStorage.getItem(pendingScenarioKey)
  if (json !== null) sessionStorage.removeItem(pendingScenarioKey)
  return json
}

export function compileLocalScenario(doc: ScenarioDocument, seed = 1): Session {
  if (doc.players[0]?.controller !== 'human' || doc.players.slice(1).some(p => p.controller !== 'computer'))
    throw new Error('Local play requires a human in seat 1 and computers in all other seats.')
  const session = createScenarioEditor(GOLD_ENGINEERING, doc).compileToSession(seed)
  const skipped = Object.entries(session.skipped)
  if (skipped.length) {
    const siteBuildings = doc.buildings.filter(b => !b.finished)
    const reasons = session.state.results.filter(r => !r.ok).map(r => {
      const site = siteBuildings[r.seq - 1]
      return site ? `${site.type} (${site.x}, ${site.y}) - ${r.reason}` : r.reason
    })
    session.dispose()
    throw new Error(`Could not place ${skipped.map(([item, count]) => `${count} × ${item}`).join(', ')}. ${reasons.join(' ') || 'Check the starting areas.'}`)
  }
  session.identity.content = { id: 'custom-scenario', digest: `seed:${seed}` }
  return session
}

export type EditorTemplate = SkirmishTemplate | 'blank' | 'forest-watch'

function generatedScenario(template: EditorTemplate, seed: number, count: number): ScenarioDocument {
  if (template === 'blank' || template === 'forest-watch') {
    const doc = createScenarioEditor(GOLD_ENGINEERING, {
      width: 48, height: 48, id: 'custom-valley', name: 'Custom Settlement Map', author: 'Mapmaker',
    }).doc
    if (template === 'forest-watch') {
      doc.name = 'Forest watch'
      doc.objects[14 * doc.width + 28] = 'tree'
      doc.buildings.push({ owner: 1, type: 'woodcutter', x: 22, y: 12 })
      doc.mission = scenarioMission([
        { kind: 'buildings-at-least', player: 1, building: 'woodcutter', count: 1 },
        { kind: 'goods-at-least', player: 1, good: 'log', amount: 1 },
      ], 3)
    }
    return doc
  }
  if (!Number.isInteger(count) || count < 2 || count > 4) throw new Error('Choose 2 to 4 players.')
  const players: ScenarioPlayer[] = RACES.slice(0, count).map((civilization, i) => ({
    id: i + 1, name: `Player ${i + 1}`, civilization, controller: i ? 'computer' : 'human', team: i + 1,
    start: { x: 0, y: 0 }, ...structuredClone(RESOURCE_PRESETS.medium),
  }))
  const rules = GOLD_ENGINEERING
  const { map, starts } = generateSkirmishMap(rules, { players, template, seed, size: 'small', victory: 'elimination', resources: 'medium' })
  for (const p of players) p.start = starts[p.id - 1]!
  const deposits: ScenarioDocument['deposits'] = []
  map.resource.forEach((n, i) => {
    if (n) deposits.push({ x: i % map.width, y: Math.floor(i / map.width), amount: map.resourceAmount[i]!, good: rules.goods[n - 1]! })
  })
  return {
    version: 1, id: `${template}-${seed}`, author: 'Mapmaker', name: `${template[0]!.toUpperCase()}${template.slice(1)} ${seed}`,
    width: map.width, height: map.height, players, buildings: [], deposits, mission: null,
    terrain: Array.from(map.terrain, n => rules.terrain[n]!.id),
    objects: Array.from(map.object, n => n ? rules.objects[n - 1]!.id : null),
    elevation: Array.from(map.elevation),
  }
}

export const editorChoices = {
  terrain: GOLD_ENGINEERING.terrain.map(t => t.id),
  objects: GOLD_ENGINEERING.objects.map(o => o.id),
  professions: GOLD_ENGINEERING.professions.map(p => p.id),
  goods: GOLD_ENGINEERING.goods.map(id => ({ id, name: goodName(id) })),
  races: RACES,
}

export type EditorTool = 'terrain' | 'fill' | 'river' | 'elevation' | 'object' | 'deposit' | 'start' | 'site' | 'unit'

export interface EditorViewState {
  id: string
  name: string
  width: number
  height: number
  tool: EditorTool
  terrainId: string
  elevationDelta: number
  objectId: string | null
  sites: { id: string, name: string }[]
  targets: { id: string, name: string }[]
  buildingId: string | null
  buildingFinished: boolean
  unitProfession: string | null
  unitRank: number
  player: ScenarioPlayer
  players: ScenarioPlayer[]
  buildings: ScenarioDocument['buildings']
  units: NonNullable<ScenarioDocument['units']>
  goals: { index: number, text: string }[]
  events: { index: number, text: string }[]
  brush: string
  advanced: boolean
  deadline: number
  depositAmount: number
  depositGood: string
  brushRadius: number
  symmetry: SymmetryMode
  heatmap: boolean
  activePlayer: number
  canUndo: boolean
  canRedo: boolean
  issues: EditorValidationIssue[]
  balance: MapBalanceReport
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
const RESOLVED_TERRAIN_COLORS = new Map<string, string>()
function terrainColor(id: string): string {
  let color = RESOLVED_TERRAIN_COLORS.get(id)
  if (!color) {
    color = TERRAIN_COLORS[id] ?? TERRAIN_COLORS[id.split('-')[0]!] ?? (id.startsWith('river') ? '#3d7be6' : '#847a51')
    RESOLVED_TERRAIN_COLORS.set(id, color)
  }
  return color
}
const ELEVATION_SHADES = Array.from({ length: 16 }, (_, e) => e > 0 ? `rgba(255,255,255,${Math.min(0.35, e * 0.025)})` : '')
const SITES_BY_CIV = new Map<string, { id: string, name: string }[]>()
function sitesForCiv(civ: string): { id: string, name: string }[] {
  let list = SITES_BY_CIV.get(civ)
  if (!list) {
    list = GOLD_ENGINEERING.buildings
      .filter(b => b.id !== 'castle' && (!b.civilizations || b.civilizations.includes(civ)))
      .map(b => ({ id: b.id, name: b.name }))
    SITES_BY_CIV.set(civ, list)
  }
  return list
}

export function createEditorController(initial?: Partial<Pick<ScenarioDocument, 'id' | 'name' | 'author' | 'width' | 'height'>>) {
  let editor = createScenarioEditor(GOLD_ENGINEERING, {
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
  let buildingId: string | null = 'woodcutter'
  let buildingFinished = false
  let unitProfession: string | null = 'swordsman'
  let unitRank = 1
  let depositAmount = 40
  let depositGood = 'coal'
  let brushRadius = 2
  let symmetry: SymmetryMode = 'none'
  let heatmap = false
  let riverAnchor: { x: number, y: number } | null = null
  let activePlayer = 1
  let status = 'Select a brush and click the map preview to edit.'
  let previewCache: { canvas: HTMLCanvasElement, doc: ScenarioDocument, revision: number, size: number } | null = null
  const buildingsById = new Map(GOLD_ENGINEERING.buildings.map(b => [b.id, b]))

  function snapshot(): EditorViewState {
    const { goals, events, advanced, deadline } = readGoals(editor.doc.mission)
    const players = structuredClone(editor.doc.players)
    return {
      sites: sitesForCiv(players[activePlayer - 1]!.civilization),
      targets: sitesForCiv(players[0]!.civilization),
      player: players[activePlayer - 1]!,
      players,
      buildings: structuredClone(editor.doc.buildings),
      units: structuredClone(editor.doc.units ?? []),
      goals: goals.map((g, index) => ({ index, text: goalText(g) })),
      events: events.map((ev, index) => ({ index, text: eventTriggerText(ev) })),
      brush: {
        start: `Player ${activePlayer} start`,
        site: buildingId ? `P${activePlayer} · ${buildingId}${buildingFinished ? ' (pre-built)' : ''}` : 'Remove site',
        unit: unitProfession ? `P${activePlayer} · ${unitProfession} (R${unitRank})` : 'Remove unit',
        terrain: `${terrainId} · radius ${brushRadius}`,
        fill: `Flood fill · ${terrainId}`,
        river: riverAnchor ? `River from (${riverAnchor.x}, ${riverAnchor.y}) — click destination` : `River brush · click start tile`,
        elevation: `Height ${elevationDelta} · radius ${brushRadius}`,
        object: objectId ?? 'Erase object',
        deposit: depositAmount ? `${depositGood} × ${depositAmount}` : 'Erase deposit',
      }[tool],
      advanced,
      deadline,
      depositAmount,
      buildingId,
      buildingFinished,
      unitProfession,
      unitRank,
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
      symmetry,
      heatmap,
      activePlayer,
      canUndo: editor.canUndo,
      canRedo: editor.canRedo,
      issues: editor.validate(),
      balance: editor.analyzeBalance(),
      status,
    }
  }

  function edit(message: string, change: () => void): EditorViewState {
    try { change(); status = message }
    catch (err) { status = err instanceof Error ? err.message : 'Edit failed.' }
    return snapshot()
  }

  function objectives(change: (goals: ScenarioGoal[], events: ScenarioEventTrigger[]) => void, minutes?: number) {
    return edit('Updated mission objectives.', () => {
      const { advanced, goals, events, deadline } = readGoals(editor.doc.mission)
      if (advanced) throw new Error('Clear the imported script before creating new objectives.')
      change(goals, events)
      editor.setMission(scenarioMission(goals, minutes ?? deadline, events))
    })
  }

  return {
    get doc(): ScenarioDocument { return editor.doc },
    snapshot,
    generate(template: EditorTemplate, seed: number, count: number) {
      return edit('New map ready. Choose a brush or add an objective.', () => {
        editor = createScenarioEditor(GOLD_ENGINEERING, generatedScenario(template, seed, count))
        activePlayer = 1
        tool = 'terrain'
      })
    },
    setTool(next: EditorTool): EditorViewState { tool = next; status = `Active tool: ${next}`; return snapshot() },
    setTerrain(next: string): EditorViewState { terrainId = next; tool = 'terrain'; status = `Terrain brush: ${next}`; return snapshot() },
    setElevationDelta(delta: number): EditorViewState { elevationDelta = delta; tool = 'elevation'; status = `Elevation brush: ${delta > 0 ? `+${delta}` : delta}`; return snapshot() },
    setObject(next: string | null): EditorViewState { objectId = next; tool = 'object'; status = `Object brush: ${next ?? 'erase'}`; return snapshot() },
    setDeposit(good: string, amount = 40): EditorViewState {
      return edit(amount ? `Place ${amount} × ${good}.` : 'Erase a deposit.', () => {
        if (!Number.isInteger(amount) || amount < 0 || amount > 65535) throw new Error('Enter a quantity from 0 to 65535.')
        depositGood = good
        depositAmount = amount
        tool = 'deposit'
      })
    },
    removeSite(x: number, y: number) { return edit('Removed building site.', () => editor.removeBuilding(x, y)) },
    setBuilding(id: string | null, finished?: boolean): EditorViewState {
      buildingId = id
      if (finished !== undefined) buildingFinished = finished
      tool = 'site'
      status = id ? `Place a ${buildingFinished ? 'pre-built ' : ''}${id} for player ${activePlayer}.` : 'Erase a building site.'
      return snapshot()
    },
    setBuildingFinished(finished: boolean): EditorViewState {
      buildingFinished = finished
      status = finished ? 'Buildings placed will start completed and active.' : 'Buildings placed will start as construction sites.'
      return snapshot()
    },
    setUnit(profession: string | null, rank = unitRank): EditorViewState {
      unitProfession = profession
      unitRank = Math.max(1, Math.min(3, Math.trunc(rank || 1)))
      tool = 'unit'
      status = profession ? `Place a ${profession} (Rank ${unitRank}) for player ${activePlayer}.` : 'Erase a placed unit.'
      return snapshot()
    },
    removeUnit(x: number, y: number) { return edit('Removed placed unit.', () => editor.removeUnit(x, y)) },
    beginStroke(): void { editor.beginBatch(`stroke:${tool}`) },
    endStroke(): EditorViewState { editor.endBatch(); return snapshot() },
    addGoal(goal: ScenarioGoal) { return objectives(goals => goals.push(goal)) },
    removeGoal(index: number) { return objectives(goals => goals.splice(index, 1)) },
    addEventTrigger(trigger: ScenarioEventTrigger) { return objectives((_goals, events) => events.push(trigger)) },
    removeEventTrigger(index: number) { return objectives((_goals, events) => events.splice(index, 1)) },
    setDeadline(minutes: number) { return objectives(() => {}, minutes) },
    clearMission() { return edit('Cleared mission. Undo to restore it.', () => editor.setMission(null)) },
    configurePlayer(patch: Parameters<typeof editor.configurePlayer>[1]) {
      return edit(`Updated player ${activePlayer}.`, () => editor.configurePlayer(activePlayer, patch))
    },
    setStock(group: 'goods' | 'settlers', id: string, quantity: number) {
      return edit(`Updated starting ${group}.`, () => {
        const counts = { ...editor.doc.players[activePlayer - 1]![group], [id]: quantity }
        if (quantity === 0) delete counts[id]
        editor.configurePlayer(activePlayer, { [group]: counts })
      })
    },
    setRadius(radius: number): EditorViewState { brushRadius = Math.max(0, Math.min(6, Math.floor(radius))); return snapshot() },
    setSymmetry(mode: SymmetryMode): EditorViewState {
      symmetry = mode
      const labels: Record<SymmetryMode, string> = { none: 'Symmetry brush off.', 'mirror-x': 'Symmetry brush: East-West Mirror.', 'mirror-y': 'Symmetry brush: North-South Mirror.', 'mirror-180': 'Symmetry brush: 180° Mirror.', quad: 'Symmetry brush: 4-Way Quad.' }
      status = labels[mode]
      return snapshot()
    },
    setFloodFill(): EditorViewState { tool = 'fill'; riverAnchor = null; status = `Click any tile to flood-fill contiguous terrain with ${terrainId}.`; return snapshot() },
    setRiverTool(): EditorViewState { tool = 'river'; riverAnchor = null; status = 'River brush active: click start tile, then click end tile to carve a river with sandy banks.'; return snapshot() },
    toggleHeatmap(): EditorViewState { heatmap = !heatmap; status = heatmap ? 'Resource & mineral density heatmap enabled.' : 'Resource heatmap hidden.'; return snapshot() },
    autoBeautify(): EditorViewState {
      const changed = editor.autoBeautifyTerrain()
      status = changed > 0 ? `Auto-beautified ${changed} coastline & elevation tiles (Ctrl+Z to undo).` : 'Terrain is already smooth and shores are blended.'
      return snapshot()
    },
    sculptPreset(preset: 'archipelago' | 'mountain-pass' | 'desert-oasis' | 'king-of-the-hill'): EditorViewState {
      const changed = editor.sculptPreset(preset)
      status = changed > 0 ? `Sculpted ${preset} landscape (${changed} tiles updated; Ctrl+Z reverts).` : `Map already matches ${preset}.`
      return snapshot()
    },
    autoBalanceStarts(): EditorViewState {
      const changed = editor.autoBalanceStarts()
      status = `Balanced starting timber, stone, and ore veins across all ${editor.doc.players.length} seats (${changed} updates).`
      return snapshot()
    },
    setActivePlayer(playerId: number): EditorViewState { if (!editor.doc.players[playerId - 1]) return snapshot(); activePlayer = playerId; tool = 'start'; status = `Placing start for Player ${playerId}`; return snapshot() },
    setName(name: string): EditorViewState { return edit('Map renamed.', () => editor.setName(name)) },

    applyAt(x: number, y: number): EditorViewState {
      try {
        if (tool === 'terrain') editor.paintTerrain(x, y, brushRadius, terrainId, symmetry)
        else if (tool === 'fill') {
          const filled = editor.floodFillTerrain(x, y, terrainId, symmetry)
          status = filled ? `Flood-filled ${filled} tiles with ${terrainId}.` : 'Tile is already that terrain.'
          return snapshot()
        }
        else if (tool === 'river') {
          if (!riverAnchor) {
            riverAnchor = { x, y }
            status = `River start pinned at (${x}, ${y}). Click a second tile to carve the channel.`
            return snapshot()
          }
          const carved = editor.carveRiverPath(riverAnchor, { x, y }, Math.max(1, Math.min(3, brushRadius || 1)), symmetry)
          riverAnchor = null
          status = carved ? `Carved river channel (${carved} tiles updated, Ctrl+Z to undo).` : 'River channel made no changes.'
          return snapshot()
        }
        else if (tool === 'elevation') editor.sculptElevation(x, y, brushRadius, elevationDelta, symmetry)
        else if (tool === 'object') editor.placeObject(x, y, objectId, symmetry)
        else if (tool === 'deposit') editor.setDeposit(x, y, depositGood, depositAmount, symmetry)
        else if (tool === 'site') {
          if (buildingId) editor.addBuilding(activePlayer, buildingId, x, y, buildingFinished)
          else editor.removeBuilding(x, y)
        }
        else if (tool === 'unit') {
          if (unitProfession) editor.addUnit(activePlayer, unitProfession, x, y, unitRank)
          else editor.removeUnit(x, y)
        }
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
        const doc = importScenario(raw, GOLD_ENGINEERING)
        editor = createScenarioEditor(GOLD_ENGINEERING, doc)
        activePlayer = 1
        tool = 'terrain'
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
      let session: Session | undefined
      try {
        session = compileLocalScenario(editor.doc, seed)
        const buildings = session.state.buildings.size
        const settlers = session.state.settlers.size
        const aiDrivers = session.state.players
          .filter(p => p.controller === 'computer')
          .map(p => ({ ai: economicAI(p.id), seq: { next: 0 } }))
        for (let t = 0; t < 40; t++) {
          for (let i = 0; i < aiDrivers.length; i++) stepAI(session, aiDrivers[i]!.ai, aiDrivers[i]!.seq)
          session.advance(1)
        }
        const restored = restore(JSON.parse(JSON.stringify(save(session))), [GOLD_ENGINEERING])
        try {
          if (restored.checksum() !== session.checksum()) throw new Error('The opening changed after restoring a save.')
        }
        finally { restored.dispose() }
        const issues = audit(session.context)
        const checksum = session.checksum()
        if (issues.length) {
          const error = `Audit failed: ${issues.join('; ')}`
          status = error
          return { ok: false, error, state: snapshot() }
        }
        status = `Opening and save verified. ${buildings} buildings, ${settlers} settlers, checksum ${checksum}.`
        return { ok: true, checksum, buildings, settlers, state: snapshot() }
      }
      catch (err) {
        const error = err instanceof Error ? err.message : 'Scenario failed playability check.'
        status = error
        return { ok: false, error, state: snapshot() }
      }
      finally { session?.dispose() }
    },

    inspect(x: number, y: number): string {
      const d = editor.doc
      const i = y * d.width + x
      if (x < 0 || x >= d.width || y < 0 || y >= d.height) return 'Outside the map'
      const dep = d.deposits.find(p => p.x === x && p.y === y)
      const start = d.players.find(p => p.start.x === x && p.start.y === y)
      const site = d.buildings.find(p => p.x === x && p.y === y)
      const unit = d.units?.find(u => u.x === x && u.y === y)
      return [d.terrain[i], `height ${d.elevation[i]}`, d.objects[i], dep && `${dep.good} × ${dep.amount}`, start && `P${start.id} castle`, site && `P${site.owner} ${site.type}`, unit && `P${unit.owner} ${unit.profession}`].filter(Boolean).join(' · ')
    },

    renderPreview(canvas: HTMLCanvasElement, cursor?: { x: number, y: number }): void {
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const { width, height, terrain, elevation, objects, deposits, players, buildings, units } = editor.doc
      // Keep whole pixels for each brush mark, even on a 256-tile map.
      // CSS scales the square preview to the available space.
      const side = Math.max(width, height)
      const cell = Math.max(4, Math.ceil(864 / side))
      const px = side * cell
      if (canvas.width !== px) canvas.width = px
      if (canvas.height !== px) canvas.height = px

      const drawBase = (target: CanvasRenderingContext2D): void => {
        target.clearRect(0, 0, px, px)
        let lastFill = ''
        const setFill = (color: string): void => {
          if (lastFill !== color) { target.fillStyle = color; lastFill = color }
        }
        for (let y = 0; y < height; y++) {
          const row = y * width, py = y * cell
          for (let x = 0; x < width; x++) {
            setFill(terrainColor(terrain[row + x]!))
            target.fillRect(x * cell, py, cell, cell)
          }
        }
        for (let y = 0; y < height; y++) {
          const row = y * width, py = y * cell
          for (let x = 0; x < width; x++) {
            const e = elevation[row + x]!
            if (e > 0) {
              setFill(ELEVATION_SHADES[e] ?? `rgba(255,255,255,${Math.min(0.35, e * 0.025)})`)
              target.fillRect(x * cell, py, cell, cell)
            }
          }
        }
        if (cell > 12) {
          setFill('rgba(15,36,24,.11)')
          const gridW = width * cell, gridH = height * cell
          for (let y = 0; y < height; y++) target.fillRect(0, y * cell, gridW, 1)
          for (let x = 0; x < width; x++) target.fillRect(x * cell, 0, 1, gridH)
        }
        const objSize = Math.max(2, cell - 2)
        for (let y = 0; y < height; y++) {
          const row = y * width, py = y * cell + 1
          for (let x = 0; x < width; x++) {
            const obj = objects[row + x]
            if (!obj) continue
            setFill(obj === 'tree' || obj === 'sapling' ? '#1b4720' : obj === 'stone' ? '#b9bcc2' : '#c9b950')
            target.fillRect(x * cell + 1, py, objSize, objSize)
          }
        }
        for (const dep of deposits) {
          setFill(dep.good === 'goldore' ? '#f0c43c' : dep.good === 'ironore' ? '#d4795a' : dep.good === 'gems' ? '#38bdf8' : dep.good === 'sulfur' ? '#d4e157' : '#262626')
          target.fillRect(dep.x * cell, dep.y * cell, cell, cell)
        }
        const plot = (name: string, owner: number, x: number, y: number) => {
          const rule = buildingsById.get(name)!
          const rgb = paletteRGB(owner - 1).join(',')
          setFill(`rgba(${rgb},0.32)`)
          for (const [dx, dy] of rule.footprint) target.fillRect((x + dx) * cell, (y + dy) * cell, cell, cell)
          const size = name === 'castle' ? 40 : 25
          const cx = (x + 0.5) * cell, cy = (y + 0.5) * cell
          setFill('#142b23')
          target.fillRect(cx - size / 2, cy - size / 2, size, size)
          target.lineWidth = 4
          target.strokeStyle = `rgb(${rgb})`
          target.strokeRect(cx - size / 2, cy - size / 2, size, size)
          target.font = `bold ${size * 0.72}px sans-serif`
          target.textAlign = 'center'
          target.textBaseline = 'middle'
          setFill('#fff7da')
          target.fillText(name === 'castle' ? String(owner) : name[0]!.toUpperCase(), cx, cy + 1)
        }
        for (const p of players) plot('castle', p.id, p.start.x, p.start.y)
        for (const b of buildings) plot(b.type, b.owner, b.x, b.y)
        for (const u of units ?? []) {
          const rgb = paletteRGB(u.owner - 1).join(',')
          const cx = (u.x + 0.5) * cell, cy = (u.y + 0.5) * cell
          const r = Math.max(5, Math.min(12, cell * 0.7))
          target.beginPath(); target.arc(cx, cy, r, 0, Math.PI * 2)
          setFill(`rgb(${rgb})`)
          target.fill()
          target.lineWidth = 2
          target.strokeStyle = '#142b23'
          target.stroke()
          target.font = `bold ${Math.round(r * 1.1)}px sans-serif`
          target.textAlign = 'center'
          target.textBaseline = 'middle'
          setFill('#fff7da')
          target.fillText((u.profession[0] ?? 'U').toUpperCase(), cx, cy + 0.5)
        }
      }

      if (typeof document !== 'undefined') {
        if (!previewCache || previewCache.doc !== editor.doc || previewCache.revision !== editor.revision || previewCache.size !== px) {
          const offscreen = previewCache?.canvas ?? document.createElement('canvas')
          if (offscreen.width !== px) offscreen.width = px
          if (offscreen.height !== px) offscreen.height = px
          const bctx = offscreen.getContext('2d')
          if (bctx) {
            drawBase(bctx)
            previewCache = { canvas: offscreen, doc: editor.doc, revision: editor.revision, size: px }
          }
          else previewCache = null
        }
      }
      if (previewCache && previewCache.doc === editor.doc && previewCache.revision === editor.revision && previewCache.size === px) {
        ctx.clearRect(0, 0, px, px)
        ctx.drawImage(previewCache.canvas, 0, 0)
      }
      else drawBase(ctx)
      if (heatmap) {
        ctx.save()
        for (let y = 0; y < height; y++) {
          const row = y * width
          for (let x = 0; x < width; x++) {
            const obj = objects[row + x]
            if (obj === 'tree') {
              ctx.fillStyle = 'rgba(34, 197, 94, 0.24)'
              ctx.beginPath(); ctx.arc((x + 0.5) * cell, (y + 0.5) * cell, cell * 1.4, 0, Math.PI * 2); ctx.fill()
            }
            else if (obj === 'stone') {
              ctx.fillStyle = 'rgba(203, 213, 225, 0.34)'
              ctx.beginPath(); ctx.arc((x + 0.5) * cell, (y + 0.5) * cell, cell * 1.3, 0, Math.PI * 2); ctx.fill()
            }
          }
        }
        for (const dep of deposits) {
          ctx.fillStyle = dep.good === 'goldore' ? 'rgba(250, 204, 21, 0.42)' : dep.good === 'ironore' ? 'rgba(248, 113, 113, 0.38)' : dep.good === 'gems' ? 'rgba(56, 189, 248, 0.42)' : dep.good === 'sulfur' ? 'rgba(212, 225, 87, 0.42)' : 'rgba(251, 146, 60, 0.36)'
          ctx.beginPath(); ctx.arc((dep.x + 0.5) * cell, (dep.y + 0.5) * cell, cell * 2.1, 0, Math.PI * 2); ctx.fill()
        }
        ctx.restore()
      }
      if (symmetry !== 'none') {
        ctx.save()
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.65)'
        ctx.lineWidth = 2
        ctx.setLineDash([8, 6])
        const midX = (width * cell) / 2, midY = (height * cell) / 2
        ctx.beginPath()
        if (symmetry === 'mirror-x' || symmetry === 'quad') {
          ctx.moveTo(midX, 0); ctx.lineTo(midX, height * cell)
        }
        if (symmetry === 'mirror-y' || symmetry === 'quad') {
          ctx.moveTo(0, midY); ctx.lineTo(width * cell, midY)
        }
        ctx.stroke()
        if (symmetry === 'mirror-180') {
          ctx.setLineDash([])
          ctx.beginPath()
          ctx.arc(midX, midY, Math.max(8, cell * 1.2), 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.restore()
      }
      if (cursor) {
        ctx.lineWidth = 3
        ctx.strokeStyle = '#ffdf86'
        ctx.strokeRect(cursor.x * cell, cursor.y * cell, cell, cell)
      }
    },

    tileFromPoint(canvas: HTMLCanvasElement, clientX: number, clientY: number): { x: number, y: number } | null {
      const rect = canvas.getBoundingClientRect()
      const { width, height } = editor.doc
      const side = Math.max(width, height)
      if (!rect.width || !rect.height) return null
      const x = Math.floor((clientX - rect.left) * side / rect.width)
      const y = Math.floor((clientY - rect.top) * side / rect.height)
      if (x < 0 || y < 0 || x >= width || y >= height) return null
      return { x, y }
    },

    dispose(): void {
      if (previewCache) {
        previewCache.canvas.width = 0
        previewCache.canvas.height = 0
        previewCache = null
      }
    },
  }
}
