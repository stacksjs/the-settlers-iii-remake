import type { Point } from './engine/geometry'
import type { MissionDefinition } from './engine/mission'
import type { RulesProfile } from './engine/rules'
import type { Session, SessionSetup } from './engine/session'
import type { Race as Civilization } from './engine/faction-names'
import type { MapState } from './engine/state'
import { diplomacyKey } from './engine/diplomacy'
import { distance, indexOf, inside } from './engine/geometry'
import { emptyMap, MAX_MAP_SIZE } from './engine/map'
import { validateMission } from './engine/mission'
import { createSession } from './engine/session'

export const SCENARIO_VERSION = 1 as const
export const MAX_EDITOR_DIMENSION = 256
export const MAX_ELEVATION = 15
export const MAX_UNDO_STEPS = 200
/** Bounds on what a player starts with. Engineering limits that keep an imported scenario from asking for unbounded work. */
export const MAX_START_SETTLERS = 1000
export const MAX_START_GOODS = 9999

export type SymmetryMode = 'none' | 'mirror-x' | 'mirror-y' | 'mirror-180' | 'quad'

/** Returns deduplicated in-bounds coordinates for a brush stroke under the chosen symmetry mode. */
export function symmetryPoints(width: number, height: number, x: number, y: number, mode: SymmetryMode): Point[] {
  const candidates: Point[] = [{ x, y }]
  if (mode === 'mirror-x') {
    candidates.push({ x: width - 1 - x, y })
  }
  else if (mode === 'mirror-y') {
    candidates.push({ x, y: height - 1 - y })
  }
  else if (mode === 'mirror-180') {
    candidates.push({ x: width - 1 - x, y: height - 1 - y })
  }
  else if (mode === 'quad') {
    candidates.push(
      { x: width - 1 - x, y },
      { x, y: height - 1 - y },
      { x: width - 1 - x, y: height - 1 - y },
    )
  }
  const seen = new Set<number>()
  const out: Point[] = []
  for (const pt of candidates) {
    if (pt.x < 0 || pt.y < 0 || pt.x >= width || pt.y >= height) continue
    const key = pt.y * width + pt.x
    if (seen.has(key)) continue
    seen.add(key)
    out.push(pt)
  }
  return out
}

export interface ScenarioDeposit {
  x: number
  y: number
  good: string
  amount: number
}

export interface ScenarioPlayer {
  id: number
  name: string
  civilization: Civilization
  controller: 'human' | 'computer'
  team: number
  start: Point
  settlers: Record<string, number>
  goods: Record<string, number>
}

export interface ScenarioBuilding {
  owner: number
  type: string
  x: number
  y: number
  /** When true, the building starts completed and active instead of as a construction site. */
  finished?: boolean
}

export interface ScenarioUnit {
  owner: number
  profession: string
  x: number
  y: number
  /** Optional soldier rank (1..3); ignored for non-soldier professions. */
  rank?: number
}

export interface ScenarioDocument {
  version: typeof SCENARIO_VERSION
  id: string
  name: string
  author: string
  width: number
  height: number
  terrain: string[]
  elevation: number[]
  objects: (string | null)[]
  deposits: ScenarioDeposit[]
  players: ScenarioPlayer[]
  buildings: ScenarioBuilding[]
  /** Optional individually placed settlers or military units on exact tiles. */
  units?: ScenarioUnit[]
  mission: MissionDefinition | null
}

export interface EditorValidationIssue {
  code: string
  message: string
}

export interface SeatBalanceReport {
  player: number
  name: string
  buildableGrass: number
  trees: number
  stones: number
  ores: number
  coastTiles: number
  score: number
  warnings: string[]
}

export interface MapBalanceReport {
  grade: 'A+' | 'A' | 'B' | 'C' | 'D'
  spreadPercent: number
  seats: SeatBalanceReport[]
  summary: string
}

/**
 * Evaluates homeland fairness across all starting seats (buildable grass, trees,
 * stone, mineral veins, and coastline access) and returns a deterministic grade.
 */
export function analyzeMapBalance(doc: ScenarioDocument, radius = 16): MapBalanceReport {
  const { width, height, terrain, objects, deposits, players } = doc
  const seats: SeatBalanceReport[] = players.map(p => {
    let buildableGrass = 0
    let trees = 0
    let stones = 0
    let coastTiles = 0
    const x0 = Math.max(0, p.start.x - radius)
    const x1 = Math.min(width - 1, p.start.x + radius)
    const y0 = Math.max(0, p.start.y - radius)
    const y1 = Math.min(height - 1, p.start.y + radius)
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (Math.hypot(x - p.start.x, y - p.start.y) > radius) continue
        const idx = y * width + x
        const t = terrain[idx]
        if (t === 'grass' || t === 'dry-grass' || t === 'sand') buildableGrass++
        if (t === 'water' || t === 'river-1') coastTiles++
        const obj = objects[idx]
        if (obj === 'tree' || obj === 'sapling') trees++
        else if (obj === 'stone') stones++
      }
    }
    let ores = 0
    for (const d of deposits) {
      if (Math.hypot(d.x - p.start.x, d.y - p.start.y) <= radius + 4) ores += d.amount
    }
    const warnings: string[] = []
    if (buildableGrass < 60) warnings.push('Tight build space')
    if (trees < 8) warnings.push('Low timber')
    if (stones < 4) warnings.push('Low granite')
    if (ores < 20) warnings.push('Sparse ore veins')
    const score = Math.round(buildableGrass * 0.4 + Math.min(trees, 80) * 1.5 + Math.min(stones, 40) * 2.5 + Math.min(ores, 160) * 0.6 + (coastTiles > 0 ? 15 : 0))
    return { player: p.id, name: p.name, buildableGrass, trees, stones, ores, coastTiles, score, warnings }
  })

  if (seats.length <= 1) {
    const solo = seats[0]
    const warnCount = solo?.warnings.length ?? 0
    const grade = warnCount === 0 ? 'A+' : warnCount === 1 ? 'A' : warnCount === 2 ? 'B' : 'C'
    return { grade, spreadPercent: 0, seats, summary: warnCount ? `Solo map: ${solo!.warnings.join(', ')}` : 'Solo map has well-balanced starting resources.' }
  }

  const scores = seats.map(s => s.score)
  const minScore = Math.min(...scores)
  const maxScore = Math.max(...scores)
  const spreadPercent = maxScore > 0 ? Math.round(((maxScore - minScore) / maxScore) * 100) : 0
  const totalWarnings = seats.reduce((acc, s) => acc + s.warnings.length, 0)
  const grade: MapBalanceReport['grade'] = spreadPercent <= 8 && totalWarnings === 0
    ? 'A+'
    : spreadPercent <= 16 && totalWarnings <= 2
      ? 'A'
      : spreadPercent <= 28
        ? 'B'
        : spreadPercent <= 45
          ? 'C'
          : 'D'
  const summary = `Fairness ${grade} (${spreadPercent}% resource spread across ${seats.length} seats).`
  return { grade, spreadPercent, seats, summary }
}

interface TileDelta {
  tile: number
  prevTerrain: string
  nextTerrain: string
  prevElevation: number
  nextElevation: number
  prevObject: string | null
  nextObject: string | null
}

interface EditorTransaction {
  label: string
  tiles?: TileDelta[]
  prevDeposits?: ScenarioDeposit[]
  nextDeposits?: ScenarioDeposit[]
  prevName?: string
  nextName?: string
  prevPlayers?: ScenarioPlayer[]
  nextPlayers?: ScenarioPlayer[]
  prevBuildings?: ScenarioBuilding[]
  nextBuildings?: ScenarioBuilding[]
  prevUnits?: ScenarioUnit[]
  nextUnits?: ScenarioUnit[]
  prevMission?: MissionDefinition | null
  nextMission?: MissionDefinition | null
}

const VALID_CIVS = new Set<Civilization>(['roman', 'egyptian', 'asian', 'amazon'])

interface RulesValidationSets {
  terrains: Set<string>
  terrainById: Map<string, RulesProfile['terrain'][number]>
  objects: Set<string>
  goods: Set<string>
  professions: Set<string>
  buildings: Set<string>
  buildingIds: string[]
}

const RULES_VALIDATION_CACHE = new WeakMap<RulesProfile, RulesValidationSets>()

function validationSets(rules: RulesProfile): RulesValidationSets {
  let cached = RULES_VALIDATION_CACHE.get(rules)
  if (!cached) {
    const terrains = new Set<string>()
    const terrainById = new Map<string, RulesProfile['terrain'][number]>()
    for (let i = 0; i < rules.terrain.length; i++) {
      const t = rules.terrain[i]!
      terrains.add(t.id)
      terrainById.set(t.id, t)
    }
    const objects = new Set<string>()
    for (let i = 0; i < rules.objects.length; i++) objects.add(rules.objects[i]!.id)
    const goods = new Set(rules.goods)
    const professions = new Set<string>()
    for (let i = 0; i < rules.professions.length; i++) professions.add(rules.professions[i]!.id)
    const buildings = new Set<string>()
    const buildingIds: string[] = []
    for (let i = 0; i < rules.buildings.length; i++) {
      const id = rules.buildings[i]!.id
      buildings.add(id)
      buildingIds.push(id)
    }
    cached = { terrains, terrainById, objects, goods, professions, buildings, buildingIds }
    RULES_VALIDATION_CACHE.set(rules, cached)
  }
  return cached
}

function assertSafeKey(key: string): void {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    throw new Error(`Forbidden property key: ${key}`)
  }
}

function defaultPlayers(width: number, height: number): ScenarioPlayer[] {
  const m = Math.min(12, Math.floor(Math.min(width, height) / 4))
  return [
    {
      id: 1, name: 'Player 1', civilization: 'roman', controller: 'human', team: 1,
      start: { x: m, y: m },
      settlers: { carrier: 24, builder: 4, digger: 2, swordsman: 6, bowman: 4 },
      goods: { plank: 24, stone: 20, hammer: 4, axe: 3, saw: 2, pickaxe: 2, shovel: 2, scythe: 1 },
    },
    {
      id: 2, name: 'Player 2', civilization: 'egyptian', controller: 'computer', team: 2,
      start: { x: width - m - 1, y: height - m - 1 },
      settlers: { carrier: 24, builder: 4, digger: 2, swordsman: 6, bowman: 4 },
      goods: { plank: 24, stone: 20, hammer: 4, axe: 3, saw: 2, pickaxe: 2, shovel: 2, scythe: 1 },
    },
  ]
}

function validateScenarioIssues(raw: unknown, rules: RulesProfile): EditorValidationIssue[] {
  const issues: EditorValidationIssue[] = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return [{ code: 'invalid-root', message: 'Scenario must be a JSON object.' }]
  }
  const obj = raw as Record<string, unknown>
  for (const key of Object.keys(obj)) assertSafeKey(key)
  if (obj.version !== SCENARIO_VERSION) issues.push({ code: 'version', message: `Unsupported scenario version: ${String(obj.version)}` })
  if (typeof obj.id !== 'string' || !/^[\w-]{1,64}$/.test(obj.id)) issues.push({ code: 'id', message: 'Scenario id must match /^[\\w-]{1,64}$/.' })
  if (typeof obj.name !== 'string' || obj.name.trim().length === 0 || obj.name.length > 120) issues.push({ code: 'name', message: 'Scenario name must be 1-120 characters.' })
  if (typeof obj.author !== 'string' || obj.author.length > 120) issues.push({ code: 'author', message: 'Scenario author must be a string up to 120 characters.' })
  const width = obj.width, height = obj.height
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isInteger(width) || !Number.isInteger(height) || width < 16 || height < 16 || width > Math.min(MAX_MAP_SIZE, MAX_EDITOR_DIMENSION) || height > Math.min(MAX_MAP_SIZE, MAX_EDITOR_DIMENSION)) {
    issues.push({ code: 'dimensions', message: `Scenario dimensions must be integers between 16 and ${MAX_EDITOR_DIMENSION}.` })
    return issues
  }
  const tileCount = width * height
  const { terrains: validTerrains, terrainById, objects: validObjects, goods: validGoods, professions: validProfessions, buildings: validBuildings, buildingIds } = validationSets(rules)

  if (!Array.isArray(obj.terrain) || obj.terrain.length !== tileCount) {
    issues.push({ code: 'terrain-length', message: `Terrain array must have length ${tileCount}.` })
  }
  else {
    for (let i = 0; i < tileCount; i++) {
      if (typeof obj.terrain[i] !== 'string' || !validTerrains.has(obj.terrain[i] as string)) {
        issues.push({ code: 'unknown-terrain', message: `Invalid terrain at tile ${i}: ${String(obj.terrain[i])}` })
        break
      }
    }
  }
  if (!Array.isArray(obj.elevation) || obj.elevation.length !== tileCount) {
    issues.push({ code: 'elevation-length', message: `Elevation array must have length ${tileCount}.` })
  }
  else {
    for (let i = 0; i < tileCount; i++) {
      const e = obj.elevation[i]
      if (typeof e !== 'number' || !Number.isInteger(e) || e < 0 || e > MAX_ELEVATION) {
        issues.push({ code: 'invalid-elevation', message: `Invalid elevation at tile ${i}: ${String(e)}` })
        break
      }
    }
  }
  if (!Array.isArray(obj.objects) || obj.objects.length !== tileCount) {
    issues.push({ code: 'objects-length', message: `Objects array must have length ${tileCount}.` })
  }
  else {
    for (let i = 0; i < tileCount; i++) {
      const o = obj.objects[i]
      if (o !== null && (typeof o !== 'string' || !validObjects.has(o))) {
        issues.push({ code: 'unknown-object', message: `Invalid object at tile ${i}: ${String(o)}` })
        break
      }
    }
  }

  if (!Array.isArray(obj.deposits) || obj.deposits.length > tileCount) {
    issues.push({ code: 'deposits', message: 'Deposits must be an array.' })
  }
  else {
    const occupied = new Set<number>()
    for (const d of obj.deposits as unknown[]) {
      if (!d || typeof d !== 'object' || Array.isArray(d)) { issues.push({ code: 'deposit-item', message: 'Malformed deposit entry.' }); break }
      const dep = d as Record<string, unknown>
      if (!Number.isInteger(dep.x) || !Number.isInteger(dep.y) || (dep.x as number) < 0 || (dep.x as number) >= width || (dep.y as number) < 0 || (dep.y as number) >= height) {
        issues.push({ code: 'deposit-bounds', message: 'Deposit coordinate out of bounds.' }); break
      }
      const tile = (dep.y as number) * width + (dep.x as number)
      if (occupied.has(tile)) {
        issues.push({ code: 'deposit-overlap', message: `More than one deposit at (${dep.x}, ${dep.y}).` }); break
      }
      occupied.add(tile)
      if (typeof dep.good !== 'string' || !validGoods.has(dep.good) || !Number.isInteger(dep.amount) || (dep.amount as number) < 1 || (dep.amount as number) > 65535) {
        issues.push({ code: 'deposit-good', message: `Invalid deposit good or amount: ${String(dep.good)}` }); break
      }
    }
  }

  if (!Array.isArray(obj.players) || obj.players.length < 1 || obj.players.length > 8) {
    issues.push({ code: 'players', message: 'Scenario must define between 1 and 8 players.' })
  }
  else {
    const starts: Point[] = []
    for (let i = 0; i < obj.players.length; i++) {
      const p = obj.players[i] as Record<string, unknown>
      if (!p || typeof p !== 'object' || Array.isArray(p) || p.id !== i + 1 || typeof p.name !== 'string' || p.name.length > 64 || !VALID_CIVS.has(p.civilization as Civilization) || (p.controller !== 'human' && p.controller !== 'computer') || !Number.isInteger(p.team)) {
        issues.push({ code: 'player-entry', message: `Malformed player entry at index ${i}.` }); break
      }
      // Start settlers and goods are created one by one, so their names and numbers are checked before anything is built.
      let people = 0
      const counts = (value: unknown): [string, unknown][] | null => value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value as Record<string, unknown>) : null
      const settlers = counts(p.settlers), goods = counts(p.goods)
      if (!settlers || settlers.length > validProfessions.size || settlers.some(([id, n]) => !validProfessions.has(id) || !Number.isInteger(n) || (n as number) < 0 || (people += n as number) > MAX_START_SETTLERS)) {
        issues.push({ code: 'player-settlers', message: `Player ${i + 1} must start with known professions and at most ${MAX_START_SETTLERS} settlers.` }); break
      }
      if (!goods || goods.length > validGoods.size || goods.some(([id, n]) => !validGoods.has(id) || !Number.isInteger(n) || (n as number) < 0 || (n as number) > MAX_START_GOODS)) {
        issues.push({ code: 'player-goods', message: `Player ${i + 1} must start with known goods, at most ${MAX_START_GOODS} of each.` }); break
      }
      const start = p.start as Record<string, unknown> | undefined
      if (!start || !Number.isInteger(start.x) || !Number.isInteger(start.y) || (start.x as number) < 4 || (start.x as number) >= width - 4 || (start.y as number) < 4 || (start.y as number) >= height - 4) {
        issues.push({ code: 'player-start-bounds', message: `Player ${i + 1} start must be at least 4 tiles inside the map.` }); continue
      }
      const pt = { x: start.x as number, y: start.y as number }
      if (Array.isArray(obj.terrain) && obj.terrain.length === tileCount) {
        const terrainId = obj.terrain[pt.y * width + pt.x] as string
        const rule = terrainById.get(terrainId)
        if (!rule?.buildable) issues.push({ code: 'player-start-terrain', message: `Player ${i + 1} start is on non-buildable terrain (${terrainId}).` })
      }
      for (const prev of starts) {
        if (distance(prev, pt) < 8) issues.push({ code: 'player-start-overlap', message: `Player ${i + 1} start is too close to another start.` })
      }
      starts.push(pt)
    }
  }

  if (!Array.isArray(obj.buildings) || obj.buildings.length > 512) {
    issues.push({ code: 'buildings', message: 'Buildings must be an array of at most 512 entries.' })
  }
  else {
    const playerCount = Array.isArray(obj.players) ? obj.players.length : 0
    for (const b of obj.buildings as unknown[]) {
      if (!b || typeof b !== 'object' || Array.isArray(b)) { issues.push({ code: 'building-entry', message: 'Malformed building entry.' }); break }
      const bld = b as Record<string, unknown>
      if (!Number.isInteger(bld.owner) || (bld.owner as number) < 1 || (bld.owner as number) > playerCount || typeof bld.type !== 'string' || !validBuildings.has(bld.type) || !Number.isInteger(bld.x) || !Number.isInteger(bld.y) || (bld.x as number) < 0 || (bld.x as number) >= width || (bld.y as number) < 0 || (bld.y as number) >= height || (bld.finished !== undefined && typeof bld.finished !== 'boolean')) {
        issues.push({ code: 'building-invalid', message: `Invalid building placement ${String(bld.type)} at (${String(bld.x)}, ${String(bld.y)}).` }); break
      }
    }
  }

  if (obj.units !== undefined) {
    if (!Array.isArray(obj.units) || obj.units.length > MAX_START_SETTLERS) {
      issues.push({ code: 'units', message: `Units must be an array of at most ${MAX_START_SETTLERS} entries.` })
    }
    else {
      const playerCount = Array.isArray(obj.players) ? obj.players.length : 0
      for (const u of obj.units as unknown[]) {
        if (!u || typeof u !== 'object' || Array.isArray(u)) { issues.push({ code: 'unit-entry', message: 'Malformed unit entry.' }); break }
        const unit = u as Record<string, unknown>
        const rankOk = unit.rank === undefined || (Number.isInteger(unit.rank) && (unit.rank as number) >= 1 && (unit.rank as number) <= 3)
        if (!Number.isInteger(unit.owner) || (unit.owner as number) < 1 || (unit.owner as number) > playerCount || typeof unit.profession !== 'string' || !validProfessions.has(unit.profession) || !Number.isInteger(unit.x) || !Number.isInteger(unit.y) || (unit.x as number) < 0 || (unit.x as number) >= width || (unit.y as number) < 0 || (unit.y as number) >= height || !rankOk) {
          issues.push({ code: 'unit-invalid', message: `Invalid unit placement ${String(unit.profession)} at (${String(unit.x)}, ${String(unit.y)}).` }); break
        }
      }
    }
  }

  if (obj.mission !== null && obj.mission !== undefined) {
    try {
      validateMission(obj.mission, {
        players: Array.isArray(obj.players) ? obj.players.length : 1,
        width, height,
        goods: rules.goods,
        buildings: buildingIds,
      })
    }
    catch (err) {
      issues.push({ code: 'mission', message: err instanceof Error ? err.message : String(err) })
    }
  }

  return issues
}

/** Validates an untrusted scenario JSON object against the ruleset and strict size/schema limits. */
export function validateScenarioDocument(raw: unknown, rules: RulesProfile): { doc?: ScenarioDocument, issues: EditorValidationIssue[] } {
  const issues = validateScenarioIssues(raw, rules)
  if (issues.length > 0) return { issues }
  return { doc: structuredClone(raw) as unknown as ScenarioDocument, issues: [] }
}

/** Parses and validates untrusted JSON text into a ScenarioDocument. */
export function importScenario(jsonText: string, rules: RulesProfile): ScenarioDocument {
  if (typeof jsonText !== 'string' || jsonText.length > 4_000_000) throw new Error('Scenario payload exceeds size limit or is not a string')
  let parsed: unknown
  try { parsed = JSON.parse(jsonText) }
  catch { throw new Error('Scenario JSON is malformed') }
  const { doc, issues } = validateScenarioDocument(parsed, rules)
  if (!doc || issues.length > 0) throw new Error(`Invalid scenario: ${issues.map(i => i.message).join('; ')}`)
  return doc
}

/** Builds a simulation MapState directly from a validated ScenarioDocument. */
export function scenarioToMapState(doc: ScenarioDocument, rules: RulesProfile): MapState {
  const map = emptyMap(doc.width, doc.height)
  const terrainIndex = new Map(rules.terrain.map((t, i) => [t.id, i]))
  const objectIndex = new Map(rules.objects.map((o, i) => [o.id, i + 1]))
  const goodIndex = new Map(rules.goods.map((g, i) => [g, i + 1]))
  for (let i = 0; i < doc.terrain.length; i++) {
    map.terrain[i] = terrainIndex.get(doc.terrain[i]!) ?? 0
    map.elevation[i] = doc.elevation[i]!
    const objId = doc.objects[i]
    if (objId) {
      const idx = objectIndex.get(objId) ?? 0
      map.object[i] = idx
      map.objectAmount[i] = idx > 0 ? rules.objects[idx - 1]!.amount : 0
    }
  }
  for (const dep of doc.deposits) {
    const t = indexOf(map, dep.x, dep.y)
    map.resource[t] = goodIndex.get(dep.good) ?? 0
    map.resourceAmount[t] = dep.amount
  }
  return map
}

export class ScenarioEditor {
  readonly rules: RulesProfile
  readonly doc: ScenarioDocument
  private undoStack: EditorTransaction[] = []
  private redoStack: EditorTransaction[] = []
  private _revision = 0
  private batchLabel: string | null = null
  private batchTxs: EditorTransaction[] = []

  constructor(rules: RulesProfile, initial?: Partial<Pick<ScenarioDocument, 'id' | 'name' | 'author' | 'width' | 'height'>> | ScenarioDocument) {
    this.rules = rules
    if (initial && 'version' in initial && initial.version === SCENARIO_VERSION) {
      const { doc, issues } = validateScenarioDocument(initial, rules)
      if (!doc) throw new Error(`Invalid initial scenario: ${issues.map(i => i.message).join('; ')}`)
      this.doc = doc
    }
    else {
      const width = initial?.width ?? 48
      const height = initial?.height ?? 48
      if (width < 16 || height < 16 || width > MAX_EDITOR_DIMENSION || height > MAX_EDITOR_DIMENSION) {
        throw new RangeError(`Editor dimensions must be between 16 and ${MAX_EDITOR_DIMENSION}`)
      }
      const n = width * height
      this.doc = {
        version: SCENARIO_VERSION,
        id: initial?.id ?? 'custom-scenario',
        name: initial?.name ?? 'Untitled Scenario',
        author: initial?.author ?? 'Author',
        width, height,
        terrain: Array.from({ length: n }, () => 'grass'),
        elevation: Array.from({ length: n }, () => 0),
        objects: Array.from({ length: n }, () => null),
        deposits: [],
        players: defaultPlayers(width, height),
        buildings: [],
        mission: null,
      }
    }
  }

  get canUndo(): boolean { return this.undoStack.length > 0 }
  get canRedo(): boolean { return this.redoStack.length > 0 }
  get revision(): number { return this._revision }

  beginBatch(label = 'batch'): void {
    if (this.batchLabel !== null) return
    this.batchLabel = label
    this.batchTxs = []
  }

  endBatch(): void {
    if (this.batchLabel === null) return
    const label = this.batchLabel
    const txs = this.batchTxs
    this.batchLabel = null
    this.batchTxs = []
    if (!txs.length) return
    if (txs.length === 1) {
      this.undoStack.push(txs[0]!)
    }
    else {
      const tileMap = new Map<number, TileDelta>()
      const merged: EditorTransaction = { label }
      for (const tx of txs) {
        if (tx.tiles) {
          for (const d of tx.tiles) {
            const cur = tileMap.get(d.tile)
            if (cur) {
              cur.nextTerrain = d.nextTerrain
              cur.nextElevation = d.nextElevation
              cur.nextObject = d.nextObject
            }
            else {
              tileMap.set(d.tile, { ...d })
            }
          }
        }
        if (tx.prevDeposits && tx.nextDeposits) {
          if (!merged.prevDeposits) merged.prevDeposits = tx.prevDeposits
          merged.nextDeposits = tx.nextDeposits
        }
        if (tx.prevName !== undefined && tx.nextName !== undefined) {
          if (merged.prevName === undefined) merged.prevName = tx.prevName
          merged.nextName = tx.nextName
        }
        if (tx.prevPlayers && tx.nextPlayers) {
          if (!merged.prevPlayers) merged.prevPlayers = tx.prevPlayers
          merged.nextPlayers = tx.nextPlayers
        }
        if (tx.prevBuildings && tx.nextBuildings) {
          if (!merged.prevBuildings) merged.prevBuildings = tx.prevBuildings
          merged.nextBuildings = tx.nextBuildings
        }
        if (tx.prevUnits && tx.nextUnits) {
          if (!merged.prevUnits) merged.prevUnits = tx.prevUnits
          merged.nextUnits = tx.nextUnits
        }
        if ('prevMission' in tx && 'nextMission' in tx) {
          if (!('prevMission' in merged)) merged.prevMission = tx.prevMission
          merged.nextMission = tx.nextMission
        }
      }
      if (tileMap.size) merged.tiles = [...tileMap.values()]
      this.undoStack.push(merged)
    }
    if (this.undoStack.length > MAX_UNDO_STEPS) this.undoStack.shift()
    this.redoStack.length = 0
  }

  private commit(tx: EditorTransaction): void {
    this.applyTransaction(tx, 'forward')
    if (this.batchLabel !== null) {
      this.batchTxs.push(tx)
      return
    }
    this.undoStack.push(tx)
    if (this.undoStack.length > MAX_UNDO_STEPS) this.undoStack.shift()
    this.redoStack.length = 0
  }

  private applyTransaction(tx: EditorTransaction, dir: 'forward' | 'backward'): void {
    const forward = dir === 'forward'
    this._revision++
    if (tx.tiles) {
      for (const delta of tx.tiles) {
        this.doc.terrain[delta.tile] = forward ? delta.nextTerrain : delta.prevTerrain
        this.doc.elevation[delta.tile] = forward ? delta.nextElevation : delta.prevElevation
        this.doc.objects[delta.tile] = forward ? delta.nextObject : delta.prevObject
      }
    }
    if (tx.nextDeposits && tx.prevDeposits) this.doc.deposits = structuredClone(forward ? tx.nextDeposits : tx.prevDeposits)
    if (tx.nextName !== undefined && tx.prevName !== undefined) this.doc.name = forward ? tx.nextName : tx.prevName
    if (tx.nextPlayers && tx.prevPlayers) this.doc.players = structuredClone(forward ? tx.nextPlayers : tx.prevPlayers)
    if (tx.nextBuildings && tx.prevBuildings) this.doc.buildings = structuredClone(forward ? tx.nextBuildings : tx.prevBuildings)
    if (tx.nextUnits && tx.prevUnits) this.doc.units = structuredClone(forward ? tx.nextUnits : tx.prevUnits)
    if ('nextMission' in tx && 'prevMission' in tx) this.doc.mission = structuredClone(forward ? tx.nextMission ?? null : tx.prevMission ?? null)
  }

  undo(): boolean {
    const tx = this.undoStack.pop()
    if (!tx) return false
    this.applyTransaction(tx, 'backward')
    this.redoStack.push(tx)
    return true
  }

  redo(): boolean {
    const tx = this.redoStack.pop()
    if (!tx) return false
    this.applyTransaction(tx, 'forward')
    this.undoStack.push(tx)
    return true
  }

  paintTerrain(cx: number, cy: number, radius: number, terrainId: string, symmetry: SymmetryMode = 'none'): void {
    const terrainRule = validationSets(this.rules).terrainById.get(terrainId)
    if (!terrainRule) throw new Error(`Unknown terrain: ${terrainId}`)
    const clearsObject = terrainRule.water || !terrainRule.walkable
    const tiles: TileDelta[] = []
    const visited = new Set<number>()
    const { width, height, terrain, elevation, objects } = this.doc
    for (const center of symmetryPoints(width, height, cx, cy, symmetry)) {
      const y0 = Math.max(0, center.y - radius), y1 = Math.min(height - 1, center.y + radius)
      for (let y = y0; y <= y1; y++) {
        const dy = y - center.y, row = y * width
        const x0 = Math.max(0, center.x + (dy >= 0 ? dy - radius : -radius))
        const x1 = Math.min(width - 1, center.x + (dy >= 0 ? radius : radius + dy))
        for (let x = x0; x <= x1; x++) {
          const tile = row + x
          if (visited.has(tile)) continue
          visited.add(tile)
          const prevTerrain = terrain[tile]!
          const prevObject = objects[tile]!
          const nextObject = clearsObject ? null : prevObject
          if (prevTerrain !== terrainId || prevObject !== nextObject) {
            tiles.push({ tile, prevTerrain, nextTerrain: terrainId, prevElevation: elevation[tile]!, nextElevation: elevation[tile]!, prevObject, nextObject })
          }
        }
      }
    }
    if (tiles.length) this.commit({ label: `paint:${terrainId}`, tiles })
  }

  /** Flood-fills contiguous tiles matching the target tile's terrain with `terrainId` (atomic undo). */
  floodFillTerrain(cx: number, cy: number, terrainId: string, symmetry: SymmetryMode = 'none', maxTiles = 4096): number {
    if (!inside(this.doc, cx, cy)) throw new RangeError(`Coordinate (${cx}, ${cy}) is out of bounds`)
    const terrainRule = validationSets(this.rules).terrainById.get(terrainId)
    if (!terrainRule) throw new Error(`Unknown terrain: ${terrainId}`)
    const clearsObject = terrainRule.water || !terrainRule.walkable
    const { width, height, terrain, elevation, objects } = this.doc
    const tiles: TileDelta[] = []
    const filled = new Set<number>()
    for (const seed of symmetryPoints(width, height, cx, cy, symmetry)) {
      const startTile = seed.y * width + seed.x
      const targetTerrain = terrain[startTile]!
      if (targetTerrain === terrainId) continue
      const queue: number[] = [startTile]
      let head = 0
      while (head < queue.length && tiles.length < maxTiles) {
        const t = queue[head++]!
        if (filled.has(t) || terrain[t] !== targetTerrain) continue
        filled.add(t)
        const prevObject = objects[t]!
        tiles.push({ tile: t, prevTerrain: targetTerrain, nextTerrain: terrainId, prevElevation: elevation[t]!, nextElevation: elevation[t]!, prevObject, nextObject: clearsObject ? null : prevObject })
        const tx = t % width, ty = (t - tx) / width
        if (tx > 0) queue.push(t - 1)
        if (tx + 1 < width) queue.push(t + 1)
        if (ty > 0) queue.push(t - width)
        if (ty + 1 < height) queue.push(t + width)
      }
    }
    if (tiles.length) this.commit({ label: `fill:${terrainId}`, tiles })
    return tiles.length
  }

  sculptElevation(cx: number, cy: number, radius: number, delta: number, symmetry: SymmetryMode = 'none'): void {
    const tiles: TileDelta[] = []
    const visited = new Set<number>()
    const { width, height, terrain, elevation, objects } = this.doc
    for (const center of symmetryPoints(width, height, cx, cy, symmetry)) {
      const y0 = Math.max(0, center.y - radius), y1 = Math.min(height - 1, center.y + radius)
      for (let y = y0; y <= y1; y++) {
        const dy = y - center.y, row = y * width
        const x0 = Math.max(0, center.x + (dy >= 0 ? dy - radius : -radius))
        const x1 = Math.min(width - 1, center.x + (dy >= 0 ? radius : radius + dy))
        for (let x = x0; x <= x1; x++) {
          const dx = x - center.x
          const d = (dx >= 0) === (dy >= 0) ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy)
          const tile = row + x
          if (visited.has(tile)) continue
          visited.add(tile)
          const prevElevation = elevation[tile]!
          const step = Math.round(delta * (1 - d / (radius + 1)))
          const nextElevation = Math.max(0, Math.min(MAX_ELEVATION, prevElevation + step))
          if (prevElevation !== nextElevation) {
            tiles.push({ tile, prevTerrain: terrain[tile]!, nextTerrain: terrain[tile]!, prevElevation, nextElevation, prevObject: objects[tile]!, nextObject: objects[tile]! })
          }
        }
      }
    }
    if (tiles.length) this.commit({ label: `elevate:${delta}`, tiles })
  }

  placeObject(x: number, y: number, objectId: string | null, symmetry: SymmetryMode = 'none'): void {
    if (!inside(this.doc, x, y)) throw new RangeError(`Coordinate (${x}, ${y}) is out of bounds`)
    if (objectId !== null && !validationSets(this.rules).objects.has(objectId)) throw new Error(`Unknown object: ${objectId}`)
    const tiles: TileDelta[] = []
    for (const pt of symmetryPoints(this.doc.width, this.doc.height, x, y, symmetry)) {
      const tile = pt.y * this.doc.width + pt.x
      const prevObject = this.doc.objects[tile]!
      if (prevObject !== objectId) {
        tiles.push({ tile, prevTerrain: this.doc.terrain[tile]!, nextTerrain: this.doc.terrain[tile]!, prevElevation: this.doc.elevation[tile]!, nextElevation: this.doc.elevation[tile]!, prevObject, nextObject: objectId })
      }
    }
    if (tiles.length) this.commit({ label: `object:${objectId ?? 'clear'}`, tiles })
  }

  setDeposit(x: number, y: number, good: string, amount: number, symmetry: SymmetryMode = 'none'): void {
    if (!inside(this.doc, x, y)) throw new RangeError(`Coordinate (${x}, ${y}) is out of bounds`)
    if (!validationSets(this.rules).goods.has(good)) throw new Error(`Unknown deposit good: ${good}`)
    const pts = symmetryPoints(this.doc.width, this.doc.height, x, y, symmetry)
    const prevDeposits = structuredClone(this.doc.deposits)
    const ptSet = new Set(pts.map(p => `${p.x}:${p.y}`))
    const nextDeposits = prevDeposits.filter(d => !ptSet.has(`${d.x}:${d.y}`))
    if (amount > 0) {
      const clamped = Math.min(65535, Math.floor(amount))
      for (const pt of pts) nextDeposits.push({ x: pt.x, y: pt.y, good, amount: clamped })
    }
    this.commit({ label: `deposit:${good}`, prevDeposits, nextDeposits })
  }

  setName(name: string): void {
    const nextName = name.trim() || 'Untitled Scenario'
    if (nextName.length > 120) throw new Error('Use at most 120 characters for the map name.')
    if (nextName !== this.doc.name) this.commit({ label: 'name', prevName: this.doc.name, nextName })
  }

  configurePlayer(id: number, patch: Partial<Pick<ScenarioPlayer, 'civilization' | 'team' | 'goods' | 'settlers'>>): void {
    const nextPlayers = structuredClone(this.doc.players)
    const player = nextPlayers.find(p => p.id === id)
    if (!player) throw new Error(`Unknown player: ${id}`)
    Object.assign(player, structuredClone(patch))
    const problem = validateScenarioIssues({ ...this.doc, players: nextPlayers }, this.rules).find(i => ['player-entry', 'player-goods', 'player-settlers'].includes(i.code))
    if (problem) throw new Error(problem.message)
    if (JSON.stringify(nextPlayers) !== JSON.stringify(this.doc.players))
      this.commit({ label: 'player', prevPlayers: structuredClone(this.doc.players), nextPlayers })
  }

  setPlayerStart(playerId: number, x: number, y: number): void {
    if (!inside(this.doc, x, y)) throw new RangeError(`Coordinate (${x}, ${y}) is out of bounds`)
    const prevPlayers = structuredClone(this.doc.players)
    const nextPlayers = structuredClone(this.doc.players)
    const p = nextPlayers.find(pl => pl.id === playerId)
    if (!p) throw new Error(`Unknown player: ${playerId}`)
    p.start = { x, y }
    this.commit({ label: `start:${playerId}`, prevPlayers, nextPlayers })
  }

  addBuilding(owner: number, type: string, x: number, y: number, finished = false): void {
    if (!inside(this.doc, x, y)) throw new RangeError(`Coordinate (${x}, ${y}) is out of bounds`)
    if (!validationSets(this.rules).buildings.has(type)) throw new Error(`Unknown building: ${type}`)
    if (!this.doc.players.some(p => p.id === owner)) throw new Error(`Unknown player: ${owner}`)
    const prevBuildings = structuredClone(this.doc.buildings)
    const entry: ScenarioBuilding = finished ? { owner, type, x, y, finished: true } : { owner, type, x, y }
    const nextBuildings = [...prevBuildings.filter(b => b.x !== x || b.y !== y), entry]
    this.commit({ label: `building:${type}`, prevBuildings, nextBuildings })
  }

  removeBuilding(x: number, y: number): void {
    const prevBuildings = structuredClone(this.doc.buildings)
    const nextBuildings = prevBuildings.filter(b => b.x !== x || b.y !== y)
    if (nextBuildings.length === prevBuildings.length) return
    this.commit({ label: 'building:remove', prevBuildings, nextBuildings })
  }

  addUnit(owner: number, profession: string, x: number, y: number, rank?: number): void {
    if (!inside(this.doc, x, y)) throw new RangeError(`Coordinate (${x}, ${y}) is out of bounds`)
    if (!validationSets(this.rules).professions.has(profession)) throw new Error(`Unknown profession: ${profession}`)
    if (!this.doc.players.some(p => p.id === owner)) throw new Error(`Unknown player: ${owner}`)
    if (rank !== undefined && (!Number.isInteger(rank) || rank < 1 || rank > 3)) throw new RangeError(`Invalid rank: ${rank}`)
    const prevUnits = structuredClone(this.doc.units ?? [])
    if (prevUnits.length >= MAX_START_SETTLERS) throw new RangeError(`At most ${MAX_START_SETTLERS} placed units are allowed.`)
    const entry: ScenarioUnit = rank !== undefined ? { owner, profession, x, y, rank } : { owner, profession, x, y }
    const nextUnits = [...prevUnits.filter(u => u.x !== x || u.y !== y), entry]
    this.commit({ label: `unit:${profession}`, prevUnits, nextUnits })
  }

  removeUnit(x: number, y: number): void {
    const prevUnits = structuredClone(this.doc.units ?? [])
    const nextUnits = prevUnits.filter(u => u.x !== x || u.y !== y)
    if (nextUnits.length === prevUnits.length) return
    this.commit({ label: 'unit:remove', prevUnits, nextUnits })
  }

  setMission(mission: MissionDefinition | null): void {
    if (mission !== null) {
      validateMission(mission, {
        players: this.doc.players.length,
        width: this.doc.width,
        height: this.doc.height,
        goods: this.rules.goods,
        buildings: this.rules.buildings.map(b => b.id),
      })
    }
    this.commit({ label: 'mission', prevMission: structuredClone(this.doc.mission), nextMission: structuredClone(mission) })
  }

  validate(): EditorValidationIssue[] {
    return validateScenarioIssues(this.doc, this.rules)
  }

  analyzeBalance(): MapBalanceReport {
    return analyzeMapBalance(this.doc)
  }

  /**
   * Smooths abrupt elevation spikes and paints natural sandy beaches along
   * grass-to-water transitions inside a single atomic undo/redo transaction.
   */
  autoBeautifyTerrain(): number {
    const { width, height, terrain, elevation, objects } = this.doc
    const nextTerrain = terrain.slice()
    const nextElevation = elevation.slice()
    const hasSand = validationSets(this.rules).terrains.has('sand')
    const protectedStarts = new Set<number>()
    for (const p of this.doc.players) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const sx = p.start.x + dx, sy = p.start.y + dy
          if (inside(this.doc, sx, sy)) protectedStarts.add(sy * width + sx)
        }
      }
    }

    const deltas: TileDelta[] = []
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x
        if (protectedStarts.has(idx)) continue
        const curT = terrain[idx]!
        const curE = elevation[idx]!
        let targetT = curT
        let targetE = curE

        if (curT !== 'water' && curT !== 'river-1') {
          const avg = Math.round((elevation[idx - 1]! + elevation[idx + 1]! + elevation[idx - width]! + elevation[idx + width]! + curE * 2) / 6)
          if (Math.abs(curE - avg) >= 2) targetE = Math.max(0, Math.min(MAX_ELEVATION, avg))
        }
        if (hasSand && curT === 'grass' && objects[idx] === null) {
          const touchesWater = terrain[idx - 1] === 'water' || terrain[idx + 1] === 'water' || terrain[idx - width] === 'water' || terrain[idx + width] === 'water'
          if (touchesWater) targetT = 'sand'
        }

        if (targetT !== curT || targetE !== curE) {
          nextTerrain[idx] = targetT
          nextElevation[idx] = targetE
          deltas.push({
            tile: idx,
            prevTerrain: curT,
            nextTerrain: targetT,
            prevElevation: curE,
            nextElevation: targetE,
            prevObject: objects[idx] ?? null,
            nextObject: objects[idx] ?? null,
          })
        }
      }
    }
    if (deltas.length) this.commit({ label: 'auto-beautify', tiles: deltas })
    return deltas.length
  }

  /**
   * Carves a natural river channel with sandy shorelines between `from` and `to`
   * inside a single atomic undo/redo transaction.
   */
  carveRiverPath(from: { x: number, y: number }, to: { x: number, y: number }, radius = 1, symmetry: SymmetryMode = 'none'): number {
    const { width, height, terrain, elevation, objects } = this.doc
    const sets = validationSets(this.rules)
    const waterId = sets.terrains.has('water') ? 'water' : 'river-1'
    const hasSand = sets.terrains.has('sand')
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) * 2))
    const planned = new Map<number, { terrain: string, elevation: number, object: string | null }>()
    const r = Math.max(1, Math.min(3, Math.floor(radius)))

    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const cx = Math.round(from.x + (to.x - from.x) * t)
      const cy = Math.round(from.y + (to.y - from.y) * t)
      for (const anchor of symmetryPoints(width, height, cx, cy, symmetry)) {
        for (let dy = -(r + 1); dy <= r + 1; dy++) {
          for (let dx = -(r + 1); dx <= r + 1; dx++) {
            const x = anchor.x + dx, y = anchor.y + dy
            if (!inside(this.doc, x, y)) continue
            const dist = Math.hypot(dx, dy)
            const idx = y * width + x
            if (dist <= r) {
              planned.set(idx, { terrain: waterId, elevation: 0, object: null })
            }
            else if (hasSand && dist <= r + 1.2 && !planned.has(idx) && terrain[idx] !== waterId) {
              planned.set(idx, { terrain: 'sand', elevation: Math.min(elevation[idx]!, 2), object: null })
            }
          }
        }
      }
    }

    const deltas: TileDelta[] = []
    for (const [idx, next] of planned) {
      const curT = terrain[idx]!
      const curE = elevation[idx]!
      const curO = objects[idx] ?? null
      if (curT === next.terrain && curE === next.elevation && curO === next.object) continue
      deltas.push({
        tile: idx,
        prevTerrain: curT,
        nextTerrain: next.terrain,
        prevElevation: curE,
        nextElevation: next.elevation,
        prevObject: curO,
        nextObject: next.object,
      })
    }
    if (deltas.length) this.commit({ label: 'carve-river', tiles: deltas })
    return deltas.length
  }

  /**
   * Procedurally sculpts a balanced archipelago, alpine mountain pass, or desert
   * oasis layout inside a single atomic undoable transaction while keeping player
   * castle start clearings dry and walkable.
   */
  sculptPreset(preset: 'archipelago' | 'mountain-pass' | 'desert-oasis' | 'king-of-the-hill'): number {
    const { width, height, terrain, elevation, objects, players } = this.doc
    const sets = validationSets(this.rules)
    const waterId = sets.terrains.has('water') ? 'water' : 'grass'
    const sandId = sets.terrains.has('sand') ? 'sand' : 'grass'
    const desertId = sets.terrains.has('desert') ? 'desert' : sandId
    const mountainId = sets.terrains.has('mountain') ? 'mountain' : 'grass'
    const cx = width / 2
    const cy = height / 2
    const deltas: TileDelta[] = []

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x
        // Keep a walkable 5-tile radius safe around every player castle start
        const nearStart = players.some(p => Math.hypot(x - p.start.x, y - p.start.y) <= 5.5)
        let nextT = 'grass'
        let nextE = 2
        let nextO: string | null = objects[idx] ?? null

        if (!nearStart) {
          if (preset === 'archipelago') {
            const distCenter = Math.hypot((x - cx) / (width * 0.45), (y - cy) / (height * 0.45))
            const crossChannel = Math.abs(x - cx) < Math.max(2, width * 0.06) || Math.abs(y - cy) < Math.max(2, height * 0.06)
            if (distCenter < 0.22) {
              nextT = distCenter < 0.12 ? mountainId : 'grass'
              nextE = distCenter < 0.12 ? 7 : 3
            }
            else if (distCenter > 0.92 || crossChannel) {
              nextT = waterId
              nextE = 0
              nextO = null
            }
            else if (distCenter > 0.84) {
              nextT = sandId
              nextE = 1
              nextO = null
            }
          }
          else if (preset === 'mountain-pass') {
            const ridgeDist = Math.abs(x - cx)
            const inPass = Math.abs(y - height * 0.3) < 4 || Math.abs(y - height * 0.7) < 4
            if (ridgeDist < Math.max(3, width * 0.1) && !inPass) {
              nextT = mountainId
              nextE = Math.min(MAX_ELEVATION, 5 + Math.round((Math.max(3, width * 0.1) - ridgeDist) * 1.4))
              nextO = null
            }
          }
          else if (preset === 'king-of-the-hill') {
            const distCenter = Math.hypot(x - cx, y - cy)
            const plateauR = Math.max(5, Math.min(width, height) * 0.16)
            const moatR = plateauR + Math.max(3, Math.min(width, height) * 0.08)
            const onBridge = Math.abs(x - cx) <= 2 || Math.abs(y - cy) <= 2
            if (distCenter <= plateauR) {
              nextT = distCenter <= plateauR * 0.5 ? mountainId : 'grass'
              nextE = Math.min(MAX_ELEVATION, 8 + Math.round((plateauR - distCenter) * 0.4))
              nextO = null
            }
            else if (distCenter <= moatR && !onBridge) {
              nextT = waterId
              nextE = 0
              nextO = null
            }
            else if (distCenter <= moatR + 1.5 && !onBridge) {
              nextT = sandId
              nextE = 1
              nextO = null
            }
          }
          else {
            const distCenter = Math.hypot(x - cx, y - cy)
            const rOasis = Math.max(4, Math.min(width, height) * 0.14)
            if (distCenter < rOasis * 0.55) {
              nextT = waterId
              nextE = 0
              nextO = null
            }
            else if (distCenter < rOasis * 1.35) {
              nextT = 'grass'
              nextE = 2
            }
            else {
              nextT = distCenter < rOasis * 1.85 ? sandId : desertId
              nextE = 2 + (Math.round(Math.sin(x * 0.22) * Math.cos(y * 0.22) + 1))
              if (nextT === desertId) nextO = null
            }
          }
        }

        const curT = terrain[idx]!
        const curE = elevation[idx]!
        const curO = objects[idx] ?? null
        if (curT !== nextT || curE !== nextE || curO !== nextO) {
          deltas.push({
            tile: idx,
            prevTerrain: curT,
            nextTerrain: nextT,
            prevElevation: curE,
            nextElevation: nextE,
            prevObject: curO,
            nextObject: nextO,
          })
        }
      }
    }
    if (deltas.length || preset === 'king-of-the-hill') {
      this.beginBatch(`sculpt-${preset}`)
      try {
        if (deltas.length) this.commit({ label: `sculpt-${preset}`, tiles: deltas })
        if (preset === 'king-of-the-hill') {
          const midX = Math.round(cx), midY = Math.round(cy)
          this.setDeposit(midX, midY, 'goldore', 40)
          this.setDeposit(Math.max(1, midX - 2), midY, 'ironore', 32)
          this.setDeposit(Math.min(width - 2, midX + 2), midY, 'coal', 32)
        }
      }
      finally {
        this.endBatch()
      }
    }
    return deltas.length
  }

  /**
   * Ensures every player start has balanced starting timber, stone, and mineral veins
   * within 12 tiles so hand-sculpted maps immediately reach fair competitive balance.
   */
  autoBalanceStarts(): number {
    const { width, height, players } = this.doc
    const sets = validationSets(this.rules)
    const mountainId = sets.terrains.has('mountain') ? 'mountain' : 'grass'
    const hasTree = sets.objects.has('tree')
    const hasStone = sets.objects.has('stone')
    let changes = 0
    this.beginBatch('auto-balance')
    try {
      for (const p of players) {
        const sx = p.start.x, sy = p.start.y
        const clampX = (x: number) => Math.max(2, Math.min(width - 3, x))
        const clampY = (y: number) => Math.max(2, Math.min(height - 3, y))
        if (hasTree) {
          for (const [dx, dy] of [[-7, -4], [-8, -3], [-7, -2], [-6, -5], [-8, -5]] as const) {
            this.placeObject(clampX(sx + dx), clampY(sy + dy), 'tree')
            changes++
          }
        }
        if (hasStone) {
          for (const [dx, dy] of [[7, -3], [8, -2], [7, -1]] as const) {
            this.placeObject(clampX(sx + dx), clampY(sy + dy), 'stone')
            changes++
          }
        }
        const mx = clampX(sx), my = clampY(sy + (sy < height / 2 ? 9 : -9))
        this.paintTerrain(mx, my, 2, mountainId)
        this.setDeposit(mx, my, 'coal', 24)
        this.setDeposit(clampX(mx - 1), my, 'ironore', 24)
        this.setDeposit(clampX(mx + 1), my, 'goldore', 20)
        changes += 4
      }
    }
    finally {
      this.endBatch()
    }
    return changes
  }

  exportScenario(): string {
    const issues = this.validate()
    if (issues.length > 0) throw new Error(`Cannot export invalid scenario: ${issues.map(i => i.message).join('; ')}`)
    return JSON.stringify(this.doc)
  }

  compileToSession(seed = 1): Session {
    const issues = this.validate()
    if (issues.length > 0) throw new Error(`Cannot play invalid scenario: ${issues.map(i => i.message).join('; ')}`)
    const map = scenarioToMapState(this.doc, this.rules)
    const finishedByPlayer = new Map<number, { type: string, x: number, y: number }[]>()
    const siteBuildings: ScenarioBuilding[] = []
    for (const b of this.doc.buildings) {
      if (b.finished) {
        const list = finishedByPlayer.get(b.owner) ?? []
        list.push({ type: b.type, x: b.x, y: b.y })
        finishedByPlayer.set(b.owner, list)
      }
      else {
        siteBuildings.push(b)
      }
    }
    const unitsByPlayer = new Map<number, { profession: string, x: number, y: number, rank?: number }[]>()
    for (const u of this.doc.units ?? []) {
      const list = unitsByPlayer.get(u.owner) ?? []
      list.push(u.rank !== undefined ? { profession: u.profession, x: u.x, y: u.y, rank: u.rank } : { profession: u.profession, x: u.x, y: u.y })
      unitsByPlayer.set(u.owner, list)
    }
    const setup: SessionSetup = {
      rules: this.rules,
      map,
      seed,
      mission: this.doc.mission ?? undefined,
      players: this.doc.players.map(p => ({
        name: p.name,
        civilization: p.civilization,
        controller: p.controller,
        start: { ...p.start },
        settlers: { ...p.settlers },
        goods: { ...p.goods },
        ...(finishedByPlayer.has(p.id) ? { extraBuildings: finishedByPlayer.get(p.id) } : {}),
        ...(unitsByPlayer.has(p.id) ? { arrivals: unitsByPlayer.get(p.id) } : {}),
      })),
    }
    const session = createSession(setup)
    // Castle placement clears occupied tiles before play begins.
    this.doc.objects.forEach((object, tile) => {
      if (object && !session.state.map.object[tile]) {
        const key = `object ${object}`
        session.skipped[key] = (session.skipped[key] ?? 0) + 1
      }
    })
    for (let i = 0; i < this.doc.players.length; i++) {
      for (let j = i + 1; j < this.doc.players.length; j++) {
        const a = this.doc.players[i]!, b = this.doc.players[j]!
        ;(session.state.diplomacy ??= {})[diplomacyKey(a.id, b.id)] = a.team === b.team ? 'ally' : 'war'
      }
    }
    // Non-finished scenario buildings are ordered like any other, so they start as sites under the usual placement rules.
    // One the rules refuse is counted in the session's skipped records instead of vanishing unseen.
    const standing = new Set(session.state.buildings.keys())
    let seq = 1
    for (const b of siteBuildings) session.enqueue({ type: 'build', building: b.type, x: b.x, y: b.y, tick: 0, player: b.owner, seq: seq++ })
    if (siteBuildings.length > 0) {
      session.advance(1)
      const placed = new Map<string, number>()
      for (const [id, b] of session.state.buildings) if (!standing.has(id)) placed.set(b.type, (placed.get(b.type) ?? 0) + 1)
      const asked = new Map<string, number>()
      for (const b of siteBuildings) asked.set(b.type, (asked.get(b.type) ?? 0) + 1)
      for (const [type, n] of asked) if (n > (placed.get(type) ?? 0)) session.skipped[`building ${type}`] = n - (placed.get(type) ?? 0)
    }
    return session
  }
}

export function createScenarioEditor(
  rules: RulesProfile,
  initial?: Partial<Pick<ScenarioDocument, 'id' | 'name' | 'author' | 'width' | 'height'>> | ScenarioDocument,
): ScenarioEditor {
  return new ScenarioEditor(rules, initial)
}
