import type { Command, RulesProfile, Session } from '@stacksjs/ts-game-engine/simulation/runtime'
import type { SettlerMode, TerritoryMode } from '@stacksjs/ts-game-engine/rendering/minimap'
import type { AudioChannel } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { ambienceAt, AudioScheduler } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { createWebAudioBackend } from '@stacksjs/ts-game-engine/audio/audio-web'
import { computeFightingPower, diagnoseSupplyChains } from '@stacksjs/ts-game-engine/analysis/analytics'
import { dailyChallengeFor } from './daily-challenge'
import { t } from './i18n'
import { createFullAI, type AIDifficulty, type AIPersonality } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { hostile } from '@stacksjs/ts-game-engine/simulation/diplomacy'
import { encodeArgbFramebufferToPngDataUrl } from '@stacksjs/ts-game-engine/rendering/png-encode'
import { createSkirmishSession, type SkirmishTemplate, type SkirmishVictory } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import {
  AMAZON_ENGINEERING,
  ASIAN_ENGINEERING,
  EGYPTIAN_ENGINEERING,
} from '@stacksjs/ts-game-engine/simulation/current-profiles'
import {
  audit,
  createSession,
  describeMap,
  record,
  restore,
  ROMAN_ENGINEERING,
  rulesIdentity,
  save,
  stepAI,
  verify,
} from '@stacksjs/ts-game-engine/simulation/runtime'
import { minimapArgbForSession, minimapSize } from '@stacksjs/ts-game-engine/rendering/minimap'

const cachedRulesIdentity = new WeakMap<RulesProfile, ReturnType<typeof rulesIdentity>>()
function getRulesIdentity(rules: RulesProfile): ReturnType<typeof rulesIdentity> {
  let cached = cachedRulesIdentity.get(rules)
  if (!cached) {
    cached = rulesIdentity(rules)
    cachedRulesIdentity.set(rules, cached)
  }
  return cached
}

import { wordsOf } from '@stacksjs/ts-game-engine/simulation/perception'

const ISO_SHADE_LEVELS = 15 // elevDiff clamped to [-5..+9] -> shade [0.70..1.25]
const isoTerrainArgbCache = new WeakMap<RulesProfile, Uint32Array>()
function getIsoTerrainArgbLut(rules: RulesProfile): Uint32Array {
  let lut = isoTerrainArgbCache.get(rules)
  if (!lut) {
    const count = rules.terrain.length
    lut = new Uint32Array(count * 2 * ISO_SHADE_LEVELS)
    for (let i = 0; i < count; i++) {
      const terr = rules.terrain[i]!
      let baseR = 82, baseG = 122, baseB = 56
      if (terr.water) { baseR = 34; baseG = 92; baseB = 136 }
      else if (terr.id === 'sand' || terr.id === 'desert') { baseR = 186; baseG = 158; baseB = 104 }
      else if (terr.id === 'mountain' || terr.id === 'rock') { baseR = 118; baseG = 114; baseB = 108 }
      else if (terr.id === 'snow') { baseR = 212; baseG = 220; baseB = 226 }
      for (let vis = 0; vis < 2; vis++) {
        const r0 = vis === 0 ? ((baseR * 0.55) | 0) : baseR
        const g0 = vis === 0 ? ((baseG * 0.55) | 0) : baseG
        const b0 = vis === 0 ? ((baseB * 0.55) | 0) : baseB
        const baseIdx = (i * 2 + vis) * ISO_SHADE_LEVELS
        for (let s = 0; s < ISO_SHADE_LEVELS; s++) {
          const diff = s - 5
          const shade = Math.max(0.7, Math.min(1.25, 1 + diff * 0.06))
          const rr = Math.min(255, Math.max(0, (r0 * shade) | 0))
          const gg = Math.min(255, Math.max(0, (g0 * shade) | 0))
          const bb = Math.min(255, Math.max(0, (b0 * shade) | 0))
          lut[baseIdx + s] = ((0xFF << 24) | (rr << 16) | (gg << 8) | bb) >>> 0
        }
      }
    }
    isoTerrainArgbCache.set(rules, lut)
  }
  return lut
}

function plotArgb(buf: Uint32Array, w: number, h: number, px: number, py: number, argb: number): void {
  if (px >= 0 && px < w && py >= 0 && py < h) buf[py * w + px] = argb
}

function fillRectArgb(buf: Uint32Array, w: number, h: number, rx: number, ry: number, rw: number, rh: number, argb: number): void {
  const xStart = rx < 0 ? 0 : rx
  const xEnd = rx + rw > w ? w : rx + rw
  if (xStart >= xEnd) return
  const yStart = ry < 0 ? 0 : ry
  const yEnd = ry + rh > h ? h : ry + rh
  for (let py = yStart; py < yEnd; py++) {
    const off = py * w
    buf.fill(argb, off + xStart, off + xEnd)
  }
}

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

export type NativeToolMode = 'inspect' | 'march' | NativeQuickBuilding
export type NativeRenderStyle = 'minimap' | 'isometric'

export interface NativeSkirmishOptions {
  civilization?: NativeCivilization
  opponentCiv?: NativeCivilization
  difficulty?: AIDifficulty
  personality?: AIPersonality
  template?: SkirmishTemplate
  victory?: SkirmishVictory
  coop?: boolean
  seed?: number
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
  cameraX: number
  cameraY: number
  cameraZoom: number
  selectedTool: NativeToolMode
  cursorX: number | null
  cursorY: number | null
  inspectedTile: string
  soundEnabled: boolean
  musicVolume: number
  sfxVolume: number
  ambienceVolume: number
  scoreTotal: number
  advisorSummary: string
  savedSlots: string[]
  renderStyle: NativeRenderStyle
  skirmishActive: boolean
  opponentCiv: NativeCivilization | null
  opponentDifficulty: AIDifficulty
  opponentPersonality: AIPersonality
  manna: number
  outcome: 'playing' | 'victory' | 'defeat'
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

export function triggerNativeNotificationHaptic(style: 'success' | 'warning' | 'error' = 'success'): void {
  const host = (globalThis as { craft?: { haptics?: { notification?: (kind: string) => void, impact?: (kind: string) => void } } }).craft?.haptics
  try {
    if (typeof host?.notification === 'function')
      host.notification(style)
    else if (typeof host?.impact === 'function')
      host.impact(style === 'error' ? 'heavy' : 'medium')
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
  let renderStyle: NativeRenderStyle = 'minimap'
  let skirmishActive = false
  let opponentCiv: NativeCivilization | null = null
  let opponentDifficulty: AIDifficulty = 'normal'
  let opponentPersonality: AIPersonality = 'balanced'
  let aiDrivers: Array<{ player: number, ai: ReturnType<typeof createFullAI>, sequence: { next: number } }> = []
  let lastReportedOutcome: 'playing' | 'victory' | 'defeat' = 'playing'
  let cameraX = Math.floor(mapWidth / 2)
  let cameraY = Math.floor(mapHeight / 2)
  let cameraZoom = 1
  let selectedTool: NativeToolMode = 'inspect'
  let cursorX: number | null = null
  let cursorY: number | null = null
  let inspectedTile = 'Tap the map to inspect a tile or place a building'

  // Native Craft audio integration (shares AudioScheduler + Craft native AudioContext)
  const audioBackend = createWebAudioBackend({ translate: t })
  const audioScheduler = new AudioScheduler(audioBackend, { locale: 'en', muted: true })
  let soundEnabled = false
  let musicVolume = 60
  let sfxVolume = 90
  let ambienceVolume = 45
  const memorySlots = new Map<string, string>()

  let session!: Session
  let recorder!: Recorder
  let nextSeq = 0
  let replayOrders = 0
  let lastAction = 'Settlement founded'
  let verified = true
  let cachedAuditIssues = 0
  let cachedSavedSlots: string[] | null = null
  let frameBuffer: Uint32Array | null = null
  let isoTerrainBuffer: Uint32Array | null = null
  let isoTerrainKey = ''
  let argbScratch: Uint32Array | null = null
  let minimapBaseKey = ''
  let frameWidth = 0
  let frameHeight = 0
  let lastFrameKey = ''

  // Cached per-simulation-state metrics so UI/camera actions (pan, zoom, tool select, tap inspect)
  // never recompute checksum, territory scans, supply diagnostics, or goods/profession tallies.
  let simCacheSession: Session | null = null
  let simCacheTick = -1
  let simCacheNextId = -1
  let simCacheNav = -1
  let simCacheChecksum = ''
  let simCacheGoods: Record<string, number> = {}
  let simCacheProfessions: Record<string, number> = {}
  let simCacheBuildingCounts: Record<string, number> = {}
  let simCacheSettlers = 0
  let simCacheSoldiers = 0
  let simCacheTerritoryTiles = 0
  let simCacheManna = 0
  let simCacheOutcome: 'playing' | 'victory' | 'defeat' = 'playing'
  let simCacheScoreTotal = 0
  let simCacheAdvisorTick = -1000
  let simCacheAdvisorBuildings = -1
  let simCacheAdvisorSummary = ''
  let simCacheHasLeveling = false

  function invalidateSimCache(): void {
    simCacheSession = null
    simCacheTick = -1
    simCacheNextId = -1
    simCacheNav = -1
    simCacheAdvisorTick = -1000
    simCacheAdvisorBuildings = -1
    simCacheHasLeveling = false
    lastFrameKey = ''
    isoTerrainKey = ''
    minimapBaseKey = ''
  }

  function storageAdapter(): { getItem?: (k: string) => string | null, setItem?: (k: string, v: string) => void } | null {
    const g = globalThis as { localStorage?: { getItem?: (k: string) => string | null, setItem?: (k: string, v: string) => void } }
    return g.localStorage ?? null
  }

  function listSavedSlots(): string[] {
    if (cachedSavedSlots) return cachedSavedSlots
    const names = new Set<string>(memorySlots.keys())
    try {
      const store = storageAdapter()
      const indexRaw = store?.getItem?.('settlers:native:slots')
      if (indexRaw) {
        const parsed = JSON.parse(indexRaw) as string[]
        if (Array.isArray(parsed)) for (const n of parsed) names.add(String(n))
      }
    }
    catch { /* ignore */ }
    cachedSavedSlots = [...names].sort()
    return cachedSavedSlots
  }

  function syncAudioLoops(): void {
    if (!soundEnabled || !session) return
    audioScheduler.setVolume('music', musicVolume / 100)
    audioScheduler.setVolume('sfx', sfxVolume / 100)
    audioScheduler.setVolume('ambience', ambienceVolume / 100)
    audioScheduler.startMusic(civilization, session.state.tick)
    audioScheduler.startAmbience(ambienceAt(session, 1, { x: Math.round(cameraX), y: Math.round(cameraY) }), session.state.tick)
  }

  const listeners = new Set<(snap: NativeSettlementSnapshot) => void>()
  const frameListeners = new Set<() => void>()

  function notifyFrameOnly(): void {
    for (const listener of frameListeners)
      listener()
  }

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
    aiDrivers = []
    lastReportedOutcome = 'playing'
    skirmishActive = false
    opponentCiv = null
    replayOrders = 0
    cameraX = startX
    cameraY = startY
    cameraZoom = 1
    cursorX = null
    cursorY = null
    inspectedTile = 'Tap the map to inspect a tile or place a building'
    lastAction = reason
    cachedAuditIssues = audit(session.context).length
    verified = cachedAuditIssues === 0
    invalidateSimCache()
    audioScheduler.resetSession(session.state.events)
    if (soundEnabled) syncAudioLoops()
  }

  createFresh()

  function refreshSimCache(): void {
    const { state } = session
    if (
      simCacheSession === session
      && simCacheTick === state.tick
      && simCacheNextId === state.nextId
      && simCacheNav === state.navigation
    ) {
      return
    }
    const goods: Record<string, number> = {}
    for (const st of state.stacks.values()) {
      if (st.owner === 1 && st.amount > 0) goods[st.good] = (goods[st.good] ?? 0) + st.amount
    }
    const professions: Record<string, number> = {}
    let settlers = 0
    for (const s of state.settlers.values()) {
      if (s.owner !== 1) continue
      settlers++
      professions[s.profession] = (professions[s.profession] ?? 0) + 1
      if (s.cargo) goods[s.cargo] = (goods[s.cargo] ?? 0) + 1
    }
    const soldiers = (professions.swordsman ?? 0)
      + (professions.bowman ?? 0)
      + (professions.pikeman ?? 0)
      + (professions.spearman ?? 0)
      + (professions.soldier ?? 0)

    const buildingCounts: Record<string, number> = {}
    let hasLeveling = false
    for (const building of state.buildings.values()) {
      if (building.phase === 'leveling') hasLeveling = true
      if (building.owner !== 1) continue
      buildingCounts[building.type] = (buildingCounts[building.type] ?? 0) + 1
    }
    simCacheHasLeveling = hasLeveling

    const viewer = state.players[0]!
    const ownerLayer = state.map.owner
    const exploredLayer = viewer.explored
    const ownerWords = wordsOf(ownerLayer)
    let territoryTiles = 0
    for (let i = 0, n = ownerLayer.length; i < n; i++) {
      if (ownerWords && (i & 3) === 0) {
        while (i + 4 <= n && ownerWords[i >> 2] === 0) i += 4
        if (i >= n) break
      }
      if (ownerLayer[i] === 1 && exploredLayer[i] === 1) territoryTiles++
    }

    const bCount = state.buildings.size
    if (
      simCacheSession !== session
      || simCacheAdvisorBuildings !== bCount
      || state.tick - simCacheAdvisorTick >= 10
      || state.tick < simCacheAdvisorTick
    ) {
      const kampfkraft = computeFightingPower(session, 1)
      const chains = diagnoseSupplyChains(session, 1)
      const attention = chains.find(c => c.status !== 'healthy')
      simCacheAdvisorSummary = attention
        ? `${attention.title}: ${attention.summary}`
        : `All supply chains healthy · Kampfkraft ${kampfkraft.homePercent}%`
      simCacheAdvisorTick = state.tick
      simCacheAdvisorBuildings = bCount
    }

    simCacheSession = session
    simCacheTick = state.tick
    simCacheNextId = state.nextId
    simCacheNav = state.navigation
    simCacheChecksum = session.checksum()
    simCacheGoods = goods
    simCacheProfessions = professions
    simCacheBuildingCounts = buildingCounts
    simCacheSettlers = settlers
    simCacheSoldiers = soldiers
    simCacheTerritoryTiles = territoryTiles
    simCacheManna = viewer.religion?.manna ?? 0
    const rawOutcome = state.mission?.outcome['1']
    simCacheOutcome = rawOutcome === 'won' ? 'victory' : rawOutcome === 'lost' ? 'defeat' : 'playing'
    simCacheScoreTotal = territoryTiles * 2 + bCount * 25 + settlers * 5 + (goods.gold ?? 0) * 15
  }

  function snapshot(): NativeSettlementSnapshot {
    refreshSimCache()
    const identity = getRulesIdentity(rules)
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
      tick: simCacheTick,
      checksum: simCacheChecksum,
      logs: simCacheGoods.log ?? 0,
      planks: simCacheGoods.plank ?? 0,
      stone: simCacheGoods.stone ?? 0,
      hammers: simCacheGoods.hammer ?? 0,
      shovels: simCacheGoods.shovel ?? 0,
      axes: simCacheGoods.axe ?? 0,
      saws: simCacheGoods.saw ?? 0,
      pickaxes: simCacheGoods.pickaxe ?? 0,
      bread: simCacheGoods.bread ?? 0,
      gold: simCacheGoods.gold ?? 0,
      settlers: simCacheSettlers,
      carriers: simCacheProfessions.carrier ?? 0,
      builders: simCacheProfessions.builder ?? 0,
      diggers: simCacheProfessions.digger ?? 0,
      soldiers: simCacheSoldiers,
      buildings: session.state.buildings.size,
      territoryTiles: simCacheTerritoryTiles,
      replayOrders,
      auditIssues: cachedAuditIssues,
      verified,
      territoryMode,
      settlerMode,
      showBuildings,
      speed,
      lastAction,
      cameraX: Math.round(cameraX),
      cameraY: Math.round(cameraY),
      cameraZoom: Number(cameraZoom.toFixed(2)),
      selectedTool,
      cursorX,
      cursorY,
      inspectedTile,
      soundEnabled,
      musicVolume,
      sfxVolume,
      ambienceVolume,
      scoreTotal: simCacheScoreTotal,
      advisorSummary: simCacheAdvisorSummary,
      savedSlots: [...listSavedSlots()],
      renderStyle,
      skirmishActive,
      opponentCiv,
      opponentDifficulty,
      opponentPersonality,
      manna: simCacheManna,
      outcome: simCacheOutcome,
      goods: { ...simCacheGoods },
      professions: { ...simCacheProfessions },
      buildingCounts: { ...simCacheBuildingCounts },
    }
  }

  function advance(ticks = 5): NativeSettlementSnapshot {
    if (!Number.isInteger(ticks) || ticks < 1 || ticks > 5000)
      throw new RangeError('Ticks must be an integer between 1 and 5000.')
    if (aiDrivers.length && skirmishActive) {
      for (let step = 0; step < ticks; step++) {
        for (const driver of aiDrivers) {
          stepAI(session, driver.ai, driver.sequence)
        }
        recorder.advance(1)
      }
    }
    else {
      recorder.advance(ticks)
    }
    if (soundEnabled) {
      const spatial = { center: { x: Math.round(cameraX), y: Math.round(cameraY) }, mapWidth }
      audioScheduler.updateSession(session.state.events, 1, spatial)
      audioScheduler.updateWorkerSounds(session, 1, spatial)
    }
    const rawOutcome = session.state.mission?.outcome['1']
    const nextOutcome = rawOutcome === 'won' ? 'victory' : rawOutcome === 'lost' ? 'defeat' : 'playing'
    if (nextOutcome !== 'playing' && nextOutcome !== lastReportedOutcome) {
      lastReportedOutcome = nextOutcome
      triggerNativeNotificationHaptic(nextOutcome === 'victory' ? 'success' : 'warning')
      lastAction = nextOutcome === 'victory'
        ? `Victory! You defeated ${CIVILIZATION_LABELS[opponentCiv ?? 'egyptian']} AI.`
        : `Defeat — ${CIVILIZATION_LABELS[opponentCiv ?? 'egyptian']} AI claimed your territory.`
    }
    else {
      lastAction = `Advanced ${ticks} tick${ticks === 1 ? '' : 's'}`
    }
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

  function setTool(tool: NativeToolMode): NativeSettlementSnapshot {
    selectedTool = tool
    lastAction = tool === 'inspect' ? 'Inspect mode active' : `Tap map to place ${tool}`
    if (soundEnabled) audioScheduler.playUi('click', session.state.tick)
    return notify()
  }

  function panCamera(dxNorm: number, dyNorm: number): NativeSettlementSnapshot {
    const viewSpanX = mapWidth / cameraZoom
    const viewSpanY = mapHeight / cameraZoom
    cameraX = Math.max(0, Math.min(mapWidth - 1, cameraX - dxNorm * viewSpanX))
    cameraY = Math.max(0, Math.min(mapHeight - 1, cameraY - dyNorm * viewSpanY))
    return notify()
  }

  /** High-frequency touch pan that repaints the surface without cloning snapshots or waking sibling tabs. */
  function panCameraFast(dxNorm: number, dyNorm: number): void {
    const viewSpanX = mapWidth / cameraZoom
    const viewSpanY = mapHeight / cameraZoom
    const nextX = Math.max(0, Math.min(mapWidth - 1, cameraX - dxNorm * viewSpanX))
    const nextY = Math.max(0, Math.min(mapHeight - 1, cameraY - dyNorm * viewSpanY))
    if (nextX === cameraX && nextY === cameraY) return
    cameraX = nextX
    cameraY = nextY
    notifyFrameOnly()
  }

  function zoomCamera(deltaScale: number): NativeSettlementSnapshot {
    if (!Number.isFinite(deltaScale) || deltaScale <= 0) return snapshot()
    cameraZoom = Math.max(1, Math.min(4, cameraZoom * deltaScale))
    lastAction = `Camera zoom ${cameraZoom.toFixed(1)}x`
    return notify()
  }

  /** High-frequency touch pinch zoom that repaints the surface and returns the rounded zoom level. */
  function zoomCameraFast(deltaScale: number): number {
    if (!Number.isFinite(deltaScale) || deltaScale <= 0) return Number(cameraZoom.toFixed(2))
    const nextZoom = Math.max(1, Math.min(4, cameraZoom * deltaScale))
    if (Math.abs(nextZoom - cameraZoom) < 0.002) return Number(cameraZoom.toFixed(2))
    cameraZoom = nextZoom
    lastAction = `Camera zoom ${cameraZoom.toFixed(1)}x`
    notifyFrameOnly()
    return Number(cameraZoom.toFixed(2))
  }

  function setCameraZoom(zoom: number): NativeSettlementSnapshot {
    if (!Number.isFinite(zoom) || zoom <= 0) return snapshot()
    cameraZoom = Math.max(1, Math.min(4, zoom))
    lastAction = `Camera zoom ${cameraZoom.toFixed(1)}x`
    return notify()
  }

  function resetCamera(): NativeSettlementSnapshot {
    cameraX = Math.floor(mapWidth / 2)
    cameraY = Math.floor(mapHeight / 2)
    cameraZoom = 1
    lastAction = 'Camera recentered'
    return notify()
  }

  function surfaceToTile(nx: number, ny: number): { x: number, y: number } {
    const clampedX = Math.max(0, Math.min(0.9999, nx))
    const clampedY = Math.max(0, Math.min(0.9999, ny))
    const viewW = mapWidth / cameraZoom
    const viewH = mapHeight / cameraZoom
    const left = Math.max(0, Math.min(mapWidth - viewW, cameraX - viewW / 2))
    const top = Math.max(0, Math.min(mapHeight - viewH, cameraY - viewH / 2))
    const x = Math.max(0, Math.min(mapWidth - 1, Math.floor(left + clampedX * viewW)))
    const y = Math.max(0, Math.min(mapHeight - 1, Math.floor(top + clampedY * viewH)))
    return { x, y }
  }

  function describeTile(x: number, y: number): string {
    for (const b of session.state.buildings.values()) {
      if (Math.abs(b.x - x) <= 1 && Math.abs(b.y - y) <= 1) {
        return `${b.type} (${b.phase}) at (${b.x}, ${b.y})`
      }
    }
    const idx = y * mapWidth + x
    const owner = session.state.map.owner[idx] ?? 0
    const ground = session.context.terrain[session.state.map.terrain[idx] ?? 0]?.id ?? 'land'
    return `(${x}, ${y}) · ${ground} · ${owner === 1 ? 'Your territory' : owner === 0 ? 'Unclaimed' : `Seat ${owner}`}`
  }

  function buildAt(buildingId: NativeQuickBuilding, targetX: number, targetY: number): NativeSettlementSnapshot {
    for (let radius = 0; radius <= 3; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const x = targetX + dx
          const y = targetY + dy
          if (x < 2 || y < 2 || x >= mapWidth - 2 || y >= mapHeight - 2) continue
          if (session.placement(1, buildingId, x, y) !== null) continue
          const before = session.state.buildings.size
          enqueueInternal('build', { building: buildingId, x, y })
          if (session.state.buildings.size > before) {
            cursorX = x
            cursorY = y
            inspectedTile = `Placed ${buildingId} at (${x}, ${y})`
            lastAction = inspectedTile
            if (soundEnabled) audioScheduler.playUi('place', session.state.tick)
            return notify()
          }
        }
      }
    }
    cursorX = targetX
    cursorY = targetY
    inspectedTile = `Cannot place ${buildingId} near (${targetX}, ${targetY})`
    lastAction = inspectedTile
    triggerNativeNotificationHaptic('error')
    if (soundEnabled) audioScheduler.playUi('reject', session.state.tick)
    return notify()
  }

  function setRenderStyle(style: NativeRenderStyle): NativeSettlementSnapshot {
    renderStyle = style
    lastAction = style === 'isometric' ? 'Isometric shaded viewport active' : 'Classic tactical minimap active'
    return notify()
  }

  function startSkirmish(opts: NativeSkirmishOptions = {}): NativeSettlementSnapshot {
    session.dispose()
    civilization = opts.civilization ?? civilization
    opponentCiv = opts.opponentCiv ?? (civilization === 'roman' ? 'egyptian' : 'roman')
    opponentDifficulty = opts.difficulty ?? 'normal'
    opponentPersonality = opts.personality ?? 'balanced'
    seed = opts.seed ?? (seed + 7)
    const template = opts.template ?? 'continent'
    const victory = opts.victory ?? 'elimination'
    const allCivs: NativeCivilization[] = ['roman', 'egyptian', 'asian', 'amazon']
    const allyCiv = allCivs.find(c => c !== civilization && c !== opponentCiv) ?? 'asian'
    const rival2Civ = allCivs.find(c => c !== civilization && c !== opponentCiv && c !== allyCiv) ?? 'amazon'
    const players = opts.coop
      ? [
          { name: CIVILIZATION_PLAYER_NAMES[civilization], civilization, controller: 'human' as const, team: 1 },
          { name: `Allied ${CIVILIZATION_PLAYER_NAMES[allyCiv]}`, civilization: allyCiv, controller: 'computer' as const, team: 1, difficulty: opponentDifficulty },
          { name: `AI ${CIVILIZATION_PLAYER_NAMES[opponentCiv]}`, civilization: opponentCiv, controller: 'computer' as const, team: 2, difficulty: opponentDifficulty },
          { name: `AI ${CIVILIZATION_PLAYER_NAMES[rival2Civ]}`, civilization: rival2Civ, controller: 'computer' as const, team: 2, difficulty: opponentDifficulty },
        ]
      : [
          { name: CIVILIZATION_PLAYER_NAMES[civilization], civilization, controller: 'human' as const, team: 1 },
          { name: `AI ${CIVILIZATION_PLAYER_NAMES[opponentCiv]}`, civilization: opponentCiv, controller: 'computer' as const, team: 2, difficulty: opponentDifficulty },
        ]

    session = createSkirmishSession({
      seed,
      template,
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory,
      players,
    })
    rules = session.rules
    mapWidth = session.state.map.width
    mapHeight = session.state.map.height
    recorder = record(session)
    nextSeq = 0
    replayOrders = 0
    skirmishActive = true
    lastReportedOutcome = 'playing'
    aiDrivers = players
      .map((p, idx) => ({ player: idx + 1, ...p }))
      .filter(p => p.controller === 'computer')
      .map(p => ({
        player: p.player,
        ai: createFullAI(p.player, { difficulty: opponentDifficulty, personality: opponentPersonality }),
        sequence: { next: 0 },
      }))

    let homeX = Math.floor(mapWidth / 2)
    let homeY = Math.floor(mapHeight / 2)
    for (const b of session.state.buildings.values()) {
      if (b.owner === 1) {
        homeX = b.x
        homeY = b.y
        if (b.type === 'castle') break
      }
    }
    cameraX = homeX
    cameraY = homeY
    cameraZoom = 1.5
    cursorX = null
    cursorY = null
    cachedAuditIssues = audit(session.context).length
    verified = cachedAuditIssues === 0
    invalidateSimCache()
    audioScheduler.resetSession(session.state.events)
    if (soundEnabled) syncAudioLoops()
    lastAction = opts.coop
      ? `2v2 Co-op started vs ${CIVILIZATION_LABELS[opponentCiv]} & ${CIVILIZATION_LABELS[rival2Civ]} (${opponentDifficulty})`
      : `Skirmish started vs ${CIVILIZATION_LABELS[opponentCiv]} (${opponentDifficulty} · ${opponentPersonality})`
    return notify()
  }

  function recruitSoldier(profession: 'swordsman' | 'bowman' | 'spearman' = 'swordsman'): NativeSettlementSnapshot {
    const ok = enqueueInternal('recruit', { profession })
    lastAction = ok ? `Ordered ${profession} recruitment` : `Need Barracks & weapon to recruit ${profession}`
    if (soundEnabled) audioScheduler.playUi(ok ? 'order' : 'reject', session.state.tick)
    return notify()
  }

  function marchArmy(targetX?: number, targetY?: number): NativeSettlementSnapshot {
    const soldiers: number[] = []
    for (const s of session.state.settlers.values()) {
      if (s.owner === 1 && s.soldier && !s.inside && s.aboard === undefined) soldiers.push(s.id)
    }
    if (!soldiers.length) {
      lastAction = 'No field soldiers ready to march'
      if (soundEnabled) audioScheduler.playUi('reject', session.state.tick)
      return notify()
    }
    let tx = targetX
    let ty = targetY
    if (tx === undefined || ty === undefined) {
      if (skirmishActive) {
        let bestDist = Infinity
        for (const b of session.state.buildings.values()) {
          if (!hostile(session.state, 1, b.owner)) continue
          const d = Math.hypot(b.x - cameraX, b.y - cameraY)
          if (d < bestDist) {
            bestDist = d
            tx = b.x
            ty = b.y
          }
        }
      }
      tx ??= Math.min(mapWidth - 4, Math.round(cameraX) + 6)
      ty ??= Math.round(cameraY)
    }
    const ok = enqueueInternal('move-soldiers', { soldiers, x: tx, y: ty })
    lastAction = ok ? `Marched ${soldiers.length} soldier${soldiers.length === 1 ? '' : 's'} to (${tx}, ${ty})` : 'March order refused'
    if (soundEnabled) audioScheduler.playUi(ok ? 'order' : 'reject', session.state.tick)
    return notify()
  }

  function promoteSoldiers(profession: 'swordsman' | 'bowman' | 'spearman' = 'swordsman'): NativeSettlementSnapshot {
    const ok = enqueueInternal('promote', { profession })
    lastAction = ok ? `Promoted ${profession} rank!` : 'Not enough manna to promote yet'
    if (soundEnabled) audioScheduler.playUi(ok ? 'milestone' : 'reject', session.state.tick)
    return notify()
  }

  function tapSurface(nx: number, ny: number): NativeSettlementSnapshot {
    const { x, y } = surfaceToTile(nx, ny)
    if (selectedTool === 'march') {
      triggerNativeHaptic('medium')
      cursorX = x
      cursorY = y
      return marchArmy(x, y)
    }
    if (selectedTool !== 'inspect') {
      triggerNativeHaptic('medium')
      return buildAt(selectedTool, x, y)
    }
    triggerNativeHaptic('selection')
    cursorX = x
    cursorY = y
    inspectedTile = describeTile(x, y)
    lastAction = inspectedTile
    if (soundEnabled) audioScheduler.playUi('select', session.state.tick)
    return notify()
  }

  function longPressSurface(nx: number, ny: number): NativeSettlementSnapshot {
    const { x, y } = surfaceToTile(nx, ny)
    triggerNativeHaptic('light')
    cursorX = x
    cursorY = y
    inspectedTile = describeTile(x, y)
    lastAction = inspectedTile
    if (soundEnabled) audioScheduler.playUi('select', session.state.tick)
    return notify()
  }

  async function toggleSound(): Promise<NativeSettlementSnapshot> {
    if (soundEnabled) {
      soundEnabled = false
      audioScheduler.setMuted(true)
      lastAction = 'Audio muted'
      return notify()
    }
    try {
      await audioBackend.prepare()
    }
    catch {
      // Headless / desktop test hosts may lack AudioContext; scheduler still tracks state safely.
    }
    audioScheduler.resetSession(session.state.events)
    audioScheduler.setMuted(false)
    soundEnabled = true
    syncAudioLoops()
    lastAction = 'Native audio active'
    return notify()
  }

  function setAudioVolume(channel: AudioChannel, percent: number): NativeSettlementSnapshot {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)))
    if (channel === 'music') musicVolume = clamped
    else if (channel === 'sfx') sfxVolume = clamped
    else if (channel === 'ambience') ambienceVolume = clamped
    audioScheduler.setVolume(channel, clamped / 100)
    lastAction = `${channel} volume ${clamped}%`
    return notify()
  }

  function saveSlot(slotName = 'autosave'): NativeSettlementSnapshot {
    const serialized = JSON.stringify({ presetId: activePreset.id, civilization, seed, mapWidth, mapHeight, envelope: save(session) })
    memorySlots.set(slotName, serialized)
    cachedSavedSlots = null
    try {
      const store = storageAdapter()
      store?.setItem?.(`settlers:native:slot:${slotName}`, serialized)
      store?.setItem?.('settlers:native:slots', JSON.stringify(listSavedSlots()))
    }
    catch { /* ignore */ }
    lastAction = `Saved slot "${slotName}" (tick ${session.state.tick})`
    return notify()
  }

  function loadSlot(slotName = 'autosave'): NativeSettlementSnapshot {
    let raw = memorySlots.get(slotName) ?? null
    if (!raw) {
      try { raw = storageAdapter()?.getItem?.(`settlers:native:slot:${slotName}`) ?? null }
      catch { raw = null }
    }
    if (!raw) {
      lastAction = `No save found in "${slotName}"`
      return notify()
    }
    try {
      const parsed = JSON.parse(raw) as { civilization: NativeCivilization, seed: number, mapWidth: number, mapHeight: number, envelope: ReturnType<typeof save> }
      const nextRules = rulesForCivilization(parsed.civilization ?? civilization)
      const restored = restore(parsed.envelope, nextRules)
      session.dispose()
      civilization = parsed.civilization ?? civilization
      rules = nextRules
      seed = parsed.seed ?? seed
      mapWidth = parsed.mapWidth ?? mapWidth
      mapHeight = parsed.mapHeight ?? mapHeight
      session = restored
      recorder = record(session)
      nextSeq = 0
      cachedAuditIssues = audit(session.context).length
      verified = cachedAuditIssues === 0
      invalidateSimCache()
      audioScheduler.resetSession(session.state.events)
      if (soundEnabled) syncAudioLoops()
      lastAction = `Loaded slot "${slotName}" (tick ${session.state.tick})`
    }
    catch {
      lastAction = `Could not restore slot "${slotName}"`
    }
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
    const liveIssues = audit(session.context).length
    cachedAuditIssues = liveIssues
    const issues = liveIssues + audit(restored.context).length
    restored.dispose()
    verified = checksum === restoredChecksum && replay.ok && replay.checksum === checksum && issues === 0
    triggerNativeNotificationHaptic(verified ? 'success' : 'error')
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

  /** Renders a shaded isometric hill-relief viewport with miniature faction buildings and walking settlers. */
  function paintIsometricFrame(): NativeSettlementFrame {
    const w = 192, h = 144
    const pixelCount = w * h
    if (!frameBuffer || frameWidth !== w || frameHeight !== h) {
      frameBuffer = new Uint32Array(pixelCount)
      frameWidth = w
      frameHeight = h
    }
    if (!isoTerrainBuffer || isoTerrainBuffer.length !== pixelCount) {
      isoTerrainBuffer = new Uint32Array(pixelCount)
      isoTerrainKey = ''
    }
    const { map, buildings, settlers } = session.state
    const viewer = session.state.players[0]!
    const viewSpan = Math.max(10, Math.round(28 / cameraZoom))
    const x0 = Math.max(0, Math.floor(cameraX - viewSpan))
    const x1 = Math.min(map.width - 1, Math.ceil(cameraX + viewSpan))
    const y0 = Math.max(0, Math.floor(cameraY - viewSpan))
    const y1 = Math.min(map.height - 1, Math.ceil(cameraY + viewSpan))
    const tileW = Math.max(4, Math.round(6 * cameraZoom))
    const tileH = Math.max(2, Math.round(3 * cameraZoom))
    const halfTileW = tileW * 0.5, halfTileH = tileH * 0.5
    const tileWShift = tileW >> 1, tileHShift = tileH >> 1
    const cx = w >> 1, cy = h >> 1

    const hasLeveling = simCacheSession === session && simCacheTick === session.state.tick
      ? simCacheHasLeveling
      : (() => {
          for (const b of buildings.values()) if (b.phase === 'leveling') return true
          return false
        })()
    const visBucket = Math.floor(session.state.tick / Math.max(1, rules.visibility.interval))
    const nextIsoKey = `${session.state.navigation}:${visBucket}:${hasLeveling ? session.state.tick : 0}:${Math.round(cameraX * 4)}:${Math.round(cameraY * 4)}:${Math.round(cameraZoom * 100)}:${map.width}:${map.height}`
    if (nextIsoKey !== isoTerrainKey) {
      isoTerrainKey = nextIsoKey
      isoTerrainBuffer.fill(0xFF0B0A09)
      const isoLut = getIsoTerrainArgbLut(rules)
      const mapW = map.width, expArr = viewer.explored, visArr = viewer.visible
      const elevArr = map.elevation, terrArr = map.terrain, ownArr = map.owner
      const maxTerr = rules.terrain.length - 1
      for (let ty = y0; ty <= y1; ty++) {
        const row = ty * mapW
        const dy = ty - cameraY
        const tyDiv4 = (ty & 3) === 0
        for (let tx = x0; tx <= x1; tx++) {
          const idx = row + tx
          if (!expArr[idx]) continue
          const elev = elevArr[idx]!
          const elevRight = tx + 1 < mapW ? elevArr[idx + 1]! : elev
          let shadeIdx = elev - elevRight + 5
          if (shadeIdx < 0) shadeIdx = 0
          else if (shadeIdx >= ISO_SHADE_LEVELS) shadeIdx = ISO_SHADE_LEVELS - 1
          const tCode = terrArr[idx]!
          const argb = isoLut[((tCode <= maxTerr ? tCode : 0) * 2 + (visArr[idx] ? 1 : 0)) * ISO_SHADE_LEVELS + shadeIdx]!
          const dx = tx - cameraX
          const sx = cx + Math.round((dx - dy) * halfTileW)
          const sy = cy + Math.round((dx + dy) * halfTileH - elev * 0.8)
          if (sx + tileWShift < 0 || sx - tileWShift >= w || sy + tileHShift < 0 || sy - tileHShift >= h) continue
          fillRectArgb(isoTerrainBuffer, w, h, sx - tileWShift, sy - tileHShift, tileW, tileH, argb)
          const owner = ownArr[idx]!
          if (owner === 1 && ((tx & 3) === 0 || tyDiv4)) plotArgb(isoTerrainBuffer, w, h, sx, sy, 0xFFEAB308)
          else if (owner === 2 && ((tx & 3) === 0 || tyDiv4)) plotArgb(isoTerrainBuffer, w, h, sx, sy, 0xFFEF4444)
        }
      }
    }
    frameBuffer.set(isoTerrainBuffer)
    if (showBuildings) {
      for (const b of buildings.values()) {
        if (b.x < x0 - 2 || b.x > x1 + 2 || b.y < y0 - 2 || b.y > y1 + 2) continue
        const idx = b.y * map.width + b.x
        if (b.owner !== 1 && viewer.visible[idx] !== 1) continue
        const elev = map.elevation[idx] ?? 0
        const sx = cx + Math.round(((b.x - cameraX) - (b.y - cameraY)) * halfTileW)
        const sy = cy + Math.round(((b.x - cameraX) + (b.y - cameraY)) * halfTileH - elev * 0.8)
        if (sx + 5 < 0 || sx - 5 >= w || sy < 0 || sy - 9 >= h) continue
        const wall = b.phase === 'active' ? 0xFFD6C7AE : 0xFF9C8462
        const roof = b.owner === 1 ? 0xFFB84A32 : 0xFF2E6B9E
        fillRectArgb(frameBuffer, w, h, sx - 4, sy - 6, 8, 6, wall)
        fillRectArgb(frameBuffer, w, h, sx - 5, sy - 9, 10, 3, roof)
      }
    }
    for (const s of settlers.values()) {
      if (s.inside || s.aboard !== undefined) continue
      if (s.x < x0 - 1 || s.x > x1 + 1 || s.y < y0 - 1 || s.y > y1 + 1) continue
      const idx = s.y * map.width + s.x
      if (s.owner !== 1 && viewer.visible[idx] !== 1) continue
      const elev = map.elevation[idx] ?? 0
      const sx = cx + Math.round(((s.x - cameraX) - (s.y - cameraY)) * halfTileW)
      const sy = cy + Math.round(((s.x - cameraX) + (s.y - cameraY)) * halfTileH - elev * 0.8)
      if (sx + 1 < 0 || sx - 1 >= w || sy < 0 || sy - 3 >= h) continue
      const col = s.soldier ? (s.owner === 1 ? 0xFFFDE047 : 0xFFF87171) : 0xFFF5F5F4
      fillRectArgb(frameBuffer, w, h, sx - 1, sy - 3, 2, 3, col)
    }
    if (cursorX !== null && cursorY !== null) {
      const idx = cursorY * map.width + cursorX
      const elev = map.elevation[idx] ?? 0
      const sx = cx + Math.round(((cursorX - cameraX) - (cursorY - cameraY)) * halfTileW)
      const sy = cy + Math.round(((cursorX - cameraX) + (cursorY - cameraY)) * halfTileH - elev * 0.8)
      for (let d = -3; d <= 3; d++) { plotArgb(frameBuffer, w, h, sx + d, sy, 0xFFF5C451); plotArgb(frameBuffer, w, h, sx, sy + d, 0xFFF5C451) }
    }
    return { pixels: frameBuffer, width: w, height: h }
  }

  /** Renders the live player observation (cropped/zoomed to camera with golden tile reticle) into 0xAARRGGBB words for `<RenderSurface>`. */
  function paintFrame(): NativeSettlementFrame {
    const key = `${renderStyle}:${session.state.tick}:${session.state.nextId}:${session.state.navigation}:${Math.round(cameraX * 4)}:${Math.round(cameraY * 4)}:${Math.round(cameraZoom * 100)}:${cursorX ?? -1}:${cursorY ?? -1}:${territoryMode}:${settlerMode}:${showBuildings ? 1 : 0}:${mapWidth}:${mapHeight}`
    if (frameBuffer && key === lastFrameKey) return { pixels: frameBuffer, width: frameWidth, height: frameHeight }
    lastFrameKey = key
    if (renderStyle === 'isometric') return paintIsometricFrame()
    const size = minimapSize(mapWidth, mapHeight)
    const pixelCount = size.width * size.height
    if (!frameBuffer || frameWidth !== size.width || frameHeight !== size.height) {
      frameBuffer = new Uint32Array(pixelCount)
      frameWidth = size.width
      frameHeight = size.height
    }
    const BACKDROP_ARGB = 0xFF0C0A09
    const minimapOpts = {
      territory: territoryMode,
      settlers: settlerMode,
      buildings: showBuildings,
    }
    const baseKey = `${session.state.tick}:${session.state.nextId}:${session.state.navigation}:${territoryMode}:${settlerMode}:${showBuildings ? 1 : 0}:${mapWidth}:${mapHeight}`
    if (!argbScratch || argbScratch.length !== pixelCount) {
      argbScratch = new Uint32Array(pixelCount)
      minimapBaseKey = ''
    }
    if (baseKey !== minimapBaseKey) {
      minimapBaseKey = baseKey
      minimapArgbForSession(session, 1, minimapOpts, undefined, argbScratch, BACKDROP_ARGB)
    }
    if (cameraZoom <= 1.01) {
      frameBuffer.set(argbScratch)
    }
    else {
      const argb = argbScratch
      const viewW = size.width / cameraZoom
      const viewH = size.height / cameraZoom
      const camPx = (cameraX / Math.max(1, mapWidth)) * size.width
      const camPy = (cameraY / Math.max(1, mapHeight)) * size.height
      const left = Math.max(0, Math.min(size.width - viewW, camPx - viewW / 2))
      const top = Math.max(0, Math.min(size.height - viewH, camPy - viewH / 2))
      const invW = viewW / size.width, invH = viewH / size.height
      const maxSx = size.width - 1, maxSy = size.height - 1
      for (let py = 0; py < size.height; py++) {
        const syRaw = (top + py * invH) | 0
        const sy = syRaw < maxSy ? syRaw : maxSy
        const rowOff = sy * size.width
        const dstOff = py * size.width
        for (let px = 0; px < size.width; px++) {
          const sxRaw = (left + px * invW) | 0
          const sx = sxRaw < maxSx ? sxRaw : maxSx
          frameBuffer[dstOff + px] = argb[rowOff + sx]!
        }
      }
    }
    // Draw a crisp golden cursor crosshair on the active tapped tile
    if (cursorX !== null && cursorY !== null) {
      const viewW = mapWidth / cameraZoom
      const viewH = mapHeight / cameraZoom
      const left = Math.max(0, Math.min(mapWidth - viewW, cameraX - viewW / 2))
      const top = Math.max(0, Math.min(mapHeight - viewH, cameraY - viewH / 2))
      const cx = Math.round(((cursorX - left) / viewW) * size.width)
      const cy = Math.round(((cursorY - top) / viewH) * size.height)
      const GOLD = 0xFFF5C451
      for (let d = -2; d <= 2; d++) {
        if (cx + d >= 0 && cx + d < size.width && cy >= 0 && cy < size.height) frameBuffer[cy * size.width + (cx + d)] = GOLD
        if (cy + d >= 0 && cy + d < size.height && cx >= 0 && cx < size.width) frameBuffer[(cy + d) * size.width + cx] = GOLD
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

  function subscribeFrame(listener: () => void): () => void {
    frameListeners.add(listener)
    return () => {
      frameListeners.delete(listener)
    }
  }

  function dispose(): void {
    listeners.clear()
    frameListeners.clear()
    audioScheduler.dispose()
    session.dispose()
  }

  function loadDailyTrial(): NativeSettlementSnapshot {
    const daily = dailyChallengeFor()
    const presetByCiv: Record<string, string> = {
      roman: 'roman-heartland',
      egyptian: 'nile-delta',
      asian: 'bamboo-valley',
      amazon: 'amazon-sanctuary',
    }
    loadPreset(presetByCiv[daily.civilization] ?? 'roman-heartland')
    setSeed(daily.seed)
    startSkirmish({ difficulty: daily.rivalDifficulty, personality: daily.rivalPersonality })
    triggerNativeNotificationHaptic('success')
    return snapshot()
  }

  return {
    get session() { return session },
    snapshot,
    advance,
    enqueue,
    build,
    buildAt,
    buildSawmill,
    setTool,
    setRenderStyle,
    startSkirmish,
    loadDailyTrial,
    recruitSoldier,
    marchArmy,
    promoteSoldiers,
    panCamera,
    panCameraFast,
    zoomCamera,
    zoomCameraFast,
    setCameraZoom,
    resetCamera,
    tapSurface,
    longPressSurface,
    toggleSound,
    setAudioVolume,
    saveSlot,
    loadSlot,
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
    subscribeFrame,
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

/**
 * Encodes the live native `<RenderSurface>` pixel framebuffer into a real
 * `data:image/png;base64,...` image URL using our zero-dependency PNG encoder.
 */
export function captureNativeSettlementPngDataUrl(settlement: NativeSettlementController): string {
  const frame = settlement.paintFrame()
  return encodeArgbFramebufferToPngDataUrl(frame.pixels, frame.width, frame.height)
}

/**
 * Registers background/suspend auto-checkpoint handlers across Craft's native
 * app lifecycle bridge and web visibility APIs so mobile/desktop players never
 * lose ticks on swipe-away. Returns a cleanup function.
 */
export function installNativeLifecycleAutosave(settlement: NativeSettlementController): () => void {
  const flush = () => {
    try {
      settlement.saveSlot('autosave')
    }
    catch { /* ignore storage errors on shutdown */ }
  }
  const cleanups: Array<() => void> = []
  const craftApp = (globalThis as { craft?: { app?: { on?: (event: string, fn: () => void) => (() => void) | void } } }).craft?.app
  if (typeof craftApp?.on === 'function') {
    for (const ev of ['background', 'willResignActive', 'willTerminate']) {
      const off = craftApp.on(ev, flush)
      if (typeof off === 'function') cleanups.push(off)
    }
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const onVis = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onVis)
    cleanups.push(() => document.removeEventListener('visibilitychange', onVis))
  }
  return () => {
    for (const fn of cleanups) {
      try { fn() }
      catch { /* ignore */ }
    }
  }
}

/**
 * Copies a base64-encoded PNG image to the native OS clipboard via Craft's
 * `craft.clipboard.writeImage` bridge (iOS `UIPasteboard.general.image` / Android `ClipboardManager`).
 */
export async function copyNativeClipboardImage(imageBase64: string): Promise<boolean> {
  const craft = (globalThis as { craft?: { clipboard?: { writeImage?: (data: string) => Promise<boolean> | boolean } } }).craft
  if (typeof craft?.clipboard?.writeImage !== 'function') return false
  try {
    return Boolean(await craft.clipboard.writeImage(imageBase64))
  }
  catch {
    return false
  }
}
