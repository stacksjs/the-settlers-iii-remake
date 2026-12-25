import type { Command, RulesProfile, Session } from './engine'
import type { SettlerMode, TerritoryMode } from './minimap'
import {
  AMAZON_ENGINEERING,
  ASIAN_ENGINEERING,
  audit,
  createSession,
  describeMap,
  EGYPTIAN_ENGINEERING,
  observe,
  record,
  restore,
  ROMAN_ENGINEERING,
  rulesIdentity,
  save,
  verify,
} from './engine'
import { minimapPixels, minimapSize } from './minimap'

type Recorder = ReturnType<typeof record>

export type NativeCivilization = 'roman' | 'egyptian' | 'asian' | 'amazon'
export type NativeSimulationSpeed = 1 | 2 | 5
export type NativeQuickBuilding =
  | 'woodcutter'
  | 'sawmill'
  | 'stonecutter'
  | 'forester'
  | 'small-residence'
  | 'small-tower'
  | 'storage'

export interface NativePresetSpec {
  id: string
  name: string
  civilization: NativeCivilization
  civilizationLabel: string
  seed: number
  width: number
  height: number
  summary: string
  baseTerrain: 'grass' | 'sand'
  features: Array<
    | { kind: 'object', id: 'tree' | 'stone', x: number, y: number, radius: number, density: number }
    | { kind: 'terrain', id: 'water' | 'mountain' | 'desert' | 'sand', x: number, y: number, radius: number }
  >
}

export const NATIVE_PRESETS: readonly NativePresetSpec[] = [
  {
    id: 'roman-heartland',
    name: 'Roman Heartland',
    civilization: 'roman',
    civilizationLabel: 'Roman',
    seed: 5,
    width: 48,
    height: 48,
    summary: 'Balanced oak groves, granite ridge, and southern river bend for Roman engineering.',
    baseTerrain: 'grass',
    features: [
      { kind: 'object', id: 'tree', x: 16, y: 18, radius: 5, density: 0.7 },
      { kind: 'object', id: 'stone', x: 30, y: 20, radius: 3, density: 0.8 },
      { kind: 'terrain', id: 'water', x: 38, y: 34, radius: 5 },
    ],
  },
  {
    id: 'nile-delta',
    name: 'Nile Delta',
    civilization: 'egyptian',
    civilizationLabel: 'Egyptian',
    seed: 19,
    width: 48,
    height: 48,
    summary: 'Sunlit riverbanks with dense stone quarries and palm timber stands for Egyptian masons.',
    baseTerrain: 'grass',
    features: [
      { kind: 'object', id: 'tree', x: 11, y: 14, radius: 4, density: 0.65 },
      { kind: 'object', id: 'stone', x: 37, y: 15, radius: 4, density: 0.85 },
      { kind: 'terrain', id: 'water', x: 40, y: 38, radius: 5 },
    ],
  },
  {
    id: 'bamboo-valley',
    name: 'Bamboo Valley',
    civilization: 'asian',
    civilizationLabel: 'Asian',
    seed: 31,
    width: 48,
    height: 48,
    summary: 'Verdant lowland basin with abundant timber and lakeside plains for Asian logistics.',
    baseTerrain: 'grass',
    features: [
      { kind: 'object', id: 'tree', x: 11, y: 14, radius: 5, density: 0.75 },
      { kind: 'object', id: 'stone', x: 37, y: 16, radius: 3, density: 0.75 },
      { kind: 'terrain', id: 'water', x: 40, y: 38, radius: 5 },
    ],
  },
  {
    id: 'amazon-sanctuary',
    name: 'Amazon Sanctuary',
    civilization: 'amazon',
    civilizationLabel: 'Amazon',
    seed: 47,
    width: 48,
    height: 48,
    summary: 'Forest clearing surrounded by ancient hardwoods, stone outcrops, and clear water.',
    baseTerrain: 'grass',
    features: [
      { kind: 'object', id: 'tree', x: 11, y: 14, radius: 5, density: 0.8 },
      { kind: 'object', id: 'stone', x: 37, y: 15, radius: 3, density: 0.8 },
      { kind: 'terrain', id: 'water', x: 40, y: 38, radius: 5 },
    ],
  },
  {
    id: 'high-meadow',
    name: 'High Meadow Frontier',
    civilization: 'roman',
    civilizationLabel: 'Roman',
    seed: 103,
    width: 56,
    height: 56,
    summary: 'Expanded 56x56 frontier map with twin forests and broad quarry fields for long builds.',
    baseTerrain: 'grass',
    features: [
      { kind: 'object', id: 'tree', x: 18, y: 20, radius: 6, density: 0.72 },
      { kind: 'object', id: 'stone', x: 36, y: 22, radius: 4, density: 0.82 },
      { kind: 'terrain', id: 'water', x: 44, y: 40, radius: 6 },
    ],
  },
]

const CIVILIZATION_LABELS: Record<NativeCivilization, string> = {
  roman: 'Roman',
  egyptian: 'Egyptian',
  asian: 'Asian',
  amazon: 'Amazon',
}

const CIVILIZATION_PLAYER_NAMES: Record<NativeCivilization, string> = {
  roman: 'Rome',
  egyptian: 'Memphis',
  asian: 'Kyoto',
  amazon: 'Themyscira',
}

export function rulesForCivilization(civ: NativeCivilization): RulesProfile {
  switch (civ) {
    case 'egyptian':
      return EGYPTIAN_ENGINEERING
    case 'asian':
      return ASIAN_ENGINEERING
    case 'amazon':
      return AMAZON_ENGINEERING
    default:
      return ROMAN_ENGINEERING
  }
}

export interface NativeSettlementSnapshot {
  presetId: string
  presetName: string
  civilizationId: NativeCivilization
  civilization: string
  rulesId: string
  rulesVersion: string
  rulesDigest: string
  seed: number
  mapWidth: number
  mapHeight: number
  tick: number
  checksum: string
  logs: number
  planks: number
  stone: number
  hammers: number
  shovels: number
  axes: number
  saws: number
  pickaxes: number
  bread: number
  gold: number
  settlers: number
  carriers: number
  builders: number
  diggers: number
  soldiers: number
  buildings: number
  territoryTiles: number
  replayOrders: number
  auditIssues: number
  verified: boolean
  territoryMode: TerritoryMode
  settlerMode: SettlerMode
  showBuildings: boolean
  speed: NativeSimulationSpeed
  lastAction: string
  goods: Record<string, number>
  professions: Record<string, number>
  buildingCounts: Record<string, number>
}

export interface NativeSettlementFrame {
  pixels: Uint32Array
  width: number
  height: number
}

export interface NativeSettlementOptions {
  presetId?: string
  civilization?: NativeCivilization
  seed?: number
  width?: number
  height?: number
}

export function triggerNativeHaptic(style: 'light' | 'medium' | 'selection' = 'light'): void {
  const host = (globalThis as { craft?: { haptics?: { impact?: (kind: string) => void, selection?: () => void } } }).craft?.haptics
  try {
    if (style === 'selection' && typeof host?.selection === 'function')
      host.selection()
    else if (typeof host?.impact === 'function')
      host.impact(style)
  }
  catch {
    // Haptics are optional on desktop hosts and headless test environments.
  }
}

/**
 * Shared deterministic settlement controller and 0xAARRGGBB framebuffer
 * renderer for `<RenderSurface>` across native Craft hosts (macOS, iOS,
 * Android) and browser canvases.
 */
export function createNativeSettlement(options: NativeSettlementOptions = {}) {
  const initialPreset = NATIVE_PRESETS.find(preset => preset.id === options.presetId) ?? NATIVE_PRESETS[0]!
  let activePreset: NativePresetSpec = initialPreset
  let civilization: NativeCivilization = options.civilization ?? initialPreset.civilization
  let seed = options.seed ?? initialPreset.seed
  let mapWidth = options.width ?? initialPreset.width
  let mapHeight = options.height ?? initialPreset.height
  let rules: RulesProfile = rulesForCivilization(civilization)
  let territoryMode: TerritoryMode = 'players'
  let settlerMode: SettlerMode = 'all'
  let showBuildings = true
  let speed: NativeSimulationSpeed = 1

  let session!: Session
  let recorder!: Recorder
  let nextSeq = 0
  let replayOrders = 0
  let lastAction = 'Settlement founded'
  let verified = true
  let frameBuffer: Uint32Array | null = null
  let frameWidth = 0
  let frameHeight = 0

  const listeners = new Set<(snap: NativeSettlementSnapshot) => void>()

  function notify(): NativeSettlementSnapshot {
    const snap = snapshot()
    for (const listener of listeners)
      listener(snap)
    return snap
  }

  function createFresh(reason = 'Settlement founded'): void {
    rules = rulesForCivilization(civilization)
    const startX = Math.floor(mapWidth / 2)
    const startY = Math.floor(mapHeight / 2)
    const features = activePreset.civilization === civilization
      ? activePreset.features.map(feature => ({ ...feature }))
      : [
          { kind: 'object' as const, id: 'tree' as const, x: Math.max(8, startX - 13), y: Math.max(8, startY - 10), radius: 5, density: 0.72 },
          { kind: 'object' as const, id: 'stone' as const, x: Math.min(mapWidth - 8, startX + 13), y: Math.max(8, startY - 9), radius: 3, density: 0.8 },
          { kind: 'terrain' as const, id: 'water' as const, x: Math.min(mapWidth - 7, startX + 16), y: Math.min(mapHeight - 7, startY + 14), radius: 5 },
        ]
    const map = describeMap(rules, {
      width: mapWidth,
      height: mapHeight,
      base: activePreset.baseTerrain,
      seed,
      features,
    })
    session = createSession({
      rules,
      map,
      seed,
      players: [{ name: CIVILIZATION_PLAYER_NAMES[civilization], civilization, start: { x: startX, y: startY } }],
    })
    recorder = record(session)
    nextSeq = 0
    replayOrders = 0
    lastAction = reason
    verified = audit(session.context).length === 0
  }

  createFresh()

  function snapshot(): NativeSettlementSnapshot {
    const view = session.view(1)
    let settlers = 0
    for (const count of Object.values(view.professions))
      settlers += count

    const soldiers = (view.professions.swordsman ?? 0)
      + (view.professions.bowman ?? 0)
      + (view.professions.spearman ?? 0)
      + (view.professions.soldier ?? 0)

    const buildingCounts: Record<string, number> = {}
    for (const building of session.state.buildings.values()) {
      if (building.owner !== 1) continue
      buildingCounts[building.type] = (buildingCounts[building.type] ?? 0) + 1
    }

    let territoryTiles = 0
    for (let i = 0; i < view.owner.length; i++) {
      if (view.owner[i] === 1) territoryTiles++
    }

    const identity = rulesIdentity(rules)
    return {
      presetId: activePreset.id,
      presetName: activePreset.name,
      civilizationId: civilization,
      civilization: CIVILIZATION_LABELS[civilization],
      rulesId: identity.id,
      rulesVersion: identity.version,
      rulesDigest: identity.digest.slice(0, 12),
      seed,
      mapWidth,
      mapHeight,
      tick: session.state.tick,
      checksum: session.checksum(),
      logs: view.goods.log ?? 0,
      planks: view.goods.plank ?? 0,
      stone: view.goods.stone ?? 0,
      hammers: view.goods.hammer ?? 0,
      shovels: view.goods.shovel ?? 0,
      axes: view.goods.axe ?? 0,
      saws: view.goods.saw ?? 0,
      pickaxes: view.goods.pickaxe ?? 0,
      bread: view.goods.bread ?? 0,
      gold: view.goods.gold ?? 0,
      settlers,
      carriers: view.professions.carrier ?? 0,
      builders: view.professions.builder ?? 0,
      diggers: view.professions.digger ?? 0,
      soldiers,
      buildings: session.state.buildings.size,
      territoryTiles,
      replayOrders,
      auditIssues: audit(session.context).length,
      verified,
      territoryMode,
      settlerMode,
      showBuildings,
      speed,
      lastAction,
      goods: { ...view.goods },
      professions: { ...view.professions },
      buildingCounts,
    }
  }

  function advance(ticks = 5): NativeSettlementSnapshot {
    if (!Number.isInteger(ticks) || ticks < 1 || ticks > 5000)
      throw new RangeError('Ticks must be an integer between 1 and 5000.')
    recorder.advance(ticks)
    lastAction = `Advanced ${ticks} tick${ticks === 1 ? '' : 's'}`
    return notify()
  }

  function enqueueInternal(type: string, fields: Record<string, unknown>): boolean {
    const command = { ...fields, tick: session.state.tick, player: 1, seq: nextSeq++, type } as Command
    const rejected = recorder.enqueue(command)
    if (rejected) {
      lastAction = rejected.reason ?? 'Order refused'
      return false
    }
    replayOrders++
    recorder.advance(1)
    const outcome = session.state.results.at(-1)
    lastAction = outcome?.ok ? `Executed ${type}` : (outcome?.reason ?? 'Order refused')
    return Boolean(outcome?.ok)
  }

  function enqueue(type: string, fields: Record<string, unknown>): NativeSettlementSnapshot {
    enqueueInternal(type, fields)
    return notify()
  }

  function build(buildingId: NativeQuickBuilding): NativeSettlementSnapshot {
    const startX = Math.floor(mapWidth / 2)
    const startY = Math.floor(mapHeight / 2)
    for (let radius = 3; radius <= 16; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue
          const x = startX + dx
          const y = startY + dy
          if (x < 2 || y < 2 || x >= mapWidth - 2 || y >= mapHeight - 2) continue
          if (session.placement(1, buildingId, x, y) !== null) continue
          const before = session.state.buildings.size
          enqueueInternal('build', { building: buildingId, x, y })
          if (session.state.buildings.size > before) {
            lastAction = `Placed ${buildingId} at (${x}, ${y})`
            return notify()
          }
        }
      }
    }
    lastAction = `No clear ${buildingId} site nearby`
    return notify()
  }

  function buildSawmill(): NativeSettlementSnapshot {
    return build('sawmill')
  }

  function setTerritoryMode(mode: TerritoryMode): NativeSettlementSnapshot {
    territoryMode = mode
    lastAction = `Map view: ${mode}`
    return notify()
  }

  function setSettlerMode(mode: SettlerMode): NativeSettlementSnapshot {
    settlerMode = mode
    lastAction = `Settler layer: ${mode}`
    return notify()
  }

  function setShowBuildings(show: boolean): NativeSettlementSnapshot {
    showBuildings = show
    lastAction = show ? 'Buildings overlay shown' : 'Buildings overlay hidden'
    return notify()
  }

  function setSpeed(nextSpeed: NativeSimulationSpeed): NativeSettlementSnapshot {
    speed = nextSpeed
    lastAction = `Simulation speed ${nextSpeed}x`
    return notify()
  }

  function loadPreset(presetId: string): NativeSettlementSnapshot {
    const preset = NATIVE_PRESETS.find(item => item.id === presetId)
    if (!preset) {
      lastAction = `Unknown preset ${presetId}`
      return notify()
    }
    session.dispose()
    activePreset = preset
    civilization = preset.civilization
    seed = preset.seed
    mapWidth = preset.width
    mapHeight = preset.height
    createFresh(`Launched ${preset.name} (${preset.civilizationLabel})`)
    return notify()
  }

  function setCivilization(nextCiv: NativeCivilization): NativeSettlementSnapshot {
    session.dispose()
    civilization = nextCiv
    createFresh(`Switched civilization to ${CIVILIZATION_LABELS[nextCiv]}`)
    return notify()
  }

  function setSeed(nextSeed: number): NativeSettlementSnapshot {
    const normalized = Math.max(1, Math.min(999999, Math.trunc(nextSeed)))
    session.dispose()
    seed = normalized
    createFresh(`Regenerated map with seed ${normalized}`)
    return notify()
  }

  function saveAndVerify(): { ok: boolean, checksum: string, restoredChecksum: string, replayTicks: number, snapshot: NativeSettlementSnapshot } {
    const envelope = JSON.parse(JSON.stringify(save(session)))
    const restored = restore(envelope, rules)
    const checksum = session.checksum()
    const restoredChecksum = restored.checksum()
    const replay = verify(recorder.replay(), rules)
    const issues = audit(session.context).length + audit(restored.context).length
    restored.dispose()
    verified = checksum === restoredChecksum && replay.ok && replay.checksum === checksum && issues === 0
    lastAction = verified
      ? `Verified save & replay (${checksum})`
      : `Verification mismatch (${checksum} vs ${restoredChecksum})`
    return {
      ok: verified,
      checksum,
      restoredChecksum,
      replayTicks: replay.ok ? replay.ticks : replay.tick,
      snapshot: notify(),
    }
  }

  function reset(): NativeSettlementSnapshot {
    session.dispose()
    createFresh('Settlement reset')
    return notify()
  }

  /** Renders the live player observation into 0xAARRGGBB words for `<RenderSurface>`. */
  function paintFrame(): NativeSettlementFrame {
    const observation = observe(session, 1)
    const size = minimapSize(observation.width, observation.height)
    const rgba = minimapPixels(observation, {
      territory: territoryMode,
      settlers: settlerMode,
      buildings: showBuildings,
    })
    const pixelCount = size.width * size.height
    if (!frameBuffer || frameWidth !== size.width || frameHeight !== size.height) {
      frameBuffer = new Uint32Array(pixelCount)
      frameWidth = size.width
      frameHeight = size.height
    }
    const BACKDROP_ARGB = 0xFF0C0A09
    for (let i = 0, j = 0; i < pixelCount; i++, j += 4) {
      const a = rgba[j + 3]!
      if (a === 0) {
        frameBuffer[i] = BACKDROP_ARGB
      }
      else {
        const r = rgba[j]!
        const g = rgba[j + 1]!
        const b = rgba[j + 2]!
        frameBuffer[i] = ((a << 24) | (r << 16) | (g << 8) | b) >>> 0
      }
    }
    return { pixels: frameBuffer, width: frameWidth, height: frameHeight }
  }

  function subscribe(listener: (snap: NativeSettlementSnapshot) => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  function dispose(): void {
    listeners.clear()
    session.dispose()
  }

  return {
    get session() { return session },
    snapshot,
    advance,
    enqueue,
    build,
    buildSawmill,
    setTerritoryMode,
    setSettlerMode,
    setShowBuildings,
    setSpeed,
    loadPreset,
    setCivilization,
    setSeed,
    saveAndVerify,
    reset,
    paintFrame,
    subscribe,
    dispose,
  }
}

export type NativeSettlementController = ReturnType<typeof createNativeSettlement>

const SHARED_KEY = '__SETTLERS_SHARED_NATIVE__'

/**
 * Process-local shared settlement store so all native STX tabs (`Game`,
 * `Economy`, `Campaigns`, `Settings`) observe and control the exact same live
 * deterministic simulation without recreating it on tab switches.
 */
export function getSharedNativeSettlement(): NativeSettlementController {
  const holder = globalThis as Record<string, unknown>
  const existing = holder[SHARED_KEY] as NativeSettlementController | undefined
  if (existing) return existing
  const created = createNativeSettlement({ presetId: 'roman-heartland' })
  holder[SHARED_KEY] = created
  return created
}
