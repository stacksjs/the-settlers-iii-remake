import { createSettlementArt } from './settlement-art'
import { createSiegeArt } from './siege-art'
import { createTerrainView, type TerrainLayer } from './terrain-view'
import { colorTorsoPixelsInPlace, DEFAULT_PLAYER_SLOTS, playerCSS } from './player-colors'
import type { Atlas, AtlasFrame, AtlasOverlay } from './assets'
import { loadFactionOverlay, type LazyFactionId } from './assets'
import { doorFlagAnchorFor, fortWindowSlotsFor, smokeAnchorFor } from './building-anchors'
import type { Point, Session, RulesProfile } from './engine'
import type { WatchItem } from './watch-frame'
import { pick, toView } from './engine/runtime'
import { hasWorkingArea } from './engine/rules'
import { buildingArt, scene, type SeatMotion } from './scene'
import { plotTiles } from './engine/site-claim'
import { pointOf } from './engine/geometry'
import { perceivedHeight } from './engine/perception'
import { createVfxPool, cameraShakeOffset, type ParticleKind } from './vfx'
import { evaluatePlacementYield } from './placement-yield'
import { alphaLut, drawAmbientWildlife, drawBottleneckTraceOverlay, drawGrowthAndWorldDetails, drawLevellingEffortDots, drawLivingWorldEffects, drawLogisticsHeatmapOverlay, drawMagicEyeOverlay, drawPatrolWaypointOverlay, drawPlacementWorkingAreaRing, drawSelectedMineVeinsOverlay, drawSupplyChainOverlay, rgbaAt } from './renderer-overlays'
import { drawPlacementSnapTether, drawPlacementSpotGrid, drawPlacementYieldBadge } from './renderer-placement'
import { drawAtmosphereLayer, resolveCycleAtmosphere, type AtmosphereMode } from './renderer-atmosphere'
import type { GraphicsQuality } from './i18n'
export { resolveCycleAtmosphere, type AtmosphereMode } from './renderer-atmosphere'
export { nearestPlacementSnapSpot } from './renderer-placement'
export type { GraphicsQuality } from './i18n'

// Presentation reads the session and the viewing player's sight. It never
// changes simulation state. Foreign units require current sight; persistent
// objects outside sight use the player's retained observations.
export interface Camera { x: number, y: number, zoom: number }
type PaintItem = WatchItem & { tile?: number, from?: Point, to?: Point, entity?: number, amount?: number, cargoCount?: number, productivity?: 'active' | 'waiting' | 'stalled', aura?: 'bless' | 'curse' | 'frozen', statusBadge?: 'growth' | 'fear' | 'morale' | 'shield' | 'motivate' | 'frozen' | 'no-arrows', diggers?: number, builders?: number, chopProgress?: number, workProgress?: number, profession?: string, deckUnits?: string[], deckCargo?: { good: string, count: number }[], shipBuild?: { kind: 'ferry' | 'cargo', progress: number }, roofBowmen?: { sprite: string, dir: number, progress?: number }[], windowInfantry?: { civ: string, variant: number }[], moving?: boolean, storedGoods?: { good: string, amount: number }[] }
const TREE_CHANGE_SPECIES = [0, 0, 1, 2, 2, 3, 3] as const
export type { TerrainLayer } from './terrain-view'

type RendererIntervention = NonNullable<NonNullable<RulesProfile['religion']>['interventions']>[number]
const PROFESSION_TOOL_SPRITE: Record<string, string> = {
  builder: 'carry:hammer',
  digger: 'carry:shovel',
  pioneer: 'carry:shovel',
  woodcutter: 'carry:axe',
  sawyer: 'carry:saw',
  stonecutter: 'carry:pickaxe',
  miner: 'carry:pickaxe',
  'coal-miner': 'carry:pickaxe',
  'iron-miner': 'carry:pickaxe',
  'gold-miner': 'carry:pickaxe',
  farmer: 'carry:scythe',
  fisher: 'carry:fishingrod',
  fisherman: 'carry:fishingrod',
}

const SHIP_PASSENGER_F = new Int8Array([2, -2, -2, 1, 1, -1, -1])
const SHIP_PASSENGER_R = new Int8Array([0, 1, -1, -1, 1, 1, -1])
const SHIP_CARGO_F = new Float32Array([0, 2.5, -2])

// Exact original 1998 rooftop archer battlement offsets from JSettlers fort XMLs (<occupyer type="BOWMAN">).
const FORT_ROOF_SLOTS: Record<string, readonly (readonly [number, number])[]> = {
  'small-tower': [[-7, -60], [13, -60]],
  'large-tower': [[-24, -27], [24, -27], [2, -74]],
  'castle': [[-12, -13], [8, -13], [-74, -54], [-54, -54], [-9, -92], [11, -92]],
  'amazon/small-tower': [[-7, -60], [13, -60]],
  'amazon/large-tower': [[-5, -93], [-20, -41], [0, -36]],
  'amazon/castle': [[-59, -57], [22, -3], [18, -70], [48, -50]],
  'egyptian/small-tower': [[-12, -52], [10, -52]],
  'egyptian/large-tower': [[-29, -39], [-6, -22], [-1, -78]],
  'egyptian/castle': [[45, -30], [-50, -36], [31, -47], [57, -28]],
  'asian/small-tower': [[-10, -54], [12, -54]],
  'asian/large-tower': [[-24, -36], [22, -36], [0, -72]],
  'asian/castle': [[8, -3], [-64, -53], [76, -64], [61, -74]],
}

// Isometric interior bay offsets for visible stored stacks inside Storage & Marketplace structures.
const STORAGE_BAY_SLOTS: readonly (readonly [number, number])[] = [
  [-18, -4], [0, -9], [16, -2], [-10, 6], [8, 4], [22, 10],
]

const SPECIALIST_OVERLAY_NAME: Record<string, string> = {
  digger: 'digger',
  builder: 'builder',
  stonecutter: 'stonecutter',
  woodcutter: 'woodcutter',
  forester: 'forester',
  farmer: 'farmer',
  fisher: 'fisher',
  fisherman: 'fisher',
  pioneer: 'pioneer',
  thief: 'thief',
  waterworker: 'waterworker',
  winegrower: 'winegrower',
  winemaker: 'winegrower',
  'charcoal-maker': 'charcoal',
  'charcoal-burner': 'charcoal',
  charcoal: 'charcoal',
  sawyer: 'sawyer',
  sawmiller: 'sawyer',
  butcher: 'butcher',
  slaughterer: 'butcher',
  smith: 'smith',
  weaponsmith: 'smith',
  toolsmith: 'smith',
  baker: 'baker',
  miner: 'miner',
  'coal-miner': 'miner',
  'iron-miner': 'miner',
  'gold-miner': 'miner',
  'sulfur-miner': 'miner',
  'gem-miner': 'miner',
  melter: 'melter',
  smelter: 'melter',
  miller: 'miller',
  healer: 'healer',
  'pig-farmer': 'pig-farmer',
  pigfarmer: 'pig-farmer',
  'donkey-farmer': 'pig-farmer',
  'donkey-breeder': 'pig-farmer',
  rancher: 'pig-farmer',
  alchemist: 'alchemist',
  beekeeper: 'beekeeper',
  apiarist: 'beekeeper',
  'mead-brewer': 'mead-brewer',
  meadmaker: 'mead-brewer',
  brewer: 'mead-brewer',
}

export function effectiveSettlerSpriteKey(sprite: string, profession?: string): string {
  if (!profession) return sprite
  const toolKey = PROFESSION_TOOL_SPRITE[profession]
  if (!toolKey) return sprite
  if (sprite === 'worker') return toolKey
  if (sprite.endsWith('/worker')) return `${sprite.slice(0, -6)}${toolKey}`
  return sprite
}

const rendererSpellCache = new WeakMap<RulesProfile, Map<string, RendererIntervention>>()
function rendererSpellOf(rules: RulesProfile, id: string): RendererIntervention | undefined {
  const list = rules.religion?.interventions
  if (!list?.length) return undefined
  let map = rendererSpellCache.get(rules)
  if (!map) {
    map = new Map()
    for (let i = 0; i < list.length; i++) {
      const entry = list[i]!
      map.set(entry.id, entry)
    }
    rendererSpellCache.set(rules, map)
  }
  return map.get(id)
}


export function createRenderer(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Your browser could not create the game canvas.')
  const siegeArt = createSiegeArt(canvas.ownerDocument)
  const settlementArt = createSettlementArt(canvas.ownerDocument)
  let atlas: Atlas | null = null, width = 0, height = 0, pixelRatio = 1
  const factionOverlayRequested = new Set<LazyFactionId>()
  // The pinned reference's ScreenPosition starts at 100%, preserving original sprite pixels.
  const camera: Camera = { x: 0, y: 0, zoom: 1 }
  const terrain = createTerrainView(canvas.ownerDocument)
  let terrainPlayer = 0
  let playerSlots: readonly number[] = DEFAULT_PLAYER_SLOTS
  let ownerColors: (string | undefined)[] = []
  const ownerColor = (owner: number): string => ownerColors[owner] ?? (ownerColors[owner] = playerCSS(playerSlots, owner))
  // Clothing is looked up for every settler and border post on screen, so the key is the frame itself.
  interface Tint { frame: AtlasFrame, slot: number, surface: HTMLCanvasElement }
  interface ComposedSprite { frame: AtlasFrame, slot: number, surface: HTMLCanvasElement, ox: number, oy: number, w: number, h: number }
  const tinted = new Set<Tint>(), tintLimit = 1024
  let tintsOf = new WeakMap<AtlasFrame, Tint[]>()
  const composed = new Set<ComposedSprite>(), composedLimit = 1024
  let composedOf = new WeakMap<AtlasFrame, ComposedSprite[]>()
  const siteBadgeWidthCache = new Map<string, number>()
  let borderShadowSprite: HTMLCanvasElement | null | undefined
  const clearTinted = (): void => {
    for (const { surface } of tinted) { surface.width = 0; surface.height = 0 }
    tinted.clear(); tintsOf = new WeakMap()
    for (const { surface } of composed) { surface.width = 0; surface.height = 0 }
    composed.clear(); composedOf = new WeakMap()
  }
  const overlayIcons = new Map<string, string | null>()
  function overlayIcon(key: string): string | null {
    const ov = atlas?.overlay
    if (!ov) return null
    if (overlayIcons.has(key)) return overlayIcons.get(key) ?? null
    const list = ov.frames.get(key)
    if (!list?.length) { overlayIcons.set(key, null); return null }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const f of list) {
      if (!f.width || !f.height) continue
      minX = Math.min(minX, f.offsetX)
      minY = Math.min(minY, f.offsetY)
      maxX = Math.max(maxX, f.offsetX + f.width)
      maxY = Math.max(maxY, f.offsetY + f.height)
    }
    if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) { overlayIcons.set(key, null); return null }
    const bw = maxX - minX, bh = maxY - minY
    const size = 72
    const scale = Math.min((size - 6) / bw, (size - 6) / bh, 1)
    const dw = Math.max(1, Math.round(bw * scale)), dh = Math.max(1, Math.round(bh * scale))
    const ox = Math.floor((size - dw) / 2), oy = Math.floor((size - dh) / 2)
    const surf = canvas.ownerDocument.createElement('canvas')
    surf.width = size; surf.height = size
    const g = surf.getContext('2d')
    if (!g) { overlayIcons.set(key, null); return null }
    g.imageSmoothingEnabled = scale < 1
    for (const f of list) {
      if (!f.width || !f.height) continue
      g.drawImage(
        ov.image, f.x, f.y, f.width, f.height,
        ox + (f.offsetX - minX) * scale, oy + (f.offsetY - minY) * scale,
        f.width * scale, f.height * scale,
      )
    }
    const url = surf.toDataURL('image/png')
    surf.width = 0; surf.height = 0
    overlayIcons.set(key, url)
    return url
  }
  type PingKind = 'gold' | 'move' | 'attack' | 'alert' | 'spell' | 'spell-lightning' | 'spell-freeze' | 'spell-curse' | 'spell-nature' | 'flare' | 'demolish' | 'siege-blast' | 'tree-burn' | 'ship-sink' | 'capture'
  const pings: { x: number, y: number, age: number, kind: PingKind }[] = []
  let lastEventRef: object | null = null
  const vfx = createVfxPool(320)
  let lastVfxTime: number | null = null
  const FORGE_BUILDINGS = new Set(['iron-smelter', 'gold-smelter', 'weaponsmith', 'toolsmith', 'bakery', 'charcoal-maker'])
  const CHIMNEY_BUILDINGS = new Set([
    'iron-smelter', 'gold-smelter', 'bakery', 'charcoal-maker', 'toolsmith', 'weaponsmith',
  ])
  const trackedSites = new Set<number>()
  const trackedLevelingSites = new Set<number>()
  const lastSoldierHp = new Map<number, number>()
  const lastSoldierRank = new Map<number, number>()
  const lastSoldierPos = new Map<number, { vx: number, vy: number, owner: number, dir: number }>()
  const lastBuildingHp = new Map<number, number>()
  const seenSoldiers = new Set<number>()
  const scratchView: Point = { x: 0, y: 0 }
  let trackedSession: object | null = null
  let sessionTrails: Uint8Array | undefined
  let footTraffic: Uint8Array | null = null
  let activeFootFlags: Uint8Array | null = null
  const activeFootTiles: number[] = []
  let footTrafficTick = -1
  let footTrafficSession: object | null = null

  const FOOT_FILLS = Array.from({ length: 8 }, (_, i) => `rgba(154, 126, 86, ${((i + 1) / 8 * 0.36).toFixed(3)})`)
  const FOAM_STROKES = Array.from({ length: 8 }, (_, i) => `rgba(225, 244, 255, ${(0.04 + (i / 7) * 0.21).toFixed(3)})`)
  const GLINT_STROKES = Array.from({ length: 8 }, (_, i) => `rgba(218, 240, 255, ${(0.03 + (i / 7) * 0.25).toFixed(3)})`)
  const RIPPLE_STROKES = Array.from({ length: 8 }, (_, i) => `rgba(232, 248, 255, ${((i + 1) / 8 * 0.42).toFixed(3)})`)
  const LUT_WINDOW_GLEAM = alphaLut('255, 224, 138')
  const LUT_WATER_SPLASH = alphaLut('216, 242, 255')
  const LUT_SHIP_WAKE = alphaLut('218, 242, 255')
  const LUT_LIGHTNING_BOLT = alphaLut('255, 252, 214')
  const LUT_FROST_CRYSTAL = alphaLut('176, 238, 255')
  const LUT_TUTORIAL_GOLD = alphaLut('250, 204, 21')
  const LUT_WOODCHIP = alphaLut('232, 196, 128')
  const LUT_FALL_LEAF = alphaLut('116, 178, 86')
  const LUT_FALL_DUST = alphaLut('202, 186, 152')
  const LUT_SMOKE_LIGHT = alphaLut('132, 124, 114')
  const LUT_SMOKE_DARK = alphaLut('38, 30, 26')
  const LUT_FIRE_ORANGE = alphaLut('255, 138, 42')
  const LUT_FIRE_CORE = alphaLut('255, 224, 118')
  const LUT_TRAIL_DUST = alphaLut('212, 186, 142')
  const LUT_LEVEL_DUST = alphaLut('196, 168, 126')
  const LUT_BUILD_SPARK = alphaLut('255, 228, 142')
  const LUT_BLESS_MOTE = alphaLut('255, 238, 168')
  const LUT_STRIKE_SPARK = alphaLut('255, 236, 158')
  const LUT_GONG_RING = alphaLut('255, 226, 130')
  const LUT_GONG_INNER = alphaLut('255, 246, 198')
  const LUT_CANNON_FLASH = alphaLut('255, 212, 102')
  const LUT_CANNON_SMOKE = alphaLut('224, 222, 214')
  const PING_LUTS: Record<string, readonly string[]> = {
    move: alphaLut('122, 232, 152'),
    attack: alphaLut('248, 114, 96'),
    alert: alphaLut('255, 178, 72'),
    'spell-lightning': alphaLut('255, 245, 168'),
    'spell-freeze': alphaLut('138, 224, 255'),
    'spell-curse': alphaLut('224, 96, 176'),
    'spell-nature': alphaLut('118, 232, 148'),
    spell: alphaLut('255, 224, 128'),
    flare: alphaLut('110, 228, 255'),
    capture: alphaLut('252, 211, 77'),
    gold: alphaLut('248, 212, 112'),
  }
  const waveDrawBuf = new Float64Array(96 * 3)
  const waterMaskCache = new WeakMap<RulesProfile, Uint8Array>()
  const fishIdCache = new WeakMap<RulesProfile, number>()
  const buildingSlugCache = new Map<string, string>()
  const buildingSlugOf = (sprite: string): string => {
    let slug = buildingSlugCache.get(sprite)
    if (slug === undefined) {
      const slash = sprite.lastIndexOf('/')
      const tail = slash >= 0 ? sprite.slice(slash + 1) : sprite
      slug = tail.startsWith('building:') ? tail.slice(9) : tail.startsWith('site:') ? tail.slice(5) : tail
      buildingSlugCache.set(sprite, slug)
    }
    return slug
  }
  const waterMaskOf = (rules: RulesProfile): Uint8Array => {
    let mask = waterMaskCache.get(rules)
    if (!mask) {
      mask = Uint8Array.from(rules.terrain, t => (t.water ? 1 : 0))
      waterMaskCache.set(rules, mask)
    }
    return mask
  }
  const fishGoodIdOf = (rules: RulesProfile): number => {
    let id = fishIdCache.get(rules)
    if (id === undefined) {
      id = rules.goods.indexOf('fish') + 1
      fishIdCache.set(rules, id)
    }
    return id
  }
  // Precomputed per-map water shimmer / shoreline foam / fish ripple mask:
  // bit 0 (1): shoreline foam candidate, bit 1 (2): open-water glint candidate, bit 2 (4): fish ripple candidate.
  interface WaterFeatureIndex {
    map: Session['state']['map']
    rules: RulesProfile
    /** Per-row sparse packed tuples [x, tile, flags, hash] for tiles with water features. */
    rowData: (Int32Array | null)[]
  }
  interface AmbientFloraIndex {
    map: Session['state']['map']
    rules: RulesProfile
    /** Per-row sparse packed tuples [x, tile, frame] for natural visual-only scenery-plant flora. */
    rowData: (Int32Array | null)[]
  }
  let ambientFloraIndex: AmbientFloraIndex | null = null
  let coastalWreckIndex: AmbientFloraIndex | null = null
  const MEADOW_FLORA_FRAMES = [0, 1, 2, 3, 4, 5, 15, 16, 17, 18, 19, 20, 21] as const
  const DESERT_FLORA_FRAMES = [10, 11, 12, 13] as const
  const SWAMP_FLORA_FRAMES = [27, 28, 29, 30, 31, 32] as const
  const ROCK_FLORA_FRAMES = [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51] as const
  function getCoastalWreckIndex(session: Session): AmbientFloraIndex {
    const { map } = session.state, { rules } = session
    if (coastalWreckIndex && coastalWreckIndex.map === map && coastalWreckIndex.rules === rules) return coastalWreckIndex
    const mapW = map.width, mapH = map.height, terr = map.terrain
    const waterMask = waterMaskOf(rules)
    const rowData: (Int32Array | null)[] = new Array(mapH).fill(null)
    const scratch: number[] = []
    for (let y = 2; y < mapH - 2; y++) {
      scratch.length = 0
      const row = y * mapW
      for (let x = 2; x < mapW - 2; x++) {
        const t = row + x
        if (waterMask[terr[t]!] !== 1) continue
        // Only place along genuine shoals/coastlines (adjacent to land, with water behind)
        const landAdj = waterMask[terr[t - 1]!] !== 1 || waterMask[terr[t + 1]!] !== 1
          || waterMask[terr[t - mapW]!] !== 1 || waterMask[terr[t + mapW]!] !== 1
        if (!landAdj) continue
        const h = ((x * 2654435761 + y * 2246822519) ^ 0x9e3779b9) >>> 0
        if ((h % 193) !== 0) continue
        // Use frames 0..4 (original 1998 shipwrecks; frame 5 is the inland grave marker)
        const frame = (h >>> 9) % 5
        scratch.push(x, t, frame)
      }
      if (scratch.length > 0) rowData[y] = Int32Array.from(scratch)
    }
    coastalWreckIndex = { map, rules, rowData }
    return coastalWreckIndex
  }
  function drawCoastalWrecks(session: Session, player: number, yMin: number, yMax: number, columns: (y: number) => [number, number]): void {
    if (frameReduceMotion || quality === 'battery' || camera.zoom < 0.55) return
    const { map } = session.state
    if (map.scenery && map.scenery.length > 0) return
    const group = lookupDirect('vfx:shipwreck') ?? lookupDirect('scenery-wreck')
    if (!group?.frames.length) return
    const viewer = session.state.players[player - 1]
    if (!viewer) return
    const { rowData } = getCoastalWreckIndex(session)
    const mapW = map.width, mapH = map.height, exp = viewer.explored, vis = viewer.visible
    const mapElev = map.elevation, memElev = viewer.memory?.elevation
    const bldAt = session.context.index.buildingAt
    const z = camera.zoom, camX = camera.x, camY = camera.y
    const rowStart = Math.max(2, yMin), rowEnd = Math.min(mapH - 3, yMax)
    const frames = group.frames, img = group.image, frameLen = Math.min(5, frames.length)
    for (let y = rowStart; y <= rowEnd; y++) {
      const entries = rowData[y]
      if (!entries) continue
      const [xMin, xMax] = columns(y)
      const colStart = Math.max(2, xMin), colEnd = Math.min(mapW - 3, xMax)
      const count = (entries.length / 3) | 0
      let lo = 0, hi = count
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (entries[mid * 3]! < colStart) lo = mid + 1
        else hi = mid
      }
      const rowBaseY = y * 9, rowBaseX = -y * 8
      for (let i = lo * 3, len = entries.length; i < len; i += 3) {
        const x = entries[i]!
        if (x > colEnd) break
        const t = entries[i + 1]!
        if (exp[t] !== 1 || bldAt[t] !== 0) continue
        const f = frames[entries[i + 2]! % frameLen]!
        if (!f.width) continue
        const isVis = vis[t] === 1
        const el = memElev && !isVis ? memElev[t]! : mapElev[t]!
        const dx = camX + (x * 16 + rowBaseX + f.offsetX) * z
        const dy = camY + (rowBaseY - el * 2 + f.offsetY) * z
        if (dx > width + 2 || dy > height + 2 || dx + f.width * z < -2 || dy + f.height * z < -2) continue
        if (!isVis) ctx!.globalAlpha = 0.55
        ctx!.drawImage(img, f.x, f.y, f.width, f.height, dx, dy, f.width * z, f.height * z)
        if (!isVis) ctx!.globalAlpha = 1
      }
    }
  }
  function getAmbientFloraIndex(session: Session): AmbientFloraIndex {
    const { map } = session.state, { rules } = session
    if (ambientFloraIndex && ambientFloraIndex.map === map && ambientFloraIndex.rules === rules) return ambientFloraIndex
    const mapW = map.width, mapH = map.height, terr = map.terrain
    const kindClass = new Uint8Array(rules.terrain.length)
    for (let i = 0; i < rules.terrain.length; i++) {
      const tRule = rules.terrain[i]!
      const id = tRule.id
      if (id === 'grass' || id === 'grass-flat') kindClass[i] = 1
      else if (id === 'desert' || id === 'desert-outer') kindClass[i] = 2
      else if (id === 'swamp' || id === 'moor') kindClass[i] = 3
      else if (id === 'mountain' || id === 'mountain-border' || tRule.landscape?.groups.includes('mountain')) kindClass[i] = 4
    }
    const rowData: (Int32Array | null)[] = new Array(mapH).fill(null)
    const scratch: number[] = []
    for (let y = 1; y < mapH - 1; y++) {
      scratch.length = 0
      const row = y * mapW
      for (let x = 1; x < mapW - 1; x++) {
        const t = row + x
        const kc = kindClass[terr[t]!]!
        if (kc === 0) continue
        const h = ((x * 374761393 + y * 668265263) ^ 0x5bf03635) >>> 0
        // ~2.3% natural density on open grass, ~1.5% on desert, ~4.5% on swamp, ~3.2% mossy boulders on mountains
        const mod = kc === 3 ? 22 : kc === 4 ? 31 : kc === 2 ? 64 : 43
        if ((h % mod) !== 0) continue
        const pool = kc === 1 ? MEADOW_FLORA_FRAMES : kc === 2 ? DESERT_FLORA_FRAMES : kc === 3 ? SWAMP_FLORA_FRAMES : ROCK_FLORA_FRAMES
        const frame = pool[(h >>> 8) % pool.length]!
        // Pack biome class in high byte so meadow frames >= 10 (flowers/shrubs) never misroute to desert cacti.
        scratch.push(x, t, (kc << 8) | frame)
      }
      if (scratch.length > 0) rowData[y] = Int32Array.from(scratch)
    }
    ambientFloraIndex = { map, rules, rowData }
    return ambientFloraIndex
  }

  function drawAmbientFlora(session: Session, player: number, yMin: number, yMax: number, columns: (y: number) => [number, number]): void {
    if (frameReduceMotion || quality === 'battery' || camera.zoom < 0.72 || !atlas?.frames.has('terrain-grass')) return
    const { map } = session.state
    if (map.scenery && map.scenery.length > 0) return
    const plantGroup = lookupDirect('vfx:plant') ?? lookupDirect('scenery-plant')
    if (!plantGroup?.frames.length) return
    const desertGroup = lookupDirect('vfx:desert-deco') ?? plantGroup
    const swampGroup = lookupDirect('vfx:swamp-deco') ?? plantGroup
    const rockGroup = lookupDirect('vfx:rock-deco')
    const viewer = session.state.players[player - 1]
    if (!viewer) return
    const { rowData } = getAmbientFloraIndex(session)
    const mapW = map.width, mapH = map.height, exp = viewer.explored, vis = viewer.visible
    const mapObj = map.object, mapElev = map.elevation, memElev = viewer.memory?.elevation
    const bldAt = session.context.index.buildingAt, trails = session.state.trails
    const z = camera.zoom, camX = camera.x, camY = camera.y
    const rowStart = Math.max(1, yMin), rowEnd = Math.min(mapH - 2, yMax)
    for (let y = rowStart; y <= rowEnd; y++) {
      const entries = rowData[y]
      if (!entries) continue
      const [xMin, xMax] = columns(y)
      const colStart = Math.max(1, xMin), colEnd = Math.min(mapW - 2, xMax)
      const count = (entries.length / 3) | 0
      let lo = 0, hi = count
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (entries[mid * 3]! < colStart) lo = mid + 1
        else hi = mid
      }
      const rowBaseY = y * 9, rowBaseX = -y * 8
      for (let i = lo * 3, len = entries.length; i < len; i += 3) {
        const x = entries[i]!
        if (x > colEnd) break
        const t = entries[i + 1]!
        if (exp[t] !== 1 || mapObj[t] !== 0 || bldAt[t] !== 0) continue
        if (trails && (trails[t] ?? 0) > 18) continue
        const packed = entries[i + 2]!
        const kc = packed >>> 8
        const rawFrame = packed & 0xFF
        const grp = kc === 4 ? rockGroup : kc === 3 ? swampGroup : kc === 2 ? desertGroup : plantGroup
        if (!grp?.frames.length) continue
        const f = grp.frames[(kc === 4 && rawFrame >= 40 ? rawFrame - 40 : rawFrame) % grp.frames.length]!
        if (!f.width) continue
        const isVis = vis[t] === 1
        const el = memElev && !isVis ? memElev[t]! : mapElev[t]!
        const dx = camX + (x * 16 + rowBaseX + f.offsetX) * z
        const dy = camY + (rowBaseY - el * 2 + f.offsetY) * z
        if (dx > width + 1 || dy > height + 1 || dx + f.width * z < -1 || dy + f.height * z < -1) continue
        if (!isVis) ctx!.globalAlpha = 0.55
        ctx!.drawImage(grp.image, f.x, f.y, f.width, f.height, dx, dy, f.width * z, f.height * z)
        if (!isVis) ctx!.globalAlpha = 1
      }
    }
  }

  let waterFeatureIndex: WaterFeatureIndex | null = null
  function getWaterFeatureIndex(session: Session): WaterFeatureIndex {
    const { map } = session.state, { rules } = session
    if (waterFeatureIndex && waterFeatureIndex.map === map && waterFeatureIndex.rules === rules) return waterFeatureIndex
    const { width: mapW, height: mapH, terrain: mapTerr, resource: mapResource } = map
    const waterMask = waterMaskOf(rules)
    const fishGoodId = fishGoodIdOf(rules)
    const rowData: (Int32Array | null)[] = Array.from({ length: mapH }, () => null)
    const scratch: number[] = []
    for (let y = 1; y < mapH - 1; y++) {
      const row = y * mapW
      scratch.length = 0
      for (let x = 1; x < mapW - 1; x++) {
        const t = row + x
        if (waterMask[mapTerr[t]!] !== 1) continue
        const hash = ((x * 374761393 + y * 668265263) >>> 0)
        const waterN = (waterMask[mapTerr[t - 1]!] === 1 ? 1 : 0) + (waterMask[mapTerr[t + 1]!] === 1 ? 1 : 0)
          + (waterMask[mapTerr[t - mapW]!] === 1 ? 1 : 0) + (waterMask[mapTerr[t + mapW]!] === 1 ? 1 : 0)
        const bordersLand = waterN < 4
        let f = 0
        if (bordersLand) {
          // Only draw shoreline whitecaps along larger water edges (skip tiny enclosed ponds that clump waves).
          if (waterN >= 2 && (hash & (waterN >= 3 ? 3 : 7)) === 0) f |= 1
          // Mark steep coastal cliffs bordering water for animated 1998 waterfall cascades (DAT 01:113).
          const el = map.elevation[t]!
          const cliffUp = (waterMask[mapTerr[t - mapW]!] !== 1 && map.elevation[t - mapW]! - el >= 4)
            || (waterMask[mapTerr[t - 1]!] !== 1 && map.elevation[t - 1]! - el >= 4)
            || (waterMask[mapTerr[t + 1]!] !== 1 && map.elevation[t + 1]! - el >= 4)
          if (cliffUp && (hash % 11) === 0) f |= 8
        }
        else if ((hash & 7) === 0) {
          f |= 2
        }
        if (fishGoodId > 0 && mapResource[t] === fishGoodId && ((x + y) & 1) === 0 && (hash % 7) === 0) f |= 4
        if (f !== 0) scratch.push(x, t, f, hash | 0)
      }
      if (scratch.length > 0) rowData[y] = Int32Array.from(scratch)
    }
    waterFeatureIndex = { map, rules, rowData }
    return waterFeatureIndex
  }
  // Scratch coordinate buckets for batched Canvas paths in drawLivingTerrain.
  const footBuckets: number[][] = Array.from({ length: 8 }, () => [])
  const foamBufs: Float32Array[] = Array.from({ length: 8 }, () => new Float32Array(256))
  const foamLens = new Int32Array(8)
  const glintBufs: Float32Array[] = Array.from({ length: 8 }, () => new Float32Array(256))
  const glintLens = new Int32Array(8)
  const pushFoam = (b: number, px: number, py: number, wave: number): void => {
    let arr = foamBufs[b]!
    const n = foamLens[b]!
    if (n + 3 > arr.length) {
      const grown = new Float32Array(arr.length * 2)
      grown.set(arr)
      foamBufs[b] = arr = grown
    }
    arr[n] = px; arr[n + 1] = py; arr[n + 2] = wave
    foamLens[b] = n + 3
  }
  const pushGlint = (b: number, px: number, py: number): void => {
    let arr = glintBufs[b]!
    const n = glintLens[b]!
    if (n + 2 > arr.length) {
      const grown = new Float32Array(arr.length * 2)
      grown.set(arr)
      glintBufs[b] = arr = grown
    }
    arr[n] = px; arr[n + 1] = py
    glintLens[b] = n + 2
  }
  let cachedPlaceKey = ''
  let cachedPlaceSpots: { x: number, y: number, tile: number, dist: number, effort: number }[] = []
  let cachedPlaceYield: ReturnType<typeof evaluatePlacementYield> = null
  let cachedSceneSession: Session | null = null
  let cachedSceneKey = ''
  let cachedSceneItems: ReturnType<typeof scene> = []
  let cachedBuildingScanSession: Session | null = null
  let cachedBuildingScanKey = ''
  let cachedLevelingAndRally: { leveling: Session['state']['buildings'] extends Map<number, infer B> ? B[] : never, rallyBarracks: Session['state']['buildings'] extends Map<number, infer B> ? B[] : never } = { leveling: [], rallyBarracks: [] }

  function getCachedPlacement(session: Session, player: number, tool: string, cursor: Point) {
    const { state } = session
    const key = `${player}:${tool}:${cursor.x}:${cursor.y}:${state.navigation}:${state.tick}`
    if (key === cachedPlaceKey) return { spots: cachedPlaceSpots, yieldInfo: cachedPlaceYield }
    cachedPlaceKey = key
    cachedPlaceSpots = []
    cachedPlaceYield = evaluatePlacementYield(session, player, tool, cursor)
    const rule = session.context.building.get(tool)
    if (!rule) return { spots: cachedPlaceSpots, yieldInfo: cachedPlaceYield }
    const { map } = state, viewer = state.players[player - 1]!
    const scanRadius = 7
    const x0 = Math.max(1, cursor.x - scanRadius), x1 = Math.min(map.width - 2, cursor.x + scanRadius)
    const y0 = Math.max(1, cursor.y - scanRadius), y1 = Math.min(map.height - 2, cursor.y + scanRadius)
    const exp = viewer.explored, ownArr = map.owner, elevArr = map.elevation, fp = rule.footprint
    for (let sy = y0; sy <= y1; sy++) {
      const row = sy * map.width
      for (let sx = x0; sx <= x1; sx++) {
        const t = row + sx
        if (!exp[t] || ownArr[t] !== player) continue
        if (session.placement(player, tool, sx, sy) !== null) continue
        let sum = 0
        for (let fi = 0; fi < fp.length; fi++) sum += elevArr[(sy + fp[fi]![1]) * map.width + (sx + fp[fi]![0])]!
        const avg = Math.round(sum / fp.length)
        let effort = 0
        for (let fi = 0; fi < fp.length; fi++) effort += Math.abs(elevArr[(sy + fp[fi]![1]) * map.width + (sx + fp[fi]![0])]! - avg)
        cachedPlaceSpots.push({ x: sx, y: sy, tile: t, dist: Math.max(Math.abs(sx - cursor.x), Math.abs(sy - cursor.y)), effort })
      }
    }
    return { spots: cachedPlaceSpots, yieldInfo: cachedPlaceYield }
  }

  function updateFootTraffic(session: Session, player: number): void {
    const { map, settlers, tick } = session.state
    const len = map.width * map.height
    if (footTrafficSession !== session || !footTraffic || footTraffic.length !== len) {
      footTraffic = new Uint8Array(len)
      activeFootFlags = new Uint8Array(len)
      activeFootTiles.length = 0
      footTrafficTick = -1
      footTrafficSession = session
    }
    if (tick === footTrafficTick) return
    footTrafficTick = tick
    const viewer = session.state.players[player - 1]
    if (!viewer) return
    const vis = viewer.visible, terr = map.terrain, terrains = session.rules.terrain
    for (const s of settlers.values()) {
      if (s.inside || s.aboard !== undefined || s.action !== 'walking') continue
      const t = s.y * map.width + s.x
      if (t < 0 || t >= len || (s.owner !== player && vis[t] !== 1)) continue
      const ground = terrains[terr[t]!]
      if (!ground || ground.water || ground.id === 'mountain' || ground.id === 'snow') continue
      const cur = footTraffic[t]!
      if (cur < 250) {
        const nextVal = Math.min(255, cur + 3)
        footTraffic[t] = nextVal
        if (nextVal >= 12 && activeFootFlags![t] === 0) {
          activeFootFlags![t] = 1
          activeFootTiles.push(t)
        }
      }
    }
    // Gentle gradual grass regrowth on unused footpaths every 200 ticks (touches only active worn tiles).
    if (tick > 0 && tick % 200 === 0 && activeFootTiles.length > 0) {
      let write = 0
      for (let i = 0; i < activeFootTiles.length; i++) {
        const t = activeFootTiles[i]!
        const nextVal = footTraffic[t]! - 1
        footTraffic[t] = nextVal > 0 ? nextVal : 0
        if (nextVal >= 12) activeFootTiles[write++] = t
        else activeFootFlags![t] = 0
      }
      activeFootTiles.length = write
    }
  }
  function drawLivingTerrain(session: Session, player: number, yMin: number, yMax: number, columns: (y: number) => [number, number]): void {
    const { map } = session.state, viewer = session.state.players[player - 1]
    if (!viewer) return
    const { width: mapW, height: mapH, elevation: mapElev, resource: mapResource, resourceAmount: mapResourceAmount } = map
    const exp = viewer.explored, vis = viewer.visible, memElev = viewer.memory?.elevation
    const z = camera.zoom, camX = camera.x, camY = camera.y
    const rowStart = Math.max(1, yMin), rowEnd = Math.min(mapH - 2, yMax)

    // 1. Dynamic worn footpaths synced directly with real engine `state.trails` (+20% carrier speed roads, persisted across saves)
    // and blended with local visual `footTraffic` when trails are disabled (batched into 8 alpha buckets).
    const simTrails = session.state.trails
    if ((simTrails || (footTraffic && activeFootTiles.length > 0)) && z >= 0.55) {
      for (let b = 0; b < 8; b++) footBuckets[b]!.length = 0
      let anyFoot = false
      if (simTrails) {
        for (let y = rowStart; y <= rowEnd; y++) {
          const [col0, col1] = columns(y)
          const x0 = Math.max(1, col0), x1 = Math.min(mapW - 2, col1)
          const rowOff = y * mapW
          for (let x = x0; x <= x1; x++) {
            const t = rowOff + x
            const rawWear = simTrails[t]!
            const localWear = footTraffic ? footTraffic[t]! : 0
            // Real trail wear threshold is 6 (+20% carrier speed in settlers.ts:289).
            const effectiveWear = rawWear >= 4 ? Math.min(255, rawWear * 14) : localWear
            if (effectiveWear < 12 || exp[t] !== 1) continue
            const el = memElev && vis[t] === 0 ? memElev[t]! : mapElev[t]!
            const px = camX + (x * 16 - y * 8) * z, py = camY + (y * 9 - el * 2) * z
            if (px < -12 || px > width + 12 || py < -12 || py > height + 12) continue
            const alpha = Math.min(0.38, ((effectiveWear - 10) / 135) * (vis[t] === 1 ? 0.38 : 0.2))
            const bucket = Math.max(0, Math.min(7, ((alpha / 0.38) * 7) | 0))
            footBuckets[bucket]!.push(px, py)
            anyFoot = true
          }
        }
      }
      else if (footTraffic) {
        for (let i = 0; i < activeFootTiles.length; i++) {
          const t = activeFootTiles[i]!
          if (exp[t] !== 1) continue
          const wear = footTraffic[t]!
          if (wear < 12) continue
          const y = (t / mapW) | 0
          if (y < rowStart || y > rowEnd) continue
          const x = t - y * mapW
          if (x < 1 || x > mapW - 2) continue
          const el = memElev && vis[t] === 0 ? memElev[t]! : mapElev[t]!
          const px = camX + (x * 16 - y * 8) * z, py = camY + (y * 9 - el * 2) * z
          if (px < -12 || px > width + 12 || py < -12 || py > height + 12) continue
          const alpha = Math.min(0.36, ((wear - 10) / 140) * (vis[t] === 1 ? 0.36 : 0.18))
          const bucket = Math.max(0, Math.min(7, ((alpha / 0.36) * 7) | 0))
          footBuckets[bucket]!.push(px, py)
          anyFoot = true
        }
      }
      if (anyFoot) {
        const rx = 6.2 * z, ry = 3.2 * z
        for (let b = 0; b < 8; b++) {
          const coords = footBuckets[b]!
          if (!coords.length) continue
          ctx!.fillStyle = FOOT_FILLS[b]!
          ctx!.beginPath()
          for (let j = 0; j < coords.length; j += 2) {
            const px = coords[j]!, py = coords[j + 1]!
            ctx!.moveTo(px + rx, py)
            ctx!.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2)
          }
          ctx!.fill()
        }
      }
    }

    // 2. Animated water shimmer, coastal surf, and fish ripples (batched per alpha bucket; disabled under reduced motion or far zoom).
    if (frameReduceMotion || z < 0.65) return
    const { rowData } = getWaterFeatureIndex(session)
    const fishGoodId = fishGoodIdOf(session.rules)
    const timeSec = frameTime * 0.001
    foamLens.fill(0)
    glintLens.fill(0)
    let anyFoam = false, anyGlint = false
    const fishGroup = z >= 0.6 ? lookupDirect('vfx:fish') : null
    const waveGroup = z >= 0.7 ? lookupDirect('vfx:wave') : null
    const waterfallGroup = z >= 0.65 ? lookupDirect('vfx:waterfall') : null
    let waveDrawCount = 0
    let waterfallDrawCount = 0
    for (let y = rowStart; y <= rowEnd; y++) {
      const entries = rowData[y]
      if (!entries) continue
      const [xMin, xMax] = columns(y)
      const colStart = Math.max(1, xMin), colEnd = Math.min(mapW - 2, xMax)
      const count = entries.length >>> 2
      // Binary search for first entry with x >= colStart.
      let lo = 0, hi = count
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (entries[mid << 2]! < colStart) lo = mid + 1
        else hi = mid
      }
      const rowBaseY = y * 9
      const rowBaseX = -y * 8
      for (let i = lo << 2, len = entries.length; i < len; i += 4) {
        const x = entries[i]!
        if (x > colEnd) break
        const t = entries[i + 1]!
        if (exp[t] !== 1) continue
        const wf = entries[i + 2]!
        const hash = entries[i + 3]!
        const isVis = vis[t] === 1
        const el = memElev && !isVis ? memElev[t]! : mapElev[t]!
        const px = camX + (x * 16 + rowBaseX) * z, py = camY + (rowBaseY - el * 2) * z
        if (px < -12 || px > width + 12 || py < -12 || py > height + 12) continue
        // Shoreline surf waves (authentic 1998 DAT 01:26) and subtle coastal foam where water borders dry land.
        if ((wf & 1) !== 0) {
          if (waveGroup && isVis && (hash & 7) === 0 && waveDrawCount < 96) {
            const wLen = waveGroup.frames.length
            const wIdx = Math.floor(timeSec * 5.6 + (x + y) * 0.65) % wLen
            waveDrawBuf[waveDrawCount * 3] = px
            waveDrawBuf[waveDrawCount * 3 + 1] = py
            waveDrawBuf[waveDrawCount * 3 + 2] = wIdx
            waveDrawCount++
          }
          else {
            const wave = Math.sin(timeSec * 2.1 + (hash & 63) * 0.25)
            const alpha = (0.14 + 0.1 * wave) * (isVis ? 1 : 0.45)
            const bucket = Math.max(0, Math.min(7, (((alpha - 0.04) / 0.21) * 7) | 0))
            pushFoam(bucket, px, py, wave)
            anyFoam = true
          }
        }
        else if ((wf & 2) !== 0) {
          const glint = 0.5 + 0.5 * Math.sin(timeSec * 2.6 + (hash & 255) * 0.17)
          if (glint > 0.62) {
            const alpha = (glint - 0.62) * 0.72 * (isVis ? 1 : 0.4)
            const bucket = Math.max(0, Math.min(7, (((alpha - 0.03) / 0.25) * 7) | 0))
            pushGlint(bucket, px, py)
            anyGlint = true
          }
        }
        // Original 1998 animated coastal cliff waterfall cascades (DAT 01:113, 12f).
        if ((wf & 8) !== 0 && waterfallGroup && waterfallGroup.frames.length > 0 && isVis && waterfallDrawCount < 24) {
          const wfIdx = Math.floor(timeSec * 8 + (hash & 63)) % waterfallGroup.frames.length
          const wfFrame = waterfallGroup.frames[wfIdx]!
          if (wfFrame.width) {
            ctx!.drawImage(waterfallGroup.image, wfFrame.x, wfFrame.y, wfFrame.width, wfFrame.height, px + wfFrame.offsetX * z, py + (wfFrame.offsetY - 6) * z, wfFrame.width * z, wfFrame.height * z)
            waterfallDrawCount++
          }
        }
        // Original 1998 jumping fish (DAT 06:7) and ripples over active fish deposits in sight.
        if ((wf & 4) !== 0 && isVis && mapResource[t] === fishGoodId && mapResourceAmount[t]! > 0) {
          const phase = ((timeSec * 0.45 + (hash & 31) * 0.19) % 1 + 1) % 1
          if (fishGroup && fishGroup.frames.length > 0 && phase < 0.65) {
            const fIdx = Math.min(fishGroup.frames.length - 1, Math.floor((phase / 0.65) * fishGroup.frames.length))
            const ff = fishGroup.frames[fIdx]!
            if (ff.width) {
              ctx!.drawImage(fishGroup.image, ff.x, ff.y, ff.width, ff.height, px + ff.offsetX * z, py + ff.offsetY * z, ff.width * z, ff.height * z)
            }
          }
          else if (phase < 0.45) {
            const p = phase / 0.45
            const bucket = Math.max(0, Math.min(7, ((1 - p) * 7) | 0))
            ctx!.strokeStyle = RIPPLE_STROKES[bucket]!
            ctx!.lineWidth = Math.max(0.9, 1.0 * z)
            ctx!.beginPath()
            ctx!.ellipse(px, py, (2 + p * 6) * z, (1 + p * 3) * z, 0, 0, Math.PI * 2)
            ctx!.stroke()
          }
        }
      }
    }
    if (anyFoam) {
      ctx!.lineWidth = Math.max(1, 1.1 * z)
      const halfW = 4.5 * z
      for (let b = 0; b < 8; b++) {
        const len = foamLens[b]!
        if (!len) continue
        const list = foamBufs[b]!
        ctx!.strokeStyle = FOAM_STROKES[b]!
        ctx!.beginPath()
        for (let j = 0; j < len; j += 3) {
          const px = list[j]!, py = list[j + 1]!, wave = list[j + 2]!
          ctx!.moveTo(px - halfW, py + wave * 0.8 * z)
          ctx!.lineTo(px + halfW, py - wave * 0.6 * z)
        }
        ctx!.stroke()
      }
    }
    if (waveDrawCount > 0 && waveGroup) {
      ctx!.globalAlpha = 0.58
      const wFrames = waveGroup.frames, wImg = waveGroup.image
      for (let wi = 0; wi < waveDrawCount; wi++) {
        const px = waveDrawBuf[wi * 3]!, py = waveDrawBuf[wi * 3 + 1]!, wIdx = waveDrawBuf[wi * 3 + 2]!
        const wfFrame = wFrames[wIdx]!
        if (!wfFrame.width) continue
        ctx!.drawImage(wImg, wfFrame.x, wfFrame.y, wfFrame.width, wfFrame.height, px + wfFrame.offsetX * z, py + wfFrame.offsetY * z, wfFrame.width * z, wfFrame.height * z)
      }
      ctx!.globalAlpha = 1
    }
    if (anyGlint) {
      ctx!.lineWidth = Math.max(1, 1.0 * z)
      const halfW = 3 * z
      for (let b = 0; b < 8; b++) {
        const len = glintLens[b]!
        if (!len) continue
        const list = glintBufs[b]!
        ctx!.strokeStyle = GLINT_STROKES[b]!
        ctx!.beginPath()
        for (let j = 0; j < len; j += 2) {
          const px = list[j]!, py = list[j + 1]!
          ctx!.moveTo(px - halfW, py)
          ctx!.lineTo(px + halfW, py)
        }
        ctx!.stroke()
      }
    }
  }
  const WATER_GLINT_FILLS = Array.from({ length: 16 }, (_, i) => `rgba(248, 240, 206, ${(0.16 + (i / 15) * 0.34).toFixed(3)})`)
  const FIREFLY_FILLS = Array.from({ length: 16 }, (_, i) => `rgba(255, 232, 128, ${(0.37 + (i / 15) * 0.45).toFixed(3)})`)
  function drawAmbientBirds(session: Session, player: number): void {
    if (frameReduceMotion || camera.zoom < 0.55) return
    const { map } = session.state, viewer = session.state.players[player - 1]
    if (!viewer) return
    const z = camera.zoom, t = frameTime * 0.001, mapW = map.width, mapH = map.height
    let birdsConfigured = false
    for (let i = 0; i < 4; i++) {
      const fx = ((t * (1.8 + i * 0.35) + i * 29) % mapW + mapW) % mapW
      const fy = ((t * (0.9 + (i % 2) * 0.4) + i * 23) % mapH + mapH) % mapH
      const px = camera.x + (fx * 16 - fy * 8) * z
      if (px < -20 || px > width + 20) continue
      const py = camera.y + (fy * 9 - 22) * z
      if (py < -20 || py > height + 20) continue
      const tx = fx | 0, ty = fy | 0
      if (tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) continue
      if (viewer.visible[ty * mapW + tx] !== 1) continue
      if (!birdsConfigured) {
        ctx!.strokeStyle = 'rgba(34, 26, 20, 0.52)'
        ctx!.lineWidth = Math.max(1, 1.15 * z)
        birdsConfigured = true
      }
      const flap = Math.sin(t * 7.5 + i * 2.1) * 2.4 * z
      ctx!.beginPath()
      ctx!.moveTo(px - 4.5 * z, py + flap)
      ctx!.quadraticCurveTo(px - 1.5 * z, py - 2 * z, px, py)
      ctx!.quadraticCurveTo(px + 1.5 * z, py - 2 * z, px + 4.5 * z, py + flap)
      ctx!.stroke()
    }
    // Subtle sunlit water glints only when the original 1998 wave atlas is absent.
    if (z >= 0.65 && !atlas) {
      for (let i = 0; i < 10; i++) {
        const seedX = ((Math.floor(t * 0.35 + i * 7) * 37 + i * 53) % mapW + mapW) % mapW
        const seedY = ((Math.floor(t * 0.25 + i * 11) * 41 + i * 29) % mapH + mapH) % mapH
        const px = camera.x + (seedX * 16 - seedY * 8) * z
        if (px < -16 || px > width + 16) continue
        const py = camera.y + (seedY * 9) * z
        if (py < -16 || py > height + 16) continue
        const tile = seedY * mapW + seedX
        if (viewer.visible[tile] !== 1) continue
        const terrain = session.context.terrain[map.terrain[tile]!]
        if (!terrain || (!terrain.water && terrain.id !== 'river-1')) continue
        const shimmerIdx = Math.min(15, (Math.abs(Math.sin(t * 2.6 + i * 1.3)) * 15) | 0)
        ctx!.fillStyle = WATER_GLINT_FILLS[shimmerIdx]!
        ctx!.fillRect(px - 3.5 * z, py - 0.6 * z, 7 * z, 1.2 * z)
      }
    }
    // Subtle ambient meadow butterflies & desert dust motes over currently visible terrain.
    for (let i = 0; i < 6; i++) {
      const fx = ((t * (0.45 + (i % 3) * 0.16) + i * 19.7 + Math.sin(t * 1.4 + i) * 1.6) % mapW + mapW) % mapW
      const fy = ((t * (0.32 + (i % 2) * 0.21) + i * 17.3 + Math.cos(t * 1.1 + i) * 1.4) % mapH + mapH) % mapH
      const px = camera.x + (fx * 16 - fy * 8) * z
      if (px < -12 || px > width + 12) continue
      const tx = fx | 0, ty = fy | 0
      if (tx < 0 || ty < 0 || tx >= mapW || ty >= mapH) continue
      const tile = ty * mapW + tx
      if (viewer.visible[tile] !== 1) continue
      const py = camera.y + (fy * 9 - (map.elevation[tile] ?? 0) * 2 - 4) * z
      if (py < -12 || py > height + 12) continue
      const terrain = session.context.terrain[map.terrain[tile]!]
      if (!terrain || terrain.water) continue
      if (terrain.id === 'desert' || terrain.id === 'sand') {
        ctx!.fillStyle = 'rgba(232, 206, 152, 0.32)'
        ctx!.beginPath()
        ctx!.arc(px, py + Math.sin(t * 2 + i) * 2 * z, 1.8 * z, 0, Math.PI * 2)
        ctx!.fill()
      }
      else if (terrain.id === 'snow') {
        ctx!.fillStyle = 'rgba(240, 248, 255, 0.78)'
        ctx!.beginPath()
        ctx!.arc(px + Math.sin(t * 1.9 + i) * 3 * z, py + ((t * 5 + i * 2) % 8) * z, 1.5 * z, 0, Math.PI * 2)
        ctx!.fill()
      }
      else if (frameAtmosphere === 'dusk') {
        const pulse = 0.45 + 0.55 * Math.sin(t * 5.2 + i * 2.1)
        const fIdx = Math.max(0, Math.min(15, (((pulse - 0.45) / 0.55) * 15) | 0))
        ctx!.fillStyle = FIREFLY_FILLS[fIdx]!
        ctx!.beginPath()
        ctx!.arc(px, py + Math.sin(t * 2.4 + i) * 2.4 * z, (1.5 + pulse * 0.9) * z, 0, Math.PI * 2)
        ctx!.fill()
      }
      else {
        const wing = Math.abs(Math.sin(t * 11 + i * 1.7)) * 2.1 * z
        ctx!.fillStyle = i % 2 === 0 ? 'rgba(255, 224, 122, 0.72)' : 'rgba(182, 232, 255, 0.68)'
        ctx!.fillRect(px - wing, py - 1 * z, wing, 1.4 * z)
        ctx!.fillRect(px + 0.4 * z, py - 1 * z, wing, 1.4 * z)
      }
    }
  }
  let cloudShadowSprite: HTMLCanvasElement | null | undefined
  function getCloudShadowSprite(): HTMLCanvasElement | null {
    if (cloudShadowSprite !== undefined) return cloudShadowSprite
    const doc = canvas.ownerDocument
    if (!doc?.createElement) { cloudShadowSprite = null; return null }
    const off = doc.createElement('canvas')
    off.width = 128; off.height = 64
    const octx = off.getContext('2d')
    if (!octx) { cloudShadowSprite = null; return null }
    octx.save()
    octx.translate(64, 32)
    octx.scale(1, 0.5)
    const grad = octx.createRadialGradient(0, 0, 6, 0, 0, 60)
    grad.addColorStop(0, 'rgba(18, 28, 22, 0.065)')
    grad.addColorStop(0.55, 'rgba(18, 28, 22, 0.04)')
    grad.addColorStop(1, 'rgba(18, 28, 22, 0)')
    octx.fillStyle = grad
    octx.beginPath()
    octx.arc(0, 0, 60, 0, Math.PI * 2)
    octx.fill()
    octx.restore()
    cloudShadowSprite = off
    return off
  }
  function drawAtmosphere(rawMode: AtmosphereMode): void {
    if (quality === 'battery' && rawMode === 'daylight') return
    drawAtmosphereLayer({ ctx: ctx!, rawMode, width, height, frameTime, reduceMotion: frameReduceMotion || quality === 'battery', camera, getCloudShadowSprite })
  }
  let duskTorchSprite: HTMLCanvasElement | null | undefined
  let rainTorchSprite: HTMLCanvasElement | null | undefined
  function getTorchSprite(mode: 'dusk' | 'rain'): HTMLCanvasElement | null {
    const cached = mode === 'dusk' ? duskTorchSprite : rainTorchSprite
    if (cached !== undefined) return cached
    const doc = canvas.ownerDocument
    if (!doc?.createElement) {
      if (mode === 'dusk') duskTorchSprite = null
      else rainTorchSprite = null
      return null
    }
    const off = doc.createElement('canvas')
    off.width = 128; off.height = 128
    const octx = off.getContext('2d')
    if (!octx) {
      if (mode === 'dusk') duskTorchSprite = null
      else rainTorchSprite = null
      return null
    }
    const grad = octx.createRadialGradient(64, 64, 4, 64, 64, 64)
    grad.addColorStop(0, mode === 'dusk' ? 'rgba(255, 198, 102, 0.24)' : 'rgba(255, 192, 108, 0.14)')
    grad.addColorStop(1, 'rgba(255, 160, 60, 0)')
    octx.fillStyle = grad
    octx.fillRect(0, 0, 128, 128)
    if (mode === 'dusk') duskTorchSprite = off
    else rainTorchSprite = off
    return off
  }
  function drawTorchlight(session: Session, player: number, rawMode: AtmosphereMode): void {
    const mode = rawMode === 'cycle' ? resolveCycleAtmosphere(frameTime * 0.001) : rawMode
    if (mode !== 'dusk' && mode !== 'rain') return
    const { map } = session.state, viewer = session.state.players[player - 1]
    if (!viewer) return
    const z = camera.zoom
    if (z < 0.45) return
    const flicker = frameReduceMotion ? 1 : 0.92 + 0.08 * Math.sin(frameTime * 0.008)
    const windowGleamStyle = z >= 0.65 ? rgbaAt(LUT_WINDOW_GLEAM, 0.55 * flicker) : ''
    const glowSprite = getTorchSprite(mode)
    ctx!.save()
    ctx!.globalCompositeOperation = 'lighter'
    for (const b of session.state.buildings.values()) {
      if (b.phase !== 'active') continue
      const tile = b.y * map.width + b.x
      if (b.owner !== player && viewer.visible[tile] !== 1) continue
      const elev = perceivedHeight(map, viewer, tile)
      const px = camera.x + (b.x * 16 - b.y * 8) * z, py = camera.y + (b.y * 9 - elev * 2 - 12) * z
      if (px < -60 || py < -60 || px > width + 60 || py > height + 60) continue
      const r = (mode === 'dusk' ? 38 : 26) * z * flicker
      if (glowSprite) {
        ctx!.drawImage(glowSprite, px - r, py - r, r * 2, r * 2)
      }
      else {
        ctx!.fillStyle = mode === 'dusk' ? 'rgba(255, 198, 102, 0.14)' : 'rgba(255, 192, 108, 0.09)'
        ctx!.beginPath(); ctx!.arc(px, py, r, 0, Math.PI * 2); ctx!.fill()
        ctx!.fillStyle = mode === 'dusk' ? 'rgba(255, 214, 128, 0.16)' : 'rgba(255, 206, 124, 0.10)'
        ctx!.beginPath(); ctx!.arc(px, py, r * 0.48, 0, Math.PI * 2); ctx!.fill()
      }
      // Crisp warm window lantern gleam on residences, bakeries, taverns, and temples
      if (windowGleamStyle && (b.type.includes('residence') || b.type === 'bakery' || b.type === 'castle' || b.type.includes('temple'))) {
        ctx!.fillStyle = windowGleamStyle
        ctx!.fillRect(px - 4 * z, py - 4 * z, 2.4 * z, 3 * z)
        ctx!.fillRect(px + 2.5 * z, py - 4 * z, 2.4 * z, 3 * z)
      }
    }
    ctx!.restore()
  }
  function drawSupplyChainArcs(session: Session, player: number, selectedId: number | null): void {
    drawSupplyChainOverlay(ctx!, session, player, selectedId, {
      toScreen,
      camX: camera.x,
      camY: camera.y,
      zoom: camera.zoom,
      frameTime,
      reduceMotion: frameReduceMotion,
    })
  }
  function drawParticles(): void {
    if (frameReduceMotion || vfx.activeCount === 0) return
    const z = camera.zoom
    const limit = vfx.highWater
    ctx!.save()
    for (let i = 0; i < limit; i++) {
      const p = vfx.pool[i]!
      if (!p.active) continue
      const t = p.age / p.life
      const alpha = Math.max(0, 1 - t)
      const px = camera.x + p.vx * z
      const py = camera.y + p.vy * z
      if (px < -30 || py < -30 || px > width + 30 || py > height + 30) continue
      ctx!.globalAlpha = alpha * (p.kind === 'dust' ? 0.45 : p.kind === 'wake' || p.kind === 'splash' ? 0.52 : 0.9)
      if (p.kind === 'wake' || p.kind === 'splash') {
        const splashHit = p.kind === 'splash' ? frameWithSource('vfx:splash', Math.min(7, Math.floor(t * 8))) : null
        if (splashHit?.frame.width) {
          const sf = splashHit.frame
          ctx!.drawImage(splashHit.image, sf.x, sf.y, sf.width, sf.height, px + sf.offsetX * z, py + sf.offsetY * z, sf.width * z, sf.height * z)
        }
        else {
          const r = (p.size + t * (p.kind === 'wake' ? 9 : 6)) * z
          ctx!.strokeStyle = p.color
          ctx!.lineWidth = Math.max(1, 1.3 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, r, r * 0.52, 0, 0, Math.PI * 2); ctx!.stroke()
        }
      }
      else if (p.kind === 'death') {
        // Original 1998 Settlers III plays only the rising spirit ghost on soldier death
        // (DAT 12:28..33 / 22:33..38 / 32:28..33 / 42:26..31 are tower-window infantry sprites).
      }
      else if (p.kind === 'ghost') {
        const ghostKey = p.variant === 'amazon' ? 'vfx:ghost-amazon' : p.variant === 'egyptian' ? 'vfx:ghost-egyptian' : p.variant === 'asian' ? 'vfx:ghost-asian' : 'vfx:ghost'
        const ghostHit = frameWithSource(ghostKey, Math.floor(t * 22)) ?? frameWithSource('vfx:ghost', Math.floor(t * 22))
        if (ghostHit?.frame.width) {
          ctx!.globalAlpha = alpha * 0.88
          const gf = ghostHit.frame
          const maskHit = gf.torso ? frameByNumber(gf.torso, gf.frame) : null
          if (maskHit && p.owner && p.owner > 0) {
            const slot = playerSlots[p.owner - 1]
            if (slot !== undefined) {
              const source = clothing(maskHit.frame, slot, maskHit.image)
              if (source) ctx!.drawImage(source, px + maskHit.frame.offsetX * z, py + maskHit.frame.offsetY * z, maskHit.frame.width * z, maskHit.frame.height * z)
            }
          }
          ctx!.drawImage(ghostHit.image, gf.x, gf.y, gf.width, gf.height, px + gf.offsetX * z, py + gf.offsetY * z, gf.width * z, gf.height * z)
        }
        else {
          ctx!.globalAlpha = alpha * 0.72
          ctx!.fillStyle = p.color
          const r = p.size * z
          ctx!.beginPath(); ctx!.arc(px, py - r * 0.6, r * 0.65, 0, Math.PI * 2); ctx!.fill()
          ctx!.beginPath(); ctx!.ellipse(px, py + r * 0.35, r * 0.55, r * 0.9, 0, 0, Math.PI * 2); ctx!.fill()
        }
      }
      else {
        const chipKey = p.kind === 'chip' ? 'vfx:wood-chips' : p.kind === 'spark' ? 'vfx:magic-sparks' : p.kind === 'dust' ? 'vfx:stone-chips' : ''
        const chipHit = chipKey ? frameWithSource(chipKey, Math.min(11, Math.floor(t * 12))) : null
        if (chipHit?.frame.width) {
          const cf = chipHit.frame
          ctx!.drawImage(chipHit.image, cf.x, cf.y, cf.width, cf.height, px + cf.offsetX * z, py + cf.offsetY * z, cf.width * z, cf.height * z)
        }
        else {
          ctx!.fillStyle = p.color
          const r = Math.max(0.8, p.size * (p.kind === 'dust' ? (0.8 + t * 0.9) : (1 - t * 0.4)) * z)
          ctx!.beginPath(); ctx!.arc(px, py, r, 0, Math.PI * 2); ctx!.fill()
        }
      }
    }
    ctx!.restore()
  }
  function drawPopups(): void {
    if (frameReduceMotion || vfx.activePopups === 0) return
    const z = camera.zoom
    const limit = vfx.popupHighWater
    ctx!.save()
    setFont(`700 ${Math.max(10, Math.round(11 * Math.min(1.4, Math.max(0.85, z))))}px ui-sans-serif, system-ui`)
    ctx!.textAlign = 'center'
    for (let i = 0; i < limit; i++) {
      const item = vfx.popups[i]!
      if (!item.active) continue
      const t = item.age / item.life
      const px = camera.x + item.vx * z
      const py = camera.y + item.vy * z
      if (px < -60 || py < -40 || px > width + 60 || py > height + 40) continue
      ctx!.globalAlpha = Math.max(0, Math.min(1, (1 - t) * 1.45))
      ctx!.lineWidth = 3
      ctx!.strokeStyle = 'rgba(18, 12, 8, 0.88)'
      ctx!.strokeText(item.text, px, py)
      ctx!.fillStyle = item.color
      ctx!.fillText(item.text, px, py)
    }
    ctx!.restore()
  }
  function drawPlayerFlag(key: 'vfx:flag-roof' | 'vfx:flag-door', viewX: number, viewY: number, owner: number, seed: number, still = false): boolean {
    const idx = frameReduceMotion || still ? 0 : Math.floor((frameTime * 0.011 + seed * 3) % 12)
    const bodyHit = frameWithSource(key, idx)
    if (!bodyHit?.frame.width) return false
    const z = camera.zoom
    const body = bodyHit.frame
    const maskHit = body.torso ? frameByNumber(body.torso, body.frame) : null
    if (maskHit && owner > 0) {
      const slot = playerSlots[owner - 1]
      if (slot !== undefined) {
        const comp = composedPlayerSprite(body, bodyHit.image, maskHit.frame, maskHit.image, slot)
        if (comp) {
          const dx = camera.x + (viewX + comp.ox) * z, dy = camera.y + (viewY + comp.oy) * z
          const dw = comp.w * z, dh = comp.h * z
          if (dx <= width + 1 && dy <= height + 1 && dx + dw >= -1 && dy + dh >= -1) {
            ctx!.drawImage(comp.surface, dx, dy, dw, dh)
          }
          return true
        }
      }
    }
    ctx!.drawImage(bodyHit.image, body.x, body.y, body.width, body.height, camera.x + (viewX + body.offsetX) * z, camera.y + (viewY + body.offsetY) * z, body.width * z, body.height * z)
    return true
  }

  function drawBuildingMotion(item: PaintItem, px: number, py: number, z: number): void {
    if (frameReduceMotion || z < 0.45) return
    const slug = buildingSlugOf(item.sprite)
    const seed = (item.entity ?? 1) * 0.73
    if (slug === 'waterworks' || slug === 'sawmill') {
      const cx = px - 12 * z, cy = py - 8 * z
      const r = 6.2 * z
      const angle = frameTime * 0.0032 + seed
      ctx!.save()
      ctx!.translate(cx, cy)
      ctx!.strokeStyle = '#6b4523'
      ctx!.lineWidth = Math.max(1.1, 1.4 * z)
      ctx!.beginPath(); ctx!.arc(0, 0, r, 0, Math.PI * 2); ctx!.stroke()
      ctx!.rotate(angle)
      for (let p = 0; p < 6; p++) {
        ctx!.rotate(Math.PI / 3)
        ctx!.beginPath(); ctx!.moveTo(0, 0); ctx!.lineTo(r + 1.5 * z, 0); ctx!.stroke()
      }
      ctx!.restore()
      const splash = ((frameTime * 0.002 + seed) % 1 + 1) % 1
      ctx!.fillStyle = rgbaAt(LUT_WATER_SPLASH, 0.55 * (1 - splash))
      ctx!.beginPath(); ctx!.arc(cx + Math.sin(splash * 8) * 3 * z, cy + r + 1 * z - splash * 3 * z, 1.4 * z, 0, Math.PI * 2); ctx!.fill()
    }
    else if (slug === 'small-temple' || slug === 'big-temple' || slug === 'large-temple') {
      // Subtle golden incense motes rising above active temples (real 9-frame offering bowl is rendered inside the colonnade).
      ctx!.fillStyle = '#ffe082'
      for (let i = 0; i < 3; i++) {
        const phase = ((frameTime * 0.0007 + seed + i * 0.33) % 1 + 1) % 1
        const ix = px + Math.sin(phase * 5 + i) * 4 * z
        const iy = py - 34 * z - phase * 18 * z
        ctx!.globalAlpha = 0.46 * (1 - phase)
        ctx!.beginPath(); ctx!.arc(ix, iy, (1.4 + phase * 2.1) * z, 0, Math.PI * 2); ctx!.fill()
      }
      ctx!.globalAlpha = 1
    }
    else if (item.working && slug === 'bakery') {
      // Warm flickering brick-oven hearth glow visible even in daylight (classic 1998 Settlers III bakery warmth)
      const pulse = 0.62 + 0.38 * Math.sin(frameTime * 0.009 + seed * 2.3)
      ctx!.fillStyle = '#ff9f38'
      ctx!.globalAlpha = 0.28 * pulse
      ctx!.beginPath(); ctx!.ellipse(px + 2 * z, py - 9 * z, 6.2 * z, 3.6 * z, 0, 0, Math.PI * 2); ctx!.fill()
      ctx!.globalAlpha = 1
    }
    else if (item.working && (slug === 'iron-smelter' || slug === 'gold-smelter')) {
      // Authentic 1998 molten gold (DAT 13:36/23:36/33:38/43:39) & molten iron (13:37/23:37/33:39/43:40) pouring stream at native DAT offsets.
      const flameCiv = item.sprite.includes('amazon/') ? 'amazon' : item.sprite.includes('egyptian/') ? 'egyptian' : item.sprite.includes('asian/') ? 'asian' : 'roman'
      const metalKey = slug === 'iron-smelter' ? `vfx:flame-${flameCiv}-2` : `vfx:flame-${flameCiv}`
      const metalHit = frameWithSource(metalKey, Math.floor((frameTime * 0.011 + seed * 4) % 8)) ?? frameWithSource(slug === 'iron-smelter' ? 'vfx:flame-roman-2' : 'vfx:flame-roman', Math.floor((frameTime * 0.011 + seed * 4) % 8))
      if (metalHit?.frame.width) {
        drawFrame(metalHit.frame, item.view, 1, 1, metalHit.image)
      }
    }
    else if (item.working && (slug === 'weaponsmith' || slug === 'toolsmith')) {
      // Crisp anvil hammer sparks on working smithies (chimney fire/smoke is handled at exact XML <smokePosition>).
      const sparkPhase = ((frameTime * 0.0024 + seed) % 1 + 1) % 1
      if (sparkPhase < 0.55) {
        const sp = sparkPhase / 0.55
        ctx!.fillStyle = '#ffe896'
        ctx!.globalAlpha = 0.9 * (1 - sp)
        ctx!.fillRect(px + (2 + sp * 7) * z, py - (13 + sp * 9 - sp * sp * 6) * z, 1.8 * z, 1.8 * z)
        ctx!.fillRect(px - (1 + sp * 6) * z, py - (12 + sp * 10 - sp * sp * 7) * z, 1.5 * z, 1.5 * z)
        ctx!.globalAlpha = 1
      }
    }
    else if (item.working && slug === 'stonecutter') {
      // Flying limestone chips on rhythmic chisel cadence
      const chip = ((frameTime * 0.002 + seed) % 1 + 1) % 1
      if (chip < 0.5) {
        const p = chip / 0.5
        ctx!.fillStyle = '#e5ded0'
        ctx!.globalAlpha = 0.85 * (1 - p)
        ctx!.fillRect(px + (5 + p * 6) * z, py - (8 + p * 8 - p * p * 7) * z, 1.8 * z, 1.5 * z)
        ctx!.fillRect(px + (3 - p * 5) * z, py - (7 + p * 6 - p * p * 6) * z, 1.4 * z, 1.4 * z)
        ctx!.globalAlpha = 1
      }
    }
    else if (slug === 'pig-farm' || slug === 'donkey-farm') {
      // Animated original 1998 pigs (DAT 06:0/1/3) or grazing farm donkeys (DAT 06:17 frames 72..77) inside the pen
      const trot = frameTime * 0.0014 + seed
      const pigPhase = Math.floor(frameTime * 0.00025 + seed * 3) % 3
      const livestockHit = slug === 'pig-farm'
        ? frameWithSource(pigPhase === 0 ? 'vfx:pig' : pigPhase === 1 ? 'vfx:pig-eat' : 'vfx:pig-rest', Math.floor((frameTime * 0.006 + seed * 5) % (pigPhase === 0 ? 24 : 8)))
        : frameWithSource('vfx:donkey-graze', Math.floor((frameTime * 0.0015 + seed * 3) % 6))
      if (livestockHit?.frame.width) {
        const pf = livestockHit.frame
        const amp = slug === 'donkey-farm' ? 6.5 : pigPhase === 0 ? 7.5 : 3.2
        const drawScale = slug === 'donkey-farm' ? 0.85 : 0.7
        const pSlot = item.owner > 0 ? playerSlots[item.owner - 1] : undefined
        const mask = slug === 'donkey-farm' && pf.torso && pSlot !== undefined ? frameByNumber(pf.torso, pf.frame) : null
        const compDonkey = mask && pSlot !== undefined ? composedPlayerSprite(pf, livestockHit.image, mask.frame, mask.image, pSlot) : null
        for (let i = 0; i < 2; i++) {
          const lx = px + Math.sin(trot + i * 2.4) * amp * z
          const ly = py + (3.5 + Math.cos(trot * 0.8 + i * 2.1) * (slug === 'donkey-farm' || pigPhase === 0 ? 2.8 : 1.4)) * z
          if (compDonkey) {
            ctx!.drawImage(compDonkey.surface, lx + compDonkey.ox * z * drawScale, ly + compDonkey.oy * z * drawScale, compDonkey.w * z * drawScale, compDonkey.h * z * drawScale)
          }
          else {
            ctx!.drawImage(livestockHit.image, pf.x, pf.y, pf.width, pf.height, lx + pf.offsetX * z * drawScale, ly + pf.offsetY * z * drawScale, pf.width * z * drawScale, pf.height * z * drawScale)
          }
        }
      }
      else {
        const col = slug === 'pig-farm' ? '#f2a999' : '#948374'
        ctx!.fillStyle = col
        for (let i = 0; i < 2; i++) {
          const lx = px + Math.sin(trot + i * 2.4) * 7.5 * z
          const ly = py + (3.5 + Math.cos(trot * 0.8 + i * 2.1) * 2.8) * z
          ctx!.beginPath(); ctx!.ellipse(lx, ly, 2.3 * z, 1.3 * z, 0, 0, Math.PI * 2); ctx!.fill()
        }
      }
    }
    else if (slug === 'beekeeper') {
      // Original 1998 multi-stage Amazon beehives (DAT 06:8 empty, 06:10 growing, 06:14 harvestable) + orbiting golden bees
      const hiveHit = frameWithSource('vfx:hive', Math.floor((frameTime * 0.004 + seed) % 8))
      if (hiveHit?.frame.width) {
        const hf = hiveHit.frame
        ctx!.drawImage(hiveHit.image, hf.x, hf.y, hf.width, hf.height, px + (8 + hf.offsetX) * z, py + (2 + hf.offsetY) * z, hf.width * z, hf.height * z)
      }
      const growHive = frameWithSource(item.working ? 'vfx:hive-grow' : 'vfx:hive-empty', Math.floor((frameTime * 0.004 + seed * 2) % 8))
      if (growHive?.frame.width) {
        const gf = growHive.frame
        ctx!.drawImage(growHive.image, gf.x, gf.y, gf.width, gf.height, px + (-10 + gf.offsetX) * z, py + (4 + gf.offsetY) * z, gf.width * 0.82 * z, gf.height * 0.82 * z)
      }
      ctx!.fillStyle = '#ffd95e'
      for (let i = 0; i < 4; i++) {
        const a = frameTime * 0.0055 + seed + i * 1.57
        const bx = px + Math.cos(a) * (7 + (i % 2) * 3) * z
        const by = py - (11 + Math.sin(a * 1.7) * 4) * z
        ctx!.fillRect(bx, by, 1.6 * z, 1.2 * z)
      }
    }
    else if (item.working && (slug === 'winery' || slug === 'brewery' || slug === 'mead-brewery')) {
      // Subtle steam puffs on working breweries & wineries (bakeries use exact XML chimney smoke).
      const steamKey = item.sprite.includes('amazon/') ? 'vfx:steam-amazon' : 'vfx:steam-puff'
      const steamHit = frameWithSource(steamKey, Math.floor((frameTime * 0.005 + seed * 3) % 9)) ?? frameWithSource('vfx:steam-puff', Math.floor((frameTime * 0.005 + seed * 3) % 9))
      if (steamHit?.frame.width) {
        const sf = steamHit.frame
        ctx!.globalAlpha = 0.52
        ctx!.drawImage(steamHit.image, sf.x, sf.y, sf.width, sf.height, px + (sf.offsetX * 0.55 + 4) * z, py + (sf.offsetY * 0.55 - 24) * z, sf.width * 0.55 * z, sf.height * 0.55 * z)
        ctx!.globalAlpha = 1
      }
    }
    else if (slug === 'shipyard' || slug === 'harbor') {
      // Authentic 1998 wooden ship dock pier (DAT 01:112) or faction slipway crane (DAT 23:28 / 33:31)
      const dockKey = item.sprite.includes('egyptian/') ? 'vfx:dock-egyptian' : item.sprite.includes('asian/') ? 'vfx:dock-asian' : 'vfx:dock'
      const dockHit = frameWithSource(dockKey, dockKey === 'vfx:dock' ? 0 : Math.floor((frameTime * 0.003 + seed) % 4)) ?? frameWithSource('vfx:dock', 0)
      if (dockHit?.frame.width) {
        const df = dockHit.frame
        ctx!.drawImage(dockHit.image, df.x, df.y, df.width, df.height, px + (df.offsetX + 16) * z, py + (df.offsetY + 10) * z, df.width * z, df.height * z)
      }
      if (slug === 'shipyard') {
        if (item.shipBuild) {
          // Authentic 1998 ship rising under construction in the shipyard slipway (DAT 36/46)
          const civPrefix = item.sprite.includes('amazon/') ? 'amazon/' : item.sprite.includes('egyptian/') ? 'egyptian/' : item.sprite.includes('asian/') ? 'asian/' : ''
          const hullKey = `ship:${civPrefix}${item.shipBuild.kind}:hull`
          const hullHit = frameWithSource(hullKey, 0) ?? frameWithSource(`ship:${civPrefix}${item.shipBuild.kind}`, 0)
          if (hullHit?.frame.width) {
            scratchView.x = item.view.x + 16; scratchView.y = item.view.y + 12
            drawFrame(hullHit.frame, scratchView, 0.95, item.shipBuild.progress, hullHit.image)
          }
        }
        // Timber hull ribs gently framing up in the slipway
        ctx!.strokeStyle = '#7b4f2a'
        ctx!.lineWidth = Math.max(1, 1.3 * z)
        for (let r = -2; r <= 2; r++) {
          const rx = px + r * 3.4 * z
          ctx!.beginPath(); ctx!.moveTo(rx, py + 2 * z); ctx!.quadraticCurveTo(rx + 1.2 * z, py - 4 * z, rx, py - 7 * z); ctx!.stroke()
        }
      }
    }
    else if (slug === 'catapult-hall' || slug === 'ballista-hall' || slug === 'cannon-hall' || slug === 'siege-workshop') {
      // Authentic 1998 stacked siege ammunition pile (DAT 01:109..111) beside the siege hall yard
      const ammoKey = slug === 'cannon-hall' ? 'vfx:ammo-cannon' : slug === 'ballista-hall' ? 'vfx:ammo-bolt' : 'vfx:ammo-boulder'
      const ammoHit = frameWithSource(ammoKey, 0)
      if (ammoHit?.frame.width) {
        const af = ammoHit.frame
        ctx!.drawImage(ammoHit.image, af.x, af.y, af.width, af.height, px + (af.offsetX + 14) * z, py + (af.offsetY + 6) * z, af.width * 0.72 * z, af.height * 0.72 * z)
      }
    }
  }
  function triggerEffect(session: Session, tile: Point, kind: 'siege' | 'demolish' | 'combat' | 'spell-bless' | 'spell-freeze' | 'spell-curse' | 'flare'): void {
    if (frameReduceMotion) return
    const { map } = session.state
    const idx = Math.max(0, Math.min(map.width * map.height - 1, tile.y * map.width + tile.x))
    const v = toView(tile.x, tile.y, map.elevation[idx] ?? 0)
    if (kind === 'siege') { ping(tile, 'siege-blast'); vfx.burst('dust', v.x, v.y, 14); vfx.burst('spark', v.x, v.y, 10); vfx.addShake(3.6) }
    else if (kind === 'demolish') { ping(tile, 'demolish'); vfx.burst('dust', v.x, v.y, 16); vfx.burst('chip', v.x, v.y, 8); vfx.addShake(2.6) }
    else if (kind === 'combat') { vfx.burst('spark', v.x, v.y, 6) }
    else if (kind === 'flare') { ping(tile, 'flare'); vfx.burst('spell-bless', v.x, v.y, 10) }
    else if (kind === 'spell-bless') { ping(tile, 'spell'); vfx.burst('spell-bless', v.x, v.y, 16) }
    else if (kind === 'spell-freeze') { ping(tile, 'spell-freeze'); vfx.burst('spell-freeze', v.x, v.y, 16) }
    else if (kind === 'spell-curse') { ping(tile, 'spell-curse'); vfx.burst('spell-curse', v.x, v.y, 16) }
    else { vfx.burst(kind as ParticleKind, v.x, v.y, 16) }
  }
  function popup(session: Session, tile: Point, text: string, color = '#ffe58f'): void {
    if (frameReduceMotion || !text) return
    const { map } = session.state
    const idx = Math.max(0, Math.min(map.width * map.height - 1, tile.y * map.width + tile.x))
    const v = toView(tile.x, tile.y, map.elevation[idx] ?? 0)
    vfx.popup(v.x, v.y - 24, text, color)
  }
  function ping(tile: Point, kind: PingKind = 'gold'): void {
    pings.push({ x: tile.x, y: tile.y, age: 0, kind })
    if (pings.length > 8) pings.shift()
  }
  function drawPings(session: Session, dtSec: number): void {
    if (!pings.length || frameReduceMotion) { if (frameReduceMotion) pings.length = 0; return }
    const { map } = session.state
    const viewer = session.state.players[terrainPlayer - 1]
    if (!viewer) return
    const z = camera.zoom
    for (let i = pings.length - 1; i >= 0; i--) {
      const p = pings[i]!
      p.age += dtSec
      const isSpell = p.kind === 'spell' || p.kind === 'spell-lightning' || p.kind === 'spell-freeze' || p.kind === 'spell-curse' || p.kind === 'spell-nature'
      const duration = p.kind === 'move' || p.kind === 'attack' ? 0.95 : p.kind === 'siege-blast' ? 0.85 : p.kind === 'demolish' ? 1.15 : p.kind === 'ship-sink' ? 1.35 : p.kind === 'capture' ? 1.65 : isSpell ? 1.85 : p.kind === 'flare' ? 2.4 : 1.4
      const age = p.age / duration
      if (age >= 1) { pings.splice(i, 1); continue }
      if (p.x < 0 || p.y < 0 || p.x >= map.width || p.y >= map.height) continue
      const tile = p.y * map.width + p.x
      const elev = viewer.explored[tile] ? perceivedHeight(map, viewer, tile) : 0
      const px = camera.x + (p.x * 16 - p.y * 8) * z, py = camera.y + (p.y * 9 - elev * 2) * z
      if (p.kind === 'siege-blast') {
        const blastGroup = lookupDirect('vfx:explosion')
        if (blastGroup?.frames.length) {
          const bf = blastGroup.frames[Math.min(blastGroup.frames.length - 1, Math.floor(age * blastGroup.frames.length))]!
          if (bf.width) {
            ctx!.globalAlpha = Math.max(0.18, 1 - age * 0.72)
            ctx!.drawImage(blastGroup.image, bf.x, bf.y, bf.width, bf.height, px + bf.offsetX * z, py + bf.offsetY * z, bf.width * z, bf.height * z)
            ctx!.globalAlpha = 1
          }
          continue
        }
      }
      if (p.kind === 'demolish') {
        const smokeGroup = lookupDirect('vfx:demolish-smoke')
        if (smokeGroup?.frames.length) {
          const sf = smokeGroup.frames[Math.min(smokeGroup.frames.length - 1, Math.floor(age * smokeGroup.frames.length))]!
          if (sf.width) {
            ctx!.globalAlpha = Math.max(0.15, 1 - age * 0.7)
            ctx!.drawImage(smokeGroup.image, sf.x, sf.y, sf.width, sf.height, px + sf.offsetX * z, py + sf.offsetY * z, sf.width * z, sf.height * z)
            ctx!.globalAlpha = 1
          }
          continue
        }
      }
      if (p.kind === 'ship-sink') {
        const splashGroup = lookupDirect('vfx:splash')
        if (splashGroup?.frames.length) {
          const flen = splashGroup.frames.length
          const offsets: readonly (readonly [number, number, number])[] = [[0, 0, 0], [-10, -4, 0.14], [11, 3, 0.28]]
          for (let oi = 0; oi < offsets.length; oi++) {
            const [ox, oy, delay] = offsets[oi]!
            const localAge = (age - delay) / (1 - delay)
            if (localAge < 0 || localAge >= 1) continue
            const sf = splashGroup.frames[Math.min(flen - 1, Math.floor(localAge * flen))]!
            if (!sf.width) continue
            ctx!.globalAlpha = Math.max(0.15, 1 - localAge * 0.82)
            ctx!.drawImage(splashGroup.image, sf.x, sf.y, sf.width, sf.height, px + (ox + sf.offsetX) * z, py + (oy + sf.offsetY) * z, sf.width * z, sf.height * z)
          }
          ctx!.globalAlpha = 1
        }
        ctx!.strokeStyle = rgbaAt(LUT_SHIP_WAKE, 0.65 * (1 - age))
        ctx!.lineWidth = Math.max(1.1, 1.4 * z)
        ctx!.beginPath()
        ctx!.ellipse(px, py, (8 + age * 28) * z, (4 + age * 14) * z, 0, 0, Math.PI * 2)
        ctx!.stroke()
        continue
      }
      if (p.kind === 'tree-burn') {
        const burnGroup = lookupDirect('vfx:tree-burn')
        if (burnGroup?.frames.length) {
          const bf = burnGroup.frames[Math.min(burnGroup.frames.length - 1, Math.floor(age * burnGroup.frames.length))]!
          if (bf.width) {
            ctx!.globalAlpha = Math.max(0.2, 1 - age * 0.55)
            ctx!.drawImage(burnGroup.image, bf.x, bf.y, bf.width, bf.height, px + bf.offsetX * z, py + bf.offsetY * z, bf.width * z, bf.height * z)
            ctx!.globalAlpha = 1
          }
          continue
        }
      }
      if (p.kind === 'move') {
        const moveGroup = lookupDirect('vfx:move-marker')
        if (moveGroup?.frames.length) {
          const mf = moveGroup.frames[Math.min(moveGroup.frames.length - 1, Math.floor(age * moveGroup.frames.length * 1.4) % moveGroup.frames.length)]!
          if (mf.width) {
            ctx!.globalAlpha = Math.max(0.2, 1 - age * 0.85)
            ctx!.drawImage(moveGroup.image, mf.x, mf.y, mf.width, mf.height, px + mf.offsetX * z, py + mf.offsetY * z, mf.width * z, mf.height * z)
            ctx!.globalAlpha = 1
            continue
          }
        }
      }
      const alpha = (1 - age) * 0.88
      const pingLut = PING_LUTS[p.kind] ?? PING_LUTS.gold!
      const r = p.kind === 'move' ? (26 - age * 18) * z : p.kind === 'capture' ? (14 + age * 48) * z : isSpell || p.kind === 'flare' ? (12 + age * 52) * z : (10 + age * 34) * z
      ctx!.save()
      if (isSpell) {
        const vortexGroup = lookupDirect('vfx:spell-vortex')
        if (vortexGroup?.frames.length) {
          const vf = vortexGroup.frames[Math.min(vortexGroup.frames.length - 1, Math.floor(age * vortexGroup.frames.length))]!
          if (vf.width) {
            ctx!.globalAlpha = Math.max(0.18, (1 - age * 0.72) * 0.85)
            ctx!.drawImage(vortexGroup.image, vf.x, vf.y, vf.width, vf.height, px + vf.offsetX * z, py + vf.offsetY * z, vf.width * z, vf.height * z)
            ctx!.globalAlpha = 1
          }
        }
        const spellKey = p.kind === 'spell-lightning' ? 'vfx:lightning-burst' : p.kind === 'spell-freeze' ? 'vfx:spell-frost' : p.kind === 'spell-curse' ? 'vfx:spell-curse' : 'vfx:spell-gold'
        const spellGroup = lookupDirect(spellKey)
        if (spellGroup?.frames.length) {
          const sf = spellGroup.frames[Math.min(spellGroup.frames.length - 1, Math.floor(age * spellGroup.frames.length))]!
          if (sf.width) {
            ctx!.globalAlpha = Math.max(0.2, 1 - age * 0.65)
            ctx!.drawImage(spellGroup.image, sf.x, sf.y, sf.width, sf.height, px + sf.offsetX * z, py + sf.offsetY * z, sf.width * z, sf.height * z)
            ctx!.globalAlpha = 1
          }
        }
      }
      if (p.kind === 'spell-lightning') {
        // Jagged Jupiter lightning bolt from sky to target + brief scorch flash
        if (age < 0.42) {
          const boltAlpha = Math.max(0, 1 - age / 0.42)
          ctx!.strokeStyle = rgbaAt(LUT_LIGHTNING_BOLT, boltAlpha)
          ctx!.lineWidth = Math.max(1.8, 2.8 * z)
          ctx!.beginPath()
          ctx!.moveTo(px + 8 * z, py - 95 * z)
          ctx!.lineTo(px - 6 * z, py - 62 * z)
          ctx!.lineTo(px + 5 * z, py - 34 * z)
          ctx!.lineTo(px - 3 * z, py - 14 * z)
          ctx!.lineTo(px, py)
          ctx!.stroke()
        }
      }
      else if (p.kind === 'spell-freeze') {
        // Hexagonal frost crystal burst radiating outward
        ctx!.strokeStyle = rgbaAt(LUT_FROST_CRYSTAL, alpha)
        ctx!.lineWidth = Math.max(1.2, 1.8 * z)
        const rad = (8 + age * 30) * z
        ctx!.beginPath()
        for (let a = 0; a < 6; a++) {
          const ang = (a * Math.PI) / 3
          ctx!.moveTo(px, py)
          ctx!.lineTo(px + Math.cos(ang) * rad, py + Math.sin(ang) * rad * 0.54)
        }
        ctx!.stroke()
      }
      else if (isSpell || p.kind === 'flare') {
        // Zero-allocation layered divine light column (replaces per-frame createLinearGradient).
        const beamH = (p.kind === 'flare' ? 68 : 42 + age * 34) * z
        const bw = (20 * (1 - age * 0.5)) * z
        ctx!.fillStyle = rgbaAt(pingLut, alpha * 0.22)
        ctx!.fillRect(px - bw * 0.5, py - beamH, bw, beamH)
        ctx!.fillStyle = rgbaAt(pingLut, alpha * 0.34)
        ctx!.fillRect(px - bw * 0.28, py - beamH * 0.65, bw * 0.56, beamH * 0.65)
      }
      ctx!.strokeStyle = rgbaAt(pingLut, alpha)
      ctx!.lineWidth = Math.max(1.5, 2.2 * z)
      ctx!.beginPath(); ctx!.ellipse(px, py, Math.max(3, r), Math.max(1.6, r * 0.54), 0, 0, Math.PI * 2); ctx!.stroke()
      if (p.kind === 'attack' || p.kind === 'alert' || p.kind === 'capture' || isSpell) {
        const inner = Math.max(2, (6 + age * (isSpell || p.kind === 'capture' ? 30 : 16)) * z)
        ctx!.strokeStyle = p.kind === 'capture' ? rgbaAt(LUT_GONG_INNER, alpha * 0.85) : rgbaAt(pingLut, isSpell ? alpha * 0.78 : alpha * 0.65)
        ctx!.lineWidth = Math.max(1.2, (p.kind === 'capture' ? 2.0 : 1.5) * z)
        ctx!.beginPath(); ctx!.ellipse(px, py, inner, inner * 0.54, 0, 0, Math.PI * 2); ctx!.stroke()
      }
      ctx!.restore()
    }
  }
  const frameIndexCache = new Map<string, Map<number, AtlasFrame>>()
  const groupCache = new Map<string, { frames: AtlasFrame[], image: CanvasImageSource } | null>()
  const directGroupCache = new Map<string, { frames: AtlasFrame[], image: CanvasImageSource } | null>()
  let borderBodyCache: { frame: AtlasFrame, image: CanvasImageSource } | null | undefined
  let borderMaskCache: { frame: AtlasFrame, image: CanvasImageSource } | null | undefined
  let borderTintedCache: ({ canvas: HTMLCanvasElement, ox: number, oy: number, w: number, h: number } | null | undefined)[] = []
  let lastCombatScanTick = -1
  let lastFont = ''
  const setFont = (font: string): void => {
    if (lastFont !== font) { ctx!.font = font; lastFont = font }
  }
  const colRange: [number, number] = [0, 0]
  const scratchOverlayProj = {
    toScreen: null as unknown as (viewPoint: { x: number, y: number }) => { x: number, y: number },
    zoom: 1,
    frameTime: 0,
    reduceMotion: false,
    width: 0,
    height: 0,
    camX: 0,
    camY: 0,
    yMin: 0,
    yMax: 0,
    columns: null as unknown as (y: number) => [number, number],
    hasAtlasSprites: false,
  }
  // Pooled software-backed scratch canvas (`willReadFrequently: true`) avoids GPU->CPU readback stalls
  // during torso mask pixel tinting when warming the sprite cache on civ switches or battles.
  let tintScratch: HTMLCanvasElement | null = null
  let tintScratchCtx: CanvasRenderingContext2D | null = null
  function ensureTintScratch(w: number, h: number): CanvasRenderingContext2D | null {
    if (!tintScratch) {
      tintScratch = canvas.ownerDocument.createElement('canvas')
      tintScratch.width = Math.max(64, w)
      tintScratch.height = Math.max(64, h)
      tintScratchCtx = tintScratch.getContext('2d', { willReadFrequently: true }) ?? tintScratch.getContext('2d')
    }
    else if (tintScratch.width < w || tintScratch.height < h) {
      tintScratch.width = Math.max(tintScratch.width, w)
      tintScratch.height = Math.max(tintScratch.height, h)
    }
    return tintScratchCtx
  }

  function clothing(frame: AtlasFrame, slot: number, sourceImage?: CanvasImageSource): HTMLCanvasElement | null {
    const img = sourceImage ?? atlas?.image
    if (!img || !frame.width || !frame.height) return null
    const tints = tintsOf.get(frame)
    if (tints) {
      for (let i = 0; i < tints.length; i++) {
        const tint = tints[i]!
        if (tint.slot !== slot) continue
        // Keep the set in order of use once it is full enough to evict.
        if (tinted.size * 2 > tintLimit) { tinted.delete(tint); tinted.add(tint) }
        return tint.surface
      }
    }
    const surface = canvas.ownerDocument.createElement('canvas')
    surface.width = frame.width; surface.height = frame.height
    const context = surface.getContext('2d')!
    const scratchCtx = ensureTintScratch(frame.width, frame.height)
    if (scratchCtx && tintScratch && typeof scratchCtx.clearRect === 'function') {
      scratchCtx.clearRect(0, 0, frame.width, frame.height)
      scratchCtx.drawImage(img, frame.x, frame.y, frame.width, frame.height, 0, 0, frame.width, frame.height)
      const data = scratchCtx.getImageData(0, 0, frame.width, frame.height)
      colorTorsoPixelsInPlace(data.data, slot)
      scratchCtx.putImageData(data, 0, 0)
      context.drawImage(tintScratch, 0, 0, frame.width, frame.height, 0, 0, frame.width, frame.height)
    }
    else {
      context.drawImage(img, frame.x, frame.y, frame.width, frame.height, 0, 0, frame.width, frame.height)
      const data = context.getImageData(0, 0, frame.width, frame.height)
      colorTorsoPixelsInPlace(data.data, slot); context.putImageData(data, 0, 0)
    }
    if (tinted.size + composed.size >= tintLimit) {
      if (tinted.size > 0) {
        const old: Tint = tinted.values().next().value!, siblings = tintsOf.get(old.frame)!
        old.surface.width = 0; old.surface.height = 0
        siblings.splice(siblings.indexOf(old), 1)
        tinted.delete(old)
      }
      else if (composed.size > 0) {
        const old: ComposedSprite = composed.values().next().value!, siblings = composedOf.get(old.frame)!
        old.surface.width = 0; old.surface.height = 0
        siblings.splice(siblings.indexOf(old), 1)
        composed.delete(old)
      }
    }
    const tint: Tint = { frame, slot, surface }
    tinted.add(tint)
    if (tints) tints.push(tint)
    else tintsOf.set(frame, [tint])
    return surface
  }

  function composedPlayerSprite(
    body: AtlasFrame,
    bodyImage: CanvasImageSource,
    mask: AtlasFrame,
    maskImage: CanvasImageSource,
    slot: number,
  ): ComposedSprite | null {
    if (!body.width || !body.height || !mask.width || !mask.height) return null
    const list = composedOf.get(body)
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const entry = list[i]!
        if (entry.slot !== slot) continue
        if (composed.size * 2 > composedLimit) { composed.delete(entry); composed.add(entry) }
        return entry
      }
    }
    const ox = body.offsetX < mask.offsetX ? body.offsetX : mask.offsetX
    const oy = body.offsetY < mask.offsetY ? body.offsetY : mask.offsetY
    const right = Math.max(body.offsetX + body.width, mask.offsetX + mask.width)
    const bottom = Math.max(body.offsetY + body.height, mask.offsetY + mask.height)
    const w = right - ox, h = bottom - oy
    const surface = canvas.ownerDocument.createElement('canvas')
    surface.width = w; surface.height = h
    const context = surface.getContext('2d')!
    const mx = mask.offsetX - ox, my = mask.offsetY - oy
    const scratchCtx = ensureTintScratch(mask.width, mask.height)
    if (scratchCtx && tintScratch && typeof scratchCtx.clearRect === 'function') {
      scratchCtx.clearRect(0, 0, mask.width, mask.height)
      scratchCtx.drawImage(maskImage, mask.x, mask.y, mask.width, mask.height, 0, 0, mask.width, mask.height)
      const data = scratchCtx.getImageData(0, 0, mask.width, mask.height)
      colorTorsoPixelsInPlace(data.data, slot)
      scratchCtx.putImageData(data, 0, 0)
      context.drawImage(tintScratch, 0, 0, mask.width, mask.height, mx, my, mask.width, mask.height)
    }
    else {
      context.drawImage(maskImage, mask.x, mask.y, mask.width, mask.height, mx, my, mask.width, mask.height)
      const data = context.getImageData(mx, my, mask.width, mask.height)
      colorTorsoPixelsInPlace(data.data, slot)
      context.putImageData(data, mx, my)
    }
    // The reference gives opaque body pixels precedence over the tinted torso mask.
    context.drawImage(bodyImage, body.x, body.y, body.width, body.height, body.offsetX - ox, body.offsetY - oy, body.width, body.height)
    if (tinted.size + composed.size >= composedLimit) {
      if (composed.size > 0) {
        const old: ComposedSprite = composed.values().next().value!, siblings = composedOf.get(old.frame)!
        old.surface.width = 0; old.surface.height = 0
        siblings.splice(siblings.indexOf(old), 1)
        composed.delete(old)
      }
      else if (tinted.size > 0) {
        const old: Tint = tinted.values().next().value!, siblings = tintsOf.get(old.frame)!
        old.surface.width = 0; old.surface.height = 0
        siblings.splice(siblings.indexOf(old), 1)
        tinted.delete(old)
      }
    }
    const entry: ComposedSprite = { frame: body, slot, surface, ox, oy, w, h }
    composed.add(entry)
    if (list) list.push(entry)
    else composedOf.set(body, [entry])
    return entry
  }

  function lookupDirect(key: string): { frames: AtlasFrame[], image: CanvasImageSource } | null {
    if (!atlas) return null
    const hasOverlays = !!(atlas.overlays?.length || atlas.overlay)
    if (hasOverlays) {
      const cached = directGroupCache.get(key)
      if (cached !== undefined) return cached
    }
    let hit: { frames: AtlasFrame[], image: CanvasImageSource } | null = null
    if (atlas.overlays?.length) {
      for (let i = atlas.overlays.length - 1; i >= 0; i--) {
        const ov = atlas.overlays[i]!
        const list = ov.frames.get(key)
        if (list?.length) { hit = { frames: list, image: ov.image }; break }
      }
    }
    if (!hit && atlas.overlay) {
      const over = atlas.overlay.frames.get(key)
      if (over?.length) hit = { frames: over, image: atlas.overlay.image }
    }
    if (!hit) {
      const base = atlas.frames.get(key)
      if (base?.length) hit = { frames: base, image: atlas.image }
    }
    if (hasOverlays) directGroupCache.set(key, hit)
    return hit
  }
  function resolveGroup(key: string): { frames: AtlasFrame[], image: CanvasImageSource } | null {
    const exact = lookupDirect(key)
    if (exact) return exact
    const hasOverlays = !!(atlas?.overlays?.length || atlas?.overlay)
    if (hasOverlays) {
      const cached = groupCache.get(key)
      if (cached !== undefined) return cached
    }
    let resolved: { frames: AtlasFrame[], image: CanvasImageSource } | null = null
    // Faction-prefixed ships fall back to base ship key if only base ships are loaded.
    if (key.startsWith('ship:')) {
      const stripped = key.replace(/^ship:(?:amazon|egyptian|asian)\//, 'ship:')
      if (stripped !== key) resolved = lookupDirect(stripped)
      if (hasOverlays) groupCache.set(key, resolved)
      return resolved
    }
    // Faction-prefixed settlers/warriors gracefully fall back: rank 2/3 -> faction rank 1 -> base Roman key.
    const prefixMatch = /^(amazon|egyptian|asian)\/(.+)$/.exec(key)
    if (prefixMatch) {
      const [, civ, rest] = prefixMatch
      if (rest!.startsWith('soldier:') && !rest!.endsWith('-1')) {
        resolved = lookupDirect(`${civ}/${rest!.replace(/-[23]$/, '-1')}`)
      }
      if (!resolved && rest!.startsWith('strike:')) {
        resolved = lookupDirect(rest!)
      }
      if (!resolved) resolved = lookupDirect(rest!)
    }
    if (hasOverlays) groupCache.set(key, resolved)
    return resolved
  }
  const scratchFrameHit: { frame: AtlasFrame, image: CanvasImageSource } = { frame: null as unknown as AtlasFrame, image: null as unknown as CanvasImageSource }
  const scratchMaskHit: { frame: AtlasFrame, image: CanvasImageSource } = { frame: null as unknown as AtlasFrame, image: null as unknown as CanvasImageSource }
  function frameWithSource(key: string, index = 0): { frame: AtlasFrame, image: CanvasImageSource } | null {
    const resolved = resolveGroup(key)
    if (!resolved) return null
    const list = resolved.frames
    const len = list.length
    scratchFrameHit.frame = list[((index % len) + len) % len]!
    scratchFrameHit.image = resolved.image
    return scratchFrameHit
  }
  function frame(key: string, index = 0): AtlasFrame | null {
    return frameWithSource(key, index)?.frame ?? null
  }
  function drawFrame(f: AtlasFrame, view: Point, alpha = 1, reveal = 1, sourceImage?: CanvasImageSource): void {
    const img = sourceImage ?? atlas?.image
    if (!f.width || !img) return
    const z = camera.zoom, x = camera.x + (view.x + f.offsetX) * z, y = camera.y + (view.y + f.offsetY) * z
    if (x > width + 1 || y > height + 1 || x + f.width * z < -1 || y + f.height * z < -1) return
    if (alpha !== 1) ctx!.globalAlpha = alpha
    if (reveal < 1) {
      // Construction stages rise from the ground as material is built in.
      const visible = Math.max(1, Math.round(f.height * reveal))
      ctx!.drawImage(img, f.x, f.y + f.height - visible, f.width, visible, x, y + (f.height - visible) * z, f.width * z, visible * z)
    }
    else ctx!.drawImage(img, f.x, f.y, f.width, f.height, x, y, f.width * z, f.height * z)
    if (alpha !== 1) ctx!.globalAlpha = 1
  }
  function sprite(key: string, view: Point, index = 0, alpha = 1, reveal = 1): void {
    const hit = frameWithSource(key, index)
    if (hit) drawFrame(hit.frame, view, alpha, reveal, hit.image)
  }
  function frameByNumber(key: string, number: number): { frame: AtlasFrame, image: CanvasImageSource } | null {
    const resolved = lookupDirect(key)
    if (!resolved) return null
    const group = resolved.frames
    const direct = group[number]
    if (direct?.frame === number) {
      scratchMaskHit.frame = direct
      scratchMaskHit.image = resolved.image
      return scratchMaskHit
    }
    let byNum = frameIndexCache.get(key)
    if (!byNum) {
      byNum = new Map()
      for (let i = 0; i < group.length; i++) {
        const entry = group[i]!
        byNum.set(entry.frame, entry)
      }
      frameIndexCache.set(key, byNum)
    }
    const found = byNum.get(number)
    if (!found) return null
    scratchMaskHit.frame = found
    scratchMaskHit.image = resolved.image
    return scratchMaskHit
  }
  function resolveSettlerSpriteKey(item: PaintItem): string {
    const civPrefix = item.sprite.startsWith('amazon/')
      ? 'amazon/'
      : item.sprite.startsWith('egyptian/')
        ? 'egyptian/'
        : item.sprite.startsWith('asian/')
          ? 'asian/'
          : ''
    const isIdleCarrier = !item.profession && (
      item.sprite === 'worker' || item.sprite === `${civPrefix}worker`
      || item.sprite === 'carrier' || item.sprite === `${civPrefix}carrier`
    )
    if (atlas && !frameReduceMotion && item.action === 'idle' && item.entity !== undefined && isIdleCarrier) {
      const cycle = Math.floor(frameTime * 0.00018 + item.entity * 0.43)
      const mood = ((cycle * 2654435761) >>> 28)
      if (mood === 2 || mood === 3) {
        const idleKey = `${civPrefix}carrier:${mood === 2 ? 'idle-kick' : 'idle-sigh'}`
        if (lookupDirect(idleKey)) return idleKey
      }
    }
    if (atlas && item.sprite.endsWith('priest') && (item.action === 'working' || item.workProgress !== undefined)) {
      const castKey = `${civPrefix}specialist:priest:cast`
      if (lookupDirect(castKey)) return castKey
      if (civPrefix && lookupDirect('specialist:priest:cast')) return 'specialist:priest:cast'
    }
    if (item.profession && (item.sprite === 'worker' || item.sprite.endsWith('/worker'))) {
      const spec = SPECIALIST_OVERLAY_NAME[item.profession]
      if (spec && atlas) {
        if (item.workProgress !== undefined || item.action === 'working') {
          if (civPrefix) {
            const civWork = `${civPrefix}specialist:${spec}:work`
            if (lookupDirect(civWork)) return civWork
          }
          const workKey = `specialist:${spec}:work`
          if (lookupDirect(workKey)) return workKey
        }
        if (civPrefix) {
          const civWalk = `${civPrefix}specialist:${spec}`
          if (lookupDirect(civWalk)) return civWalk
        }
        const walkKey = `specialist:${spec}`
        if (lookupDirect(walkKey)) return walkKey
        if (spec === 'winegrower' && lookupDirect('specialist:farmer')) return 'specialist:farmer'
      }
    }
    return effectiveSettlerSpriteKey(item.sprite, item.profession)
  }

  function playerSprite(item: PaintItem, index: number, resolvedKey?: string): void {
    const spriteKey = resolvedKey ?? resolveSettlerSpriteKey(item)
    const bodyHit = frameWithSource(spriteKey, index)
    if (!bodyHit) return
    const body = bodyHit.frame
    const maskHit = body.torso ? frameByNumber(body.torso, body.frame) : null
    if (maskHit) {
      const comp = composedPlayerSprite(body, bodyHit.image, maskHit.frame, maskHit.image, playerSlots[item.owner - 1]!)
      if (comp) {
        const z = camera.zoom
        const dx = camera.x + (item.view.x + comp.ox) * z, dy = camera.y + (item.view.y + comp.oy) * z
        const dw = comp.w * z, dh = comp.h * z
        if (dx <= width + 1 && dy <= height + 1 && dx + dw >= -1 && dy + dh >= -1) {
          ctx!.drawImage(comp.surface, dx, dy, dw, dh)
        }
        return
      }
    }
    // The reference gives opaque body pixels precedence over the mask.
    drawFrame(body, item.view, 1, 1, bodyHit.image)
  }
  const toScreen = (view: Point): Point => ({ x: camera.x + view.x * camera.zoom, y: camera.y + view.y * camera.zoom })

  let quality: GraphicsQuality = 'high'
  const qualityDprCeiling = (): number => quality === 'battery' ? 1 : quality === 'balanced' ? 1.5 : 2

  function resize(): void {
    const rect = canvas.getBoundingClientRect()
    // A hidden map has no view centre. Retain its last visible geometry until it returns.
    if (rect.width <= 0 || rect.height <= 0) return
    const hadSize = width > 0 && height > 0
    const oldCenterX = hadSize ? Math.round(canvas.width / 2) / pixelRatio : 0
    const oldCenterY = hadSize ? Math.round(canvas.height / 2) / pixelRatio : 0
    width = rect.width; height = rect.height; pixelRatio = Math.min(qualityDprCeiling(), devicePixelRatio || 1)
    canvas.width = Math.round(width * pixelRatio); canvas.height = Math.round(height * pixelRatio)
    // Keep the world point at the exact device-pixel centre through odd or fractional layout changes.
    if (hadSize) {
      camera.x += Math.round(canvas.width / 2) / pixelRatio - oldCenterX
      camera.y += Math.round(canvas.height / 2) / pixelRatio - oldCenterY
    }
    ctx!.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
    lastFont = ''
  }
  function home(tile: Point, elevation = 0): void {
    const v = toView(tile.x, tile.y, elevation)
    const cx = canvas.width > 0 ? Math.round(canvas.width / 2) / pixelRatio : width / 2
    const cy = canvas.height > 0 ? Math.round(canvas.height / 2) / pixelRatio : height / 2
    camera.x = cx - v.x * camera.zoom; camera.y = cy - v.y * camera.zoom
  }

  interface DrawOptions {
    /** Successive online observations share a camera and a terrain cache. */
    terrainSource?: object
    motion?: SeatMotion
    player: number
    revealAll?: boolean, cursor: Point | null, tool: string | null, selected: number | null, time: number, reduceMotion: boolean, placement: string | null
    /** Marked soldiers and the rectangle being dragged to mark them, in canvas coordinates. */
    precise?: boolean, marked?: ReadonlySet<number>, band?: { x0: number, y0: number, x1: number, y1: number } | null
    /** Optional productivity / shortage status overlay on own active workshops. */
    statusOverlay?: boolean
    logisticsHeatmap?: boolean
    /** Optional visual time-of-day / weather atmosphere overlay (purely visual). */
    atmosphere?: AtmosphereMode
    /** Optional Okabe-Ito colorblind-safe palette for combat bars and popups. */
    colorblind?: boolean
    /** Optional barracks rally flag shown on the battlefield with a dashed guide line. */
    rallyPoint?: Point | null
    /** Optional map of soldier id -> control group digit (1..9) for battlefield badges. */
    soldierGroups?: ReadonlyMap<number, number>
    /** Optional pulsing golden target ring on a suggested buildable meadow tile during guest onboarding. */
    tutorialBeacon?: Point | null
  }
  function drawTerrain(map: TerrainLayer, player: number): void {
    terrain.draw(ctx!, map, player, camera, pixelRatio)
    terrainPlayer = player
    ctx!.imageSmoothingEnabled = camera.zoom < 1
  }

  /** A live spectator receives only the visible drawing layers. */
  function drawShared(map: TerrainLayer, items: WatchItem[], player: number, time: number, reduceMotion: boolean): void {
    drawTerrain(map, player)
    if (!atlas) return
    marked = null
    frameTime = time * 1000
    frameReduceMotion = reduceMotion
    for (const item of items) paint(item, player)
  }

  let revealMask: Uint8Array | null = null
  let paddedStaticBase = ''
  let paddedStaticSession: Session | null = null
  let paddedYMin = 0, paddedYMax = -1
  let paddedXPad = 0
  let paddedCamX = 0, paddedCamY = 0, paddedZoom = 0, paddedW = 0, paddedH = 0
  let paddedStaticKey = ''
  const paddedColRange: [number, number] = [0, 0]
  const paddedColumns = (y: number): [number, number] => {
    paddedColRange[0] = Math.floor(((-paddedCamX) / paddedZoom + y * 8) / 16) - 2 - paddedXPad
    paddedColRange[1] = Math.ceil(((paddedW - paddedCamX) / paddedZoom + y * 8) / 16) + 2 + paddedXPad
    return paddedColRange
  }

  function draw(session: Session, options: DrawOptions): void {
    const { state, rules } = session, { map } = state, viewer = state.players[options.player - 1]!
    const revealAll = !!options.revealAll
    const mapSize = map.width * map.height
    if (revealAll && (!revealMask || revealMask.length !== mapSize)) {
      revealMask = new Uint8Array(mapSize)
      revealMask.fill(1)
    }
    const mem = revealAll ? undefined : viewer.memory
    const vis = revealAll ? revealMask! : viewer.visible
    const exp = revealAll ? revealMask! : viewer.explored
    const elev = map.elevation, terr = map.terrain
    drawTerrain({
      // Sight changes during the tick that is a multiple of the interval, so it is new from the tick after.
      source: options.terrainSource ?? session, revision: `${state.navigation}:${Math.floor((state.tick - 1) / rules.visibility.interval)}:${revealAll ? 1 : 0}`, rules,
      width: map.width, height: map.height, visible: vis, explored: exp,
      rawTerrain: terr, rawElevation: elev, memTerrain: mem?.terrain, memElevation: mem?.elevation,
      heightAt: mem ? tile => (exp[tile] === 1 && vis[tile] === 0 ? mem.elevation[tile]! : elev[tile]!) : tile => elev[tile]!,
      kindAt: mem ? tile => (exp[tile] === 1 && vis[tile] === 0 ? mem.terrain[tile]! : terr[tile]!) : tile => terr[tile]!,
    }, options.player)
    if (!atlas) return
    // Lazily load Amazon, Egyptian, and Asian 1998 faction overlay atlases only when those civilizations are present.
    for (const civ of ['amazon', 'egyptian', 'asian'] as const) {
      if (factionOverlayRequested.has(civ) || !state.players.some(p => p.civilization === civ)) continue
      factionOverlayRequested.add(civ)
      const probeKey = civ === 'amazon' ? 'amazon/soldier:bowman-2' : `building:${civ}/castle`
      if (!atlas.overlays?.some(ov => ov.frames.has(probeKey))) {
        void loadFactionOverlay(civ).then(ov => {
          if (!ov || !atlas) return
          if (!atlas.overlays) atlas.overlays = atlas.overlay ? [atlas.overlay] : []
          if (!atlas.overlays.includes(ov)) atlas.overlays.push(ov)
          clearTinted(); overlayIcons.clear(); frameIndexCache.clear(); groupCache.clear(); directGroupCache.clear()
        })
      }
    }
    const z = camera.zoom
    // Visible tile range for entity culling.
    const yMin = Math.max(0, Math.floor((-camera.y / z) / 9) - 2), yMax = Math.min(map.height - 1, Math.ceil(((height - camera.y) / z + 520) / 9) + 2)
    const columns = (y: number): [number, number] => {
      colRange[0] = Math.floor(((-camera.x) / z + y * 8) / 16) - 2
      colRange[1] = Math.ceil(((width - camera.x) / z + y * 8) / 16) + 2
      return colRange
    }
    const [x0Top, x1Top] = columns(yMin)
    const x0TopSaved = x0Top, x1TopSaved = x1Top
    const [x0Bot, x1Bot] = columns(yMax)
    const motionKey = options.reduceMotion || !options.motion ? '' : `${options.motion.previous.tick}:${Math.round(options.motion.fraction * 1000)}`
    const visInterval = Math.max(1, session.rules.visibility.interval)
    const visBucket = Math.floor((state.tick - 1) / visInterval)
    const staticBase = `${options.player}:${visBucket}:${state.navigation}:${options.revealAll ? 1 : 0}`
    // Pad the cached static tile band by a modest tile margin so continuous camera
    // panning reuses cached trees/stones/crops/borders for ~15–25 frames per rebuild
    // instead of rescanning the entire viewport on every pan step.
    let needStaticRepad = paddedStaticSession !== session || paddedStaticBase !== staticBase || paddedZoom !== z || paddedW !== width || paddedH !== height || yMin < paddedYMin || yMax > paddedYMax
    if (!needStaticRepad) {
      const [p0Top, p1Top] = paddedColumns(yMin)
      const [p0Bot, p1Bot] = paddedColumns(yMax)
      if (x0TopSaved < p0Top || x1TopSaved > p1Top || x0Bot < p0Bot || x1Bot > p1Bot) needStaticRepad = true
    }
    if (needStaticRepad) {
      const padY = z >= 0.75 ? 14 : 0
      paddedStaticSession = session
      paddedStaticBase = staticBase
      paddedCamX = camera.x
      paddedCamY = camera.y
      paddedZoom = z
      paddedW = width
      paddedH = height
      paddedXPad = z >= 0.75 ? 18 : 0
      paddedYMin = Math.max(0, yMin - padY)
      paddedYMax = Math.min(map.height - 1, yMax + padY)
      const [p0Top, p1Top] = paddedColumns(paddedYMin)
      const [p0Bot, p1Bot] = paddedColumns(paddedYMax)
      paddedStaticKey = `${staticBase}:${paddedYMin}:${paddedYMax}:${p0Top}:${p1Top}:${p0Bot}:${p1Bot}`
    }
    const staticSceneKey = paddedStaticKey
    const sceneKey = `${staticSceneKey}:${state.tick}:${state.nextId}:${options.reduceMotion ? 1 : 0}:${motionKey}`
    let items: ReturnType<typeof scene>
    if (cachedSceneSession === session && cachedSceneKey === sceneKey) {
      items = cachedSceneItems
    }
    else {
      items = scene(session, { player: options.player, revealAll: options.revealAll, rows: [paddedYMin, paddedYMax], columns: paddedColumns, motion: options.motion, reduceMotion: options.reduceMotion, staticCacheKey: staticSceneKey })
      cachedSceneSession = session
      cachedSceneKey = sceneKey
      cachedSceneItems = items
    }
    if (trackedSession !== (options.terrainSource ?? session)) {
      trackedSession = options.terrainSource ?? session
      cachedSceneSession = null
      cachedSceneKey = ''
      cachedSceneItems = []
      paddedStaticSession = null
      cachedBuildingScanSession = null
      cachedBuildingScanKey = ''
      cachedLevelingAndRally = { leveling: [], rallyBarracks: [] }
      trackedSites.clear()
      trackedLevelingSites.clear()
      lastSoldierHp.clear()
      lastSoldierRank.clear()
      lastSoldierPos.clear()
      lastBuildingHp.clear()
      lastCombatScanTick = -1
      lastEventRef = state.events.length ? state.events[state.events.length - 1]! : null
      pings.length = 0
      lastVfxTime = null
      vfx.clear()
      footTraffic = null
      activeFootFlags = null
      activeFootTiles.length = 0
      footTrafficTick = -1
      cachedPlaceKey = ''
      cachedPlaceSpots = []
      cachedPlaceYield = null
      waterFeatureIndex = null
      ambientFloraIndex = null
      coastalWreckIndex = null
    }
    marked = options.marked ?? null
    const dtVfx = lastVfxTime !== null ? Math.min(0.08, Math.max(0, (options.time - lastVfxTime) / 1000)) : 0
    lastVfxTime = options.time
    vfx.step(dtVfx)
    const shake = cameraShakeOffset(vfx.shake, options.time, options.reduceMotion)
    if (shake.x !== 0 || shake.y !== 0) { ctx!.save(); ctx!.translate(shake.x, shake.y) }
    frameTime = options.time * 1000
    frameReduceMotion = options.reduceMotion
    frameStatusOverlay = !!options.statusOverlay
    frameSelected = options.selected ?? null
    frameAtmosphere = options.atmosphere ?? 'daylight'
    frameColorblind = !!options.colorblind
    sessionTrails = state.trails
    // Emit crisp floating damage popups and live ship/siege impact VFX (only when simulation tick advances).
    if (dtVfx > 0 && !frameReduceMotion) {
      if (state.tick !== lastCombatScanTick) {
        lastCombatScanTick = state.tick
        const evs = state.events
        if (evs.length > 0 && evs[evs.length - 1] !== lastEventRef) {
          let start = evs.length
          if (lastEventRef !== null) {
            for (let ei = evs.length - 1; ei >= 0; ei--) {
              if (evs[ei] === lastEventRef) { start = ei + 1; break }
              if (ei === 0) start = Math.max(0, evs.length - 8)
            }
          }
          else {
            start = Math.max(0, evs.length - 4)
          }
          for (let ei = start; ei < evs.length; ei++) {
            const ev = evs[ei]!
            if (ev.tile === undefined || ev.tile < 0 || ev.tile >= map.width * map.height) continue
            if (ev.player !== options.player && viewer.visible[ev.tile] !== 1) continue
            if (
              ev.type === 'ship-sunk'
              || ev.type === 'siege-hit'
              || ev.type === 'ship-built'
              || ev.type === 'demolished'
              || ev.type === 'demolish'
              || ev.type === 'destroyed'
              || ev.type === 'building-destroyed'
              || ev.type === 'siege-destroyed-target'
              || ev.type === 'siege-lost'
              || ev.type === 'building-attacked'
              || ev.type === 'capture'
              || ev.type === 'territory'
            ) {
              const ex = ev.tile % map.width, ey = (ev.tile - ex) / map.width
              const evPos = toView(ex, ey, perceivedHeight(map, viewer, ev.tile))
              if (ev.type === 'ship-sunk') {
                ping({ x: ex, y: ey }, 'ship-sink')
                vfx.burst('splash', evPos.x, evPos.y, 18)
                vfx.burst('chip', evPos.x, evPos.y, 10)
                vfx.addShake(3.0)
              }
              else if (ev.type === 'siege-hit') {
                ping({ x: ex, y: ey }, 'siege-blast')
                vfx.burst('dust', evPos.x, evPos.y, 10)
                vfx.burst('spark', evPos.x, evPos.y, 6)
                vfx.addShake(2.2)
              }
              else if (ev.type === 'demolished' || ev.type === 'demolish') {
                ping({ x: ex, y: ey }, 'demolish')
                vfx.burst('dust', evPos.x, evPos.y, 14)
                vfx.burst('chip', evPos.x, evPos.y, 8)
                vfx.addShake(2.0)
              }
              else if (ev.type === 'destroyed' || ev.type === 'building-destroyed' || ev.type === 'siege-destroyed-target' || ev.type === 'siege-lost') {
                ping({ x: ex, y: ey }, 'demolish')
                ping({ x: ex, y: ey }, 'siege-blast')
                vfx.burst('dust', evPos.x, evPos.y, 14)
                vfx.burst('chip', evPos.x, evPos.y, 10)
                vfx.burst('ember', evPos.x, evPos.y, 8)
                vfx.addShake(2.8)
              }
              else if (ev.type === 'building-attacked') {
                ping({ x: ex, y: ey }, 'attack')
                vfx.burst('spark', evPos.x, evPos.y, 6)
              }
              else if (ev.type === 'capture') {
                ping({ x: ex, y: ey }, 'capture')
                vfx.burst('spark', evPos.x, evPos.y - 14, 16)
                vfx.addShake(1.8)
              }
              else if (ev.type === 'territory') {
                vfx.burst('spark', evPos.x, evPos.y - 4, 4)
              }
              else {
                vfx.burst('splash', evPos.x, evPos.y, 10)
              }
            }
          }
          lastEventRef = evs[evs.length - 1]!
        }
        // Detect structural fort repairs and emit golden hammer sparks + repair gleam
        for (const b of state.buildings.values()) {
          if (b.phase !== 'active' || b.health === undefined) continue
          const prevHp = lastBuildingHp.get(b.id)
          if (prevHp !== undefined && b.health > prevHp) {
            const bTile = b.y * map.width + b.x
            if (b.owner === options.player || viewer.visible[bTile] === 1) {
              const bv = toView(b.x, b.y, perceivedHeight(map, viewer, bTile))
              vfx.burst('spark', bv.x, bv.y - 16, 8)
              vfx.popup(bv.x, bv.y - 26, `+${b.health - prevHp}`, '#86efac', 1.05)
            }
          }
          lastBuildingHp.set(b.id, b.health)
        }
        for (const id of lastBuildingHp.keys()) {
          if (!state.buildings.has(id)) lastBuildingHp.delete(id)
        }
        seenSoldiers.clear()
        for (const s of state.settlers.values()) {
          if (!s.soldier || s.inside || s.aboard !== undefined) continue
          seenSoldiers.add(s.id)
          const tile = s.y * map.width + s.x
          const visibleToMe = s.owner === options.player || viewer.visible[tile] === 1
          const prev = lastSoldierHp.get(s.id)
          const cur = s.soldier.health
          const prevRank = lastSoldierRank.get(s.id)
          const curRank = s.soldier.rank
          if (visibleToMe) {
            const sv = toView(s.x, s.y, perceivedHeight(map, viewer, tile))
            lastSoldierPos.set(s.id, { vx: sv.x, vy: sv.y, owner: s.owner, dir: s.dir })
            if (prev !== undefined && cur < prev) {
              const dmgColor = frameColorblind
                ? (s.owner === options.player ? '#d55e00' : '#56b4e9')
                : (s.owner === options.player ? '#fca5a5' : '#fde047')
              vfx.popup(sv.x, sv.y - 18, `−${prev - cur}`, dmgColor, 1.1)
            }
            if (prevRank !== undefined && curRank > prevRank) {
              vfx.burst('spark', sv.x, sv.y - 12, 8)
              vfx.popup(sv.x, sv.y - 24, curRank >= 3 ? '★ Rank III' : '★ Rank II', '#fde047', 1.45)
            }
          }
          lastSoldierHp.set(s.id, cur)
          lastSoldierRank.set(s.id, curRank)
        }
        // Spawn rising player-tinted spirit ghosts & 4-civ death falls when tracked field soldiers fall in combat
        for (const [id, pos] of lastSoldierPos) {
          if (!seenSoldiers.has(id) && !state.settlers.has(id)) {
            const ghostColor = pos.owner === 1 ? '#fde68a' : pos.owner === 2 ? '#bae6fd' : pos.owner === 3 ? '#bbf7d0' : '#f5d0fe'
            const civ = state.players[pos.owner - 1]?.civilization ?? 'roman'
            vfx.spawnGhost(pos.vx, pos.vy, ghostColor, pos.owner, civ, pos.dir)
            lastSoldierPos.delete(id)
            lastSoldierHp.delete(id)
            lastSoldierRank.delete(id)
          }
        }
        if (lastSoldierHp.size > seenSoldiers.size + 24) {
          for (const id of lastSoldierHp.keys()) if (!seenSoldiers.has(id)) { lastSoldierHp.delete(id); lastSoldierRank.delete(id); lastSoldierPos.delete(id) }
        }
      }
      // Victory golden fireworks & Defeat drifting ash cinders when match concludes
      const outcome = state.mission?.outcome?.[String(options.player)]
      if ((outcome === 'won' || outcome === 'lost') && Math.random() < 0.08) {
        const fx = ((Math.random() * width * 0.7 + width * 0.15) - camera.x) / z
        const fy = ((Math.random() * height * 0.6 + height * 0.15) - camera.y) / z
        vfx.burst(outcome === 'won' ? 'spell-bless' : 'ember', fx, fy, outcome === 'won' ? 9 : 4)
      }
    }
    updateFootTraffic(session, options.player)
    drawLivingTerrain(session, options.player, yMin, yMax, columns)
    drawCoastalWrecks(session, options.player, yMin, yMax, columns)
    drawAmbientFlora(session, options.player, yMin, yMax, columns)
    // Refresh per-tick building overlay subsets once per tick/navigation (avoids scanning all buildings on every still/pan frame).
    const bScanKey = `${options.player}:${state.tick}:${state.navigation}:${state.nextId}`
    if (cachedBuildingScanSession !== session || cachedBuildingScanKey !== bScanKey) {
      cachedBuildingScanSession = session
      cachedBuildingScanKey = bScanKey
      const leveling: typeof cachedLevelingAndRally.leveling = []
      const rallyBarracks: typeof cachedLevelingAndRally.rallyBarracks = []
      for (const b of state.buildings.values()) {
        if (b.owner === options.player) {
          if (b.phase === 'leveling') {
            trackedLevelingSites.add(b.id)
            trackedSites.add(b.id)
            leveling.push(b)
          }
          else if (b.phase === 'building') {
            trackedSites.add(b.id)
            if (trackedLevelingSites.delete(b.id) && dtVfx > 0 && !frameReduceMotion) {
              const bv = toView(b.x, b.y, perceivedHeight(map, viewer, b.y * map.width + b.x))
              vfx.burst('dust', bv.x, bv.y, 8)
              vfx.popup(bv.x, bv.y - 24, 'Levelled!', '#93c5fd')
            }
          }
          else {
            if (trackedSites.delete(b.id) && dtVfx > 0) {
              trackedLevelingSites.delete(b.id)
              ping({ x: b.x, y: b.y })
              if (!frameReduceMotion) {
                const bv = toView(b.x, b.y, perceivedHeight(map, viewer, b.y * map.width + b.x))
                vfx.burst('spell-bless', bv.x, bv.y, 10)
                vfx.burst('chip', bv.x, bv.y - 6, 6)
                vfx.popup(bv.x, bv.y - 28, 'Built!', '#a7f3d0')
              }
            }
            if (b.type === 'barracks' && b.rally) rallyBarracks.push(b)
          }
        }
        else if (b.phase === 'leveling') {
          leveling.push(b)
        }
      }
      cachedLevelingAndRally = { leveling, rallyBarracks }
    }
    const drawSelectedOrLeveling = (b: typeof cachedLevelingAndRally.leveling[number]) => {
      const rule = session.context.building.get(b.type)!, selected = options.selected === b.id
      if (b.owner !== options.player && !rule.footprint.some(([dx, dy]) => viewer.visible[(b.y + dy) * map.width + b.x + dx])) return
      outlineFootprint(session, b.x, b.y, rule.footprint, selected ? '#f3dd94' : '#d9c48a', selected ? 0.28 : 0.16)
      if (selected) {
        const bp = toScreen(toView(b.x, b.y, perceivedHeight(map, viewer, b.y * map.width + b.x)))
        const ringHit = frameWithSource('vfx:select-ring', 0)
        if (ringHit?.frame.width) {
          const rf = ringHit.frame
          ctx!.globalAlpha = 0.72
          ctx!.drawImage(ringHit.image, rf.x, rf.y, rf.width, rf.height, bp.x + rf.offsetX * z, bp.y + rf.offsetY * z, rf.width * z, rf.height * z)
          ctx!.globalAlpha = 1
        }
        else {
          const rx = 22 * z, ry = 11 * z
          ctx!.strokeStyle = 'rgba(20, 14, 8, 0.72)'; ctx!.lineWidth = Math.max(2.5, 3.2 * z)
          ctx!.beginPath(); ctx!.ellipse(bp.x, bp.y + 2 * z, rx, ry, 0, 0, Math.PI * 2); ctx!.stroke()
          ctx!.strokeStyle = '#fce08b'; ctx!.lineWidth = Math.max(1.2, 1.6 * z)
          ctx!.beginPath(); ctx!.ellipse(bp.x, bp.y + 2 * z, rx, ry, 0, 0, Math.PI * 2); ctx!.stroke()
        }
      }
      if (selected && b.owner === options.player && hasWorkingArea(rules, rule.workflow)) {
        const focus = options.tool === `work-area:${b.id}` && options.cursor ? options.cursor : b.workArea
        ring(session, focus, rule.workflow.radius)
        const to = toScreen(toView(focus.x, focus.y, perceivedHeight(map, viewer, focus.y * map.width + focus.x)))
        // Crisp dashed isometric perimeter connecting the working-area stakes for instant visual legibility
        ctx!.save()
        ctx!.strokeStyle = 'rgba(245, 212, 120, 0.52)'
        ctx!.lineWidth = Math.max(1.1, 1.5 * z)
        ctx!.setLineDash([5 * z, 4 * z])
        ctx!.beginPath()
        ctx!.ellipse(to.x, to.y, rule.workflow.radius * 16 * z, rule.workflow.radius * 9 * z, 0, 0, Math.PI * 2)
        ctx!.stroke()
        ctx!.setLineDash([])
        const waHit = frameWithSource('vfx:workarea-mark', frameReduceMotion ? 0 : Math.floor((frameTime * 0.004) % 4))
        if (focus.x !== b.x || focus.y !== b.y) {
          const from = toScreen(toView(b.x, b.y, perceivedHeight(map, viewer, b.y * map.width + b.x)))
          ctx!.strokeStyle = 'rgba(245, 212, 120, 0.72)'
          ctx!.lineWidth = Math.max(1.2, 1.6 * z)
          ctx!.setLineDash([5 * z, 4 * z])
          ctx!.beginPath(); ctx!.moveTo(from.x, from.y); ctx!.lineTo(to.x, to.y); ctx!.stroke()
          ctx!.setLineDash([])
        }
        if (waHit?.frame.width) {
          const wf = waHit.frame
          ctx!.drawImage(waHit.image, wf.x, wf.y, wf.width, wf.height, to.x + wf.offsetX * z, to.y + wf.offsetY * z, wf.width * z, wf.height * z)
        }
        else {
          ctx!.fillStyle = '#fce08b'
          const pr = 3.5 * z
          ctx!.beginPath()
          ctx!.moveTo(to.x, to.y - pr); ctx!.lineTo(to.x + pr, to.y); ctx!.lineTo(to.x, to.y + pr); ctx!.lineTo(to.x - pr, to.y); ctx!.closePath()
          ctx!.fill()
        }
        ctx!.restore()
      }
    }
    let drewSelected = false
    for (let i = 0; i < cachedLevelingAndRally.leveling.length; i++) {
      const b = cachedLevelingAndRally.leveling[i]!
      if (options.selected === b.id) drewSelected = true
      drawSelectedOrLeveling(b)
    }
    if (options.selected && !drewSelected) {
      const selB = state.buildings.get(options.selected)
      if (selB) drawSelectedOrLeveling(selB)
    }
    const cullXMin = -140 * z, cullXMax = width + 140 * z, cullYMin = -180 * z, cullYMax = height + 180 * z
    const camXCur = camera.x, camYCur = camera.y
    for (let ii = 0; ii < items.length; ii++) {
      const item = items[ii]!
      const sx = camXCur + item.view.x * z, sy = camYCur + item.view.y * z
      if (sx < cullXMin || sx > cullXMax || sy < cullYMin || sy > cullYMax) continue
      paint(item, options.player)
      // Emit subtle ambient living-world particles only while simulation time is advancing
      if (dtVfx > 0 && !frameReduceMotion && Math.random() < 0.065) {
        if (item.kind === 'building' && item.working && FORGE_BUILDINGS.has(buildingSlugOf(item.sprite))) {
          vfx.burst('ember', item.view.x, item.view.y, 1)
        }
        else if (item.kind === 'site' && item.working) {
          if (item.phase === 'building') {
            vfx.burst('chip', item.view.x, item.view.y - 6, 2)
            vfx.burst('spark', item.view.x, item.view.y - 10, 1)
          }
          else {
            vfx.burst('dust', item.view.x, item.view.y, 2)
          }
        }
        else if (item.kind === 'settler' && item.workProgress !== undefined && item.profession === 'builder') {
          vfx.burst('spark', item.view.x, item.view.y - 8, 2)
          vfx.burst('chip', item.view.x, item.view.y - 6, 1)
        }
        else if (item.kind === 'settler' && item.workProgress !== undefined && item.profession === 'digger') {
          vfx.burst('dust', item.view.x, item.view.y, 2)
        }
        else if (item.kind === 'ship') {
          vfx.burst('wake', item.view.x, item.view.y, 1)
        }
        else if (item.kind === 'settler' && item.progress !== undefined && item.progress > 0.45 && item.progress < 0.62) {
          vfx.burst('spark', item.view.x, item.view.y, 2)
        }
      }
    }
    if (dtVfx > 0 && !frameReduceMotion && quality !== 'battery' && options.atmosphere === 'rain' && Math.random() < 0.45) {
      const rx = ((Math.random() * width) - camera.x) / z
      const ry = ((Math.random() * height) - camera.y) / z
      vfx.burst('splash', rx, ry, 1)
    }
    drawParticles()
    drawPopups()
    drawSupplyChainArcs(session, options.player, options.selected ?? null)
    const overlayProj = scratchOverlayProj
    overlayProj.toScreen = toScreen
    overlayProj.zoom = camera.zoom
    overlayProj.frameTime = frameTime
    overlayProj.reduceMotion = frameReduceMotion
    overlayProj.width = width
    overlayProj.height = height
    overlayProj.camX = camera.x
    overlayProj.camY = camera.y
    overlayProj.yMin = yMin
    overlayProj.yMax = yMax
    overlayProj.columns = columns
    overlayProj.hasAtlasSprites = !!atlas
    const activePlacement = options.cursor && options.tool && session.context.building.has(options.tool)
      ? getCachedPlacement(session, options.player, options.tool, options.cursor)
      : null
    drawPatrolWaypointOverlay(ctx!, session, options.player, options.marked, overlayProj)
    if (state.eyes?.length) drawMagicEyeOverlay(ctx!, session, options.player, overlayProj)
    drawLevellingEffortDots(ctx!, session, options.player, options.tool, options.cursor, overlayProj, 4, activePlacement?.spots)
    drawPlacementWorkingAreaRing(ctx!, session, options.player, options.tool, options.cursor, overlayProj, activePlacement?.yieldInfo)
    if (quality !== 'battery') {
      drawLivingWorldEffects(ctx!, session, options.player, overlayProj, options.soldierGroups)
      if (quality === 'high' && z >= 0.65) drawAmbientWildlife(ctx!, session, options.player, overlayProj)
    }
    if (z >= 0.65) drawGrowthAndWorldDetails(ctx!, session, options.player, overlayProj)
    if (options.selected) {
      drawBottleneckTraceOverlay(ctx!, session, options.player, options.selected, overlayProj)
      drawSelectedMineVeinsOverlay(ctx!, session, options.player, options.selected, overlayProj)
    }
    if (options.logisticsHeatmap) drawLogisticsHeatmapOverlay(ctx!, session, options.player, overlayProj)
    // Draw per-barracks persisted rally flags and selected Marketplace/Harbor route ribbons (using per-tick cached list)
    for (let i = 0; i < cachedLevelingAndRally.rallyBarracks.length; i++) {
      const b = cachedLevelingAndRally.rallyBarracks[i]!
      if (b.rally) {
        const rt = b.rally.y * map.width + b.rally.x
        if (rt >= 0 && rt < map.width * map.height) {
          const bEl = perceivedHeight(map, viewer, b.y * map.width + b.x)
          const rEl = perceivedHeight(map, viewer, rt)
          const fromX = camera.x + (b.x * 16 - b.y * 8) * z, fromY = camera.y + (b.y * 9 - bEl * 2) * z
          const rvX = b.rally.x * 16 - b.rally.y * 8, rvY = b.rally.y * 9 - rEl * 2
          const toX = camera.x + rvX * z, toY = camera.y + rvY * z
          ctx!.save()
          ctx!.strokeStyle = options.selected === b.id ? 'rgba(250, 218, 122, 0.85)' : 'rgba(245, 212, 118, 0.42)'
          ctx!.lineWidth = Math.max(1.1, 1.5 * z)
          ctx!.setLineDash([5 * z, 4 * z])
          ctx!.beginPath(); ctx!.moveTo(fromX, fromY); ctx!.lineTo(toX, toY); ctx!.stroke()
          ctx!.setLineDash([])
          if (!drawPlayerFlag('vfx:flag-door', rvX, rvY, b.owner, b.id)) {
            ctx!.strokeStyle = '#f5d476'; ctx!.lineWidth = Math.max(1.4, 1.8 * z)
            ctx!.beginPath(); ctx!.moveTo(toX, toY); ctx!.lineTo(toX, toY - 20 * z); ctx!.stroke()
            const wave = frameReduceMotion ? 0 : Math.sin(frameTime * 0.007 + b.id) * 1.8 * z
            ctx!.fillStyle = '#eab308'
            ctx!.beginPath()
            ctx!.moveTo(toX, toY - 20 * z)
            ctx!.lineTo(toX + 12 * z, toY - 16 * z + wave)
            ctx!.lineTo(toX, toY - 12 * z)
            ctx!.closePath()
            ctx!.fill()
          }
          ctx!.restore()
        }
      }
    }
    if (options.selected) {
      const b = state.buildings.get(options.selected)
      if (b && b.owner === options.player && b.phase === 'active' && b.tradeRoute) {
        const tr = b.tradeRoute
        const mapLimit = map.width * map.height
        const wps = tr.waypoints
        let hasNode = tr.target >= 0 && tr.target < mapLimit
        if (!hasNode && wps) {
          for (let wi = 0; wi < wps.length; wi++) if (wps[wi]! >= 0 && wps[wi]! < mapLimit) { hasNode = true; break }
        }
        if (hasNode) {
          const bEl = perceivedHeight(map, viewer, b.y * map.width + b.x)
          let curX = camera.x + (b.x * 16 - b.y * 8) * z, curY = camera.y + (b.y * 9 - bEl * 2) * z
          ctx!.save()
          ctx!.strokeStyle = tr.paused ? 'rgba(203, 213, 225, 0.55)' : 'rgba(94, 234, 212, 0.82)'
          ctx!.lineWidth = Math.max(1.4, 1.8 * z)
          ctx!.setLineDash([6 * z, 4 * z])
          ctx!.beginPath()
          ctx!.moveTo(curX, curY)
          if (wps) {
            for (let wi = 0; wi < wps.length; wi++) {
              const nt = wps[wi]!
              if (nt < 0 || nt >= mapLimit) continue
              const nx = nt % map.width, ny = (nt - nx) / map.width
              const nEl = perceivedHeight(map, viewer, nt)
              curX = camera.x + (nx * 16 - ny * 8) * z; curY = camera.y + (ny * 9 - nEl * 2) * z
              ctx!.lineTo(curX, curY)
            }
          }
          if (tr.target >= 0 && tr.target < mapLimit) {
            const tx = tr.target % map.width, ty = (tr.target - tx) / map.width
            const tEl = perceivedHeight(map, viewer, tr.target)
            curX = camera.x + (tx * 16 - ty * 8) * z; curY = camera.y + (ty * 9 - tEl * 2) * z
            ctx!.lineTo(curX, curY)
          }
          ctx!.stroke()
          ctx!.setLineDash([])
          ctx!.fillStyle = tr.paused ? '#cbd5e1' : '#5eead4'
          ctx!.beginPath(); ctx!.arc(curX, curY, 4 * z, 0, Math.PI * 2); ctx!.fill()
          ctx!.restore()
        }
      }
    }
    if (options.rallyPoint) {
      const rp = options.rallyPoint
      const rt = rp.y * map.width + rp.x
      if (rt >= 0 && rt < map.width * map.height) {
        const to = toScreen(toView(rp.x, rp.y, perceivedHeight(map, viewer, rt)))
        ctx!.save()
        // Dotted line from player's active barracks to the rally flag
        for (const b of state.buildings.values()) {
          if (b.owner !== options.player || b.phase !== 'active' || b.type !== 'barracks') continue
          const from = toScreen(toView(b.x, b.y, perceivedHeight(map, viewer, b.y * map.width + b.x)))
          ctx!.strokeStyle = 'rgba(245, 212, 118, 0.72)'
          ctx!.lineWidth = Math.max(1.2, 1.6 * z)
          ctx!.setLineDash([5 * z, 4 * z])
          ctx!.beginPath(); ctx!.moveTo(from.x, from.y); ctx!.lineTo(to.x, to.y); ctx!.stroke()
          ctx!.setLineDash([])
        }
        // Golden fluttering rally banner (prefer authentic 1998 waving player flag)
        const rpView = toView(rp.x, rp.y, perceivedHeight(map, viewer, rt))
        if (!drawPlayerFlag('vfx:flag-door', rpView.x, rpView.y, options.player, 1)) {
          ctx!.strokeStyle = '#f5d476'; ctx!.lineWidth = Math.max(1.5, 2 * z)
          ctx!.beginPath(); ctx!.moveTo(to.x, to.y); ctx!.lineTo(to.x, to.y - 22 * z); ctx!.stroke()
          const wave = frameReduceMotion ? 0 : Math.sin(frameTime * 0.008) * 2 * z
          ctx!.fillStyle = '#eab308'
          ctx!.beginPath()
          ctx!.moveTo(to.x, to.y - 22 * z)
          ctx!.lineTo(to.x + 13 * z, to.y - 18 * z + wave)
          ctx!.lineTo(to.x, to.y - 13 * z)
          ctx!.closePath()
          ctx!.fill()
        }
        ctx!.restore()
      }
    }
    drawTorchlight(session, options.player, options.atmosphere ?? 'daylight')
    drawAmbientBirds(session, options.player)
    drawAtmosphere(options.atmosphere ?? 'daylight')
    if (options.band) {
      const { x0, y0, x1, y1 } = options.band
      ctx!.strokeStyle = '#f2df9c'; ctx!.lineWidth = 1; ctx!.fillStyle = '#f2df9c18'
      ctx!.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); ctx!.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0))
    }
    drawPings(session, dtVfx)
    if (options.tutorialBeacon) {
      const tb = options.tutorialBeacon
      const ti = tb.y * map.width + tb.x
      if (ti >= 0 && ti < map.width * map.height) {
        const pt = toScreen(toView(tb.x, tb.y, perceivedHeight(map, viewer, ti)))
        const pulse = frameReduceMotion ? 0.5 : (0.5 + 0.5 * Math.sin(frameTime * 0.006))
        ctx!.save()
        ctx!.strokeStyle = rgbaAt(LUT_TUTORIAL_GOLD, 0.55 + 0.4 * pulse)
        ctx!.lineWidth = Math.max(1.8, 2.2 * z)
        ctx!.beginPath()
        ctx!.ellipse(pt.x, pt.y, (16 + pulse * 6) * z, (8.5 + pulse * 3) * z, 0, 0, Math.PI * 2)
        ctx!.stroke()
        const bob = frameReduceMotion ? 0 : Math.sin(frameTime * 0.008) * 3.5 * z
        const ay = pt.y - 24 * z + bob
        ctx!.fillStyle = '#fde047'
        ctx!.strokeStyle = '#451a03'
        ctx!.lineWidth = 1.4
        ctx!.beginPath()
        ctx!.moveTo(pt.x, ay + 8 * z)
        ctx!.lineTo(pt.x - 5.5 * z, ay)
        ctx!.lineTo(pt.x + 5.5 * z, ay)
        ctx!.closePath()
        ctx!.fill()
        ctx!.stroke()
        ctx!.restore()
      }
    }
    if (shake.x !== 0 || shake.y !== 0) ctx!.restore()

    if (rules.pioneerSites && !options.tool) {
      for (const s of state.settlers.values()) {
        if (s.owner === options.player && s.plot) showPlot(session, options.player, s.plot.building, s.plot)
      }
    }
    if (options.cursor) {
      const c = options.cursor
      if (options.tool?.startsWith('plot:')) {
        showPlot(session, options.player, options.tool.split(':')[2]!, c)
      }
      else if (options.tool && session.context.building.has(options.tool)) {
        const rule = session.context.building.get(options.tool)!, allowed = options.placement === null
        // Classic Settlers III buildable-spot markers around the cursor (cached per cursor/nav/tick).
        const spots = activePlacement?.spots ?? []
        drawPlacementSpotGrid(ctx!, session, options.player, c, spots, camera.x, camera.y, z, lookupDirect('vfx:construct-mark'))
        if (hasWorkingArea(rules, rule.workflow)) ring(session, c, rule.workflow.radius)
        outlineFootprint(session, c.x, c.y, rule.footprint, allowed ? '#98e6a0' : '#e4765a', 0.34)
        // Highlight the building's entrance door tile so players see where carriers will deliver materials.
        if (rule.door) outlinePoint(session, c.x + rule.door[0], c.y + rule.door[1], allowed ? '#ffdf78' : '#f09b7d', 0.42)
        if (!allowed && spots.length) {
          drawPlacementSnapTether(ctx!, session, options.player, c, spots, camera.x, camera.y, z, frameTime, frameReduceMotion)
        }
        if (allowed) {
          const key = buildingArt('building', viewer.civilization, options.tool)
          const view = toView(c.x, c.y, perceivedHeight(map, viewer, c.y * map.width + c.x))
          const ghost = frameWithSource(key, 0)
          if (ghost) drawFrame(ghost.frame, view, 0.58, 1, ghost.image)
          else paintLocalArt(key, 0, options.player, camera.x + view.x * z, camera.y + view.y * z, 1, 0.58)
        }
        drawPlacementYieldBadge(ctx!, session, options.player, c, activePlacement?.yieldInfo ?? null, toScreen)
      }
      else {
        if (options.tool?.startsWith('spell:')) {
          const [, spell, id] = options.tool.split(':')
          const rule = spell ? rendererSpellOf(rules, spell) : undefined
          const priest = state.settlers.get(Number(id))
          if (rule && priest?.owner === options.player && spell !== 'disperse-fog') {
            const source = spell === 'banning-foes' || spell === 'send-goods' ? priest : c
            ring(session, source, rule.radius)
          }
        }
        outlinePoint(session, c.x, c.y, '#f2df9c', 0.25)
      }
      if (options.precise) {
        const { x, y } = toScreen(toView(c.x, c.y, perceivedHeight(map, viewer, c.y * map.width + c.x)))
        ctx!.save()
        ctx!.beginPath()
        ctx!.arc(x, y, Math.max(11, 9 * z), 0, Math.PI * 2)
        ctx!.strokeStyle = '#11241e'; ctx!.lineWidth = 5; ctx!.stroke()
        ctx!.strokeStyle = options.placement ? '#ff9876' : '#ffea98'
        ctx!.lineWidth = 2; ctx!.stroke()
        ctx!.fillStyle = ctx!.strokeStyle
        ctx!.beginPath(); ctx!.arc(x, y, 2.5, 0, Math.PI * 2); ctx!.fill()
        ctx!.restore()
      }
    }
  }

  let marked: ReadonlySet<number> | null = null, frameTime = 0, frameReduceMotion = false, frameStatusOverlay = false, frameSelected: number | null = null, frameAtmosphere: AtmosphereMode = 'daylight', frameColorblind = false
  function posedIndex(item: PaintItem, resolvedKey?: string): number {
    const spriteKey = resolvedKey ?? (item.kind === 'settler' || item.kind === 'shadow'
      ? resolveSettlerSpriteKey(item)
      : item.sprite)
    const len = resolveGroup(spriteKey)?.frames.length ?? 6
    if (spriteKey.endsWith(':idle-kick') || spriteKey.endsWith(':idle-sigh')) {
      return Math.floor(frameTime * 0.008 + (item.entity ?? 0) * 3) % len
    }
    if (spriteKey.endsWith(':work')) {
      const wp = item.workProgress ?? (frameReduceMotion ? 0 : ((frameTime * 0.0012 + (item.entity ?? 0) * 0.19) % 1))
      if (len === 72) {
        const dir = Math.floor(item.frame / 12) % 6
        return dir * 12 + Math.min(11, Math.floor(wp * 12))
      }
      if (len === 48) {
        const dir4 = Math.floor(item.frame / 18) % 4
        return dir4 * 12 + Math.min(11, Math.floor(wp * 12))
      }
      if (len === 54) {
        const half = item.frame >= 36 ? 27 : 0
        return half + Math.min(26, Math.floor(wp * 27))
      }
      return Math.floor(wp * len) % len
    }
    const per = Math.max(1, Math.floor(len / 6))
    if (item.progress !== undefined) return item.frame * per + Math.min(per - 1, Math.floor(item.progress * per))
    // Authentic Settlers III idle villager fidget: resting settlers occasionally turn to glance around.
    if (!frameReduceMotion && frameTime > 0 && item.action === 'idle' && (item.kind === 'settler' || item.kind === 'shadow') && per === 12 && item.entity !== undefined) {
      const bucket = Math.floor((frameTime * 0.00022) + item.entity * 0.37)
      const mod = ((bucket * 2654435761) >>> 28)
      if (mod === 0) return ((item.frame + 12) % 72)
      if (mod === 1) return ((item.frame + 60) % 72)
    }
    return item.frame
  }
  // Rows below the canvas are projected in case their land is high enough to
  // reach it. Most are not, and nothing drawn at an anchor extends this far.
  const REACH = 320
  function paint(item: PaintItem, player: number): void {
    const z = camera.zoom
    const kind = item.kind
    const baseReach = (kind === 'border' || kind === 'pile' || kind === 'sign') ? 40 : (kind === 'settler' || kind === 'shadow') ? 80 : REACH
    const reach = baseReach * (z > 1 ? z : 1), anchorX = camera.x + item.view.x * z, anchorY = camera.y + item.view.y * z
    if (anchorX < -reach || anchorX > width + reach || anchorY < -reach || anchorY > height + reach) return
    switch (kind) {
      case 'border': {
        if (borderBodyCache === undefined) {
          const hit = frameWithSource(item.sprite, item.frame)
          borderBodyCache = hit ? { frame: hit.frame, image: hit.image } : null
          const mHit = borderBodyCache?.frame.torso ? frameByNumber(borderBodyCache.frame.torso, borderBodyCache.frame.frame) : null
          borderMaskCache = mHit ? { frame: mHit.frame, image: mHit.image } : null
        }
        if (!borderBodyCache) return
        if (borderMaskCache) {
          const slot = playerSlots[item.owner - 1]!
          let comp = borderTintedCache[slot]
          if (comp === undefined || (comp !== null && comp.canvas.width === 0)) {
            const tintedMask = clothing(borderMaskCache.frame, slot, borderMaskCache.image)
            const bf = borderBodyCache.frame, mf = borderMaskCache.frame
            if (tintedMask) {
              const ox = Math.min(bf.offsetX, mf.offsetX)
              const oy = Math.min(bf.offsetY, mf.offsetY)
              const w = Math.max(bf.offsetX + bf.width, mf.offsetX + mf.width) - ox
              const h = Math.max(bf.offsetY + bf.height, mf.offsetY + mf.height) - oy
              const c = canvas.ownerDocument.createElement('canvas')
              c.width = w; c.height = h
              const cc = c.getContext('2d')!
              cc.drawImage(tintedMask, mf.offsetX - ox, mf.offsetY - oy)
              cc.drawImage(borderBodyCache.image, bf.x, bf.y, bf.width, bf.height, bf.offsetX - ox, bf.offsetY - oy, bf.width, bf.height)
              comp = { canvas: c, ox, oy, w, h }
            }
            else {
              comp = null
            }
            borderTintedCache[slot] = comp
          }
          if (comp) {
            const bx = camera.x + (item.view.x + comp.ox) * z, by = camera.y + (item.view.y + comp.oy) * z
            if (bx <= width + 1 && by <= height + 1 && bx + comp.w * z >= -1 && by + comp.h * z >= -1) {
              if (z >= 0.72) {
                if (borderShadowSprite === undefined) {
                  try {
                    const sc = canvas.ownerDocument.createElement('canvas')
                    sc.width = 16; sc.height = 8
                    const sg = sc.getContext('2d')
                    if (sg) {
                      sg.fillStyle = 'rgba(12, 10, 8, 0.32)'
                      sg.beginPath(); sg.ellipse(8, 4, 6.5, 3.1, 0, 0, Math.PI * 2); sg.fill()
                      borderShadowSprite = sc
                    }
                    else borderShadowSprite = null
                  }
                  catch { borderShadowSprite = null }
                }
                const sx = camera.x + item.view.x * z, sy = camera.y + item.view.y * z
                if (borderShadowSprite) {
                  ctx!.drawImage(borderShadowSprite, sx - 3.6 * z, sy - 1.6 * z, 10.4 * z, 5.2 * z)
                }
                else {
                  ctx!.fillStyle = 'rgba(12, 10, 8, 0.32)'
                  ctx!.beginPath(); ctx!.ellipse(sx + 1.5 * z, sy + 1 * z, 4.2 * z, 2 * z, 0, 0, Math.PI * 2); ctx!.fill()
                }
              }
              ctx!.drawImage(comp.canvas, bx, by, comp.w * z, comp.h * z)
            }
            return
          }
        }
        drawFrame(borderBodyCache.frame, item.view, 1, 1, borderBodyCache.image)
        return
      }
      case 'tree': {
        // Authentic 1998 0x5982 cast shadow under every tree (DAT 01 seqs 1,2,4,7,8,16,17).
        const shHit = frameWithSource(`shadow:${item.sprite}`, 0)
        if (shHit?.frame.width) drawFrame(shHit.frame, item.view, 1, 1, shHit.image)
        const chop = item.chopProgress
        const speciesIdx = item.sprite.startsWith('tree-') ? Number(item.sprite.slice(5)) : 0
        if (chop !== undefined && chop > 0 && !frameReduceMotion) {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          // Authentic 1998 tree-felling sequences (DAT 01:3, 6, 9, 18 frames 0..3: falling trunk).
          const changeIdx = TREE_CHANGE_SPECIES[speciesIdx] ?? 0
          const changeGroup = lookupDirect(`tree-change-${changeIdx}`)
          if (changeGroup && changeGroup.frames.length >= 4) {
            const idx = Math.min(3, Math.floor(chop * 4))
            drawFrame(changeGroup.frames[idx]!, item.view, 1, 1, changeGroup.image)
          }
          else {
            const hit = frameWithSource(item.sprite, item.frame)
            ctx!.save()
            ctx!.fillStyle = '#5a3a1e'
            ctx!.beginPath(); ctx!.ellipse(px, py - 1 * z, 4.2 * z, 2.2 * z, 0, 0, Math.PI * 2); ctx!.fill()
            ctx!.fillStyle = '#d8b074'
            ctx!.beginPath(); ctx!.ellipse(px, py - 2 * z, 3.2 * z, 1.5 * z, 0, 0, Math.PI * 2); ctx!.fill()

            if (hit) {
              const falling = chop >= 0.72
              const fallT = falling ? Math.min(1, (chop - 0.72) / 0.28) : 0
              const chopBeat = Math.sin(chop * Math.PI * 16)
              const angle = falling ? (fallT * fallT * 1.48) : (chopBeat * 0.065 * (1 + chop))
              const alpha = falling ? Math.max(0.12, 1 - fallT * 0.85) : 1
              ctx!.translate(px, py)
              ctx!.rotate(angle)
              ctx!.globalAlpha = alpha
              ctx!.drawImage(
                hit.image,
                hit.frame.x, hit.frame.y, hit.frame.width, hit.frame.height,
                hit.frame.offsetX * z, hit.frame.offsetY * z,
                hit.frame.width * z, hit.frame.height * z,
              )
            }
            ctx!.restore()
          }

          // Flying golden woodchips on axe impact and falling green leaf burst as trunk topples
          if (chop < 0.74) {
            const burst = (chop * 8) % 1
            if (burst < 0.45) {
              const t = burst / 0.45
              ctx!.fillStyle = rgbaAt(LUT_WOODCHIP, 0.95 * (1 - t))
              for (let c = 0; c < 4; c++) {
                const dir = c % 2 === 0 ? 1 : -1
                const cx = px + dir * (3 + t * (8 + c * 2.5)) * z
                const cy = py - (8 + Math.sin(t * Math.PI) * 9 - c * 1.4) * z
                ctx!.fillRect(cx, cy, 2.2 * z, 1.6 * z)
              }
            }
          }
          else {
            const ft = Math.min(1, (chop - 0.74) / 0.26)
            ctx!.fillStyle = rgbaAt(LUT_FALL_LEAF, 0.8 * (1 - ft))
            for (let l = 0; l < 5; l++) {
              const lx = px + (8 + ft * 24 + l * 4) * z
              const ly = py - (18 * (1 - ft) + Math.sin(ft * 6 + l) * 4) * z
              ctx!.beginPath(); ctx!.arc(lx, ly, 2 * z, 0, Math.PI * 2); ctx!.fill()
            }
            if (ft > 0.65) {
              const dust = (ft - 0.65) / 0.35
              ctx!.fillStyle = rgbaAt(LUT_FALL_DUST, 0.45 * (1 - dust))
              ctx!.beginPath(); ctx!.ellipse(px + 20 * z, py + 1 * z, (6 + dust * 10) * z, (2.5 + dust * 4) * z, 0, 0, Math.PI * 2); ctx!.fill()
            }
          }
          return
        }
        // Authentic 1998 17-frame standing tree wind-sway loop (DAT 01:1,2,4,7,8,16,17) when in motion.
        if (!frameReduceMotion && z >= 0.55 && item.sprite.startsWith('tree-')) {
          const swayGroup = lookupDirect(`tree-fall-${speciesIdx}`)
          if (swayGroup && swayGroup.frames.length > 1) {
            const swayIdx = (Math.floor(frameTime * 0.0085) + (item.tile ?? 0) * 167) % swayGroup.frames.length
            drawFrame(swayGroup.frames[swayIdx]!, item.view, 1, 1, swayGroup.image)
            return
          }
        }
        sprite(item.sprite, item.view, item.frame)
        return
      }
      case 'sapling': {
        // Authentic 1998 3-stage sapling growth: tiny sprout (DAT 01:22) -> small tree (frame 12) -> medium tree (frame 11).
        const g = item.growth ?? 0
        if (g >= 0.35) {
          const changeGroup = lookupDirect('tree-change-0')
          if (changeGroup && changeGroup.frames.length >= 13) {
            drawFrame(changeGroup.frames[g >= 0.7 ? 11 : 12]!, item.view, 1, 1, changeGroup.image)
            return
          }
        }
        const group = resolveGroup(item.sprite)
        if (group?.frames.length) drawFrame(group.frames[Math.floor(g * group.frames.length) % group.frames.length]!, item.view, 1, 1, group.image)
        return
      }
      case 'shadow': {
        const spriteKey = resolveSettlerSpriteKey(item)
        const bodyHit = frameWithSource(spriteKey, posedIndex(item, spriteKey)), shadowHit = bodyHit?.frame.shadow ? frameByNumber(bodyHit.frame.shadow, bodyHit.frame.frame) : null
        if (shadowHit?.frame.width && shadowHit.frame.height) {
          const sf = shadowHit.frame
          const sx = camera.x + (item.view.x + sf.offsetX) * z, sy = camera.y + (item.view.y + sf.offsetY) * z
          const sw = sf.width * z, sh = sf.height * z
          if (sx <= width + 1 && sy <= height + 1 && sx + sw >= -1 && sy + sh >= -1) {
            ctx!.drawImage(shadowHit.image, sf.x, sf.y, sf.width, sf.height, sx, sy, sw, sh)
          }
        }
        return
      }
      case 'building': {
        const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
        const group = lookupDirect(item.sprite)
        const bSlug = buildingSlugOf(item.sprite)
        if (group?.frames.length) {
          // Authentic 1998 0x5982 cast shadow under every completed building.
          const bShadow = frameWithSource(`shadow:${item.sprite}`, 0)
          if (bShadow?.frame.width) drawFrame(bShadow.frame, item.view, 1, 1, bShadow.image)
          // Active working windmills swap static building:mill for the animated 1998 rotating-sail sequence (no double blades).
          let drewAnimatedMill = false
          if ((bSlug === 'mill' || bSlug === 'windmill') && item.working && !frameReduceMotion && !item.suspended) {
            const millKey = item.sprite.includes('amazon/') ? 'vfx:mill-amazon' : item.sprite.includes('egyptian/') ? 'vfx:mill-egyptian' : item.sprite.includes('asian/') ? 'vfx:mill-asian' : 'vfx:mill-roman'
            const millSeed = (item.entity ?? 1) * 0.73
            const millHit = frameWithSource(millKey, Math.floor((frameTime * 0.008 + millSeed * 3) % 12)) ?? frameWithSource('vfx:mill-roman', Math.floor((frameTime * 0.008 + millSeed * 3) % 12))
            if (millHit?.frame.width) {
              drawFrame(millHit.frame, item.view, 1, 1, millHit.image)
              drewAnimatedMill = true
            }
          }
          if (!drewAnimatedMill) drawFrame(group.frames[0]!, item.view, 1, 1, group.image)
          // Authentic 1998 faction temple offering bowl (DAT 13:46 / 23:47 / 33:49 / 43:49) layered inside the colonnade behind frames[1..].
          if ((bSlug === 'small-temple' || bSlug === 'big-temple' || bSlug === 'large-temple') && z >= 0.45) {
            const templeCiv = item.sprite.includes('amazon/') ? 'amazon' : item.sprite.includes('egyptian/') ? 'egyptian' : item.sprite.includes('asian/') ? 'asian' : 'roman'
            const bowlIdx = item.working && !frameReduceMotion
              ? Math.floor((frameTime * 0.007 + (item.entity ?? 1) * 0.71) % 9)
              : 0
            const bowlHit = frameWithSource(`vfx:brazier-${templeCiv}`, bowlIdx) ?? frameWithSource('vfx:brazier-roman', bowlIdx)
            if (bowlHit?.frame.width) {
              drawFrame(bowlHit.frame, item.view, 1, 1, bowlHit.image)
            }
          }
          // Authentic 1998 stored goods piles: for 6-layer Storage areas, depth-interleave back/front bays between pillars.
          const interleavedStorage = bSlug === 'storage' && group.frames.length >= 6 && !!item.storedGoods?.length && z >= 0.45
          if (interleavedStorage) {
            drawFrame(group.frames[1]!, item.view, 1, 1, group.image)
            for (let si = 0; si < item.storedGoods!.length && si < 3; si++) {
              const bay = item.storedGoods![si]!, [ox, oy] = STORAGE_BAY_SLOTS[si]!
              const sHit = frameWithSource(`stack:${bay.good}`, Math.max(0, Math.min(7, bay.amount - 1)))
              if (!sHit?.frame.width) continue
              scratchView.x = item.view.x + ox; scratchView.y = item.view.y + oy
              drawFrame(sHit.frame, scratchView, 1, 1, sHit.image)
            }
            drawFrame(group.frames[2]!, item.view, 1, 1, group.image)
            for (let si = 3; si < item.storedGoods!.length && si < STORAGE_BAY_SLOTS.length; si++) {
              const bay = item.storedGoods![si]!, [ox, oy] = STORAGE_BAY_SLOTS[si]!
              const sHit = frameWithSource(`stack:${bay.good}`, Math.max(0, Math.min(7, bay.amount - 1)))
              if (!sHit?.frame.width) continue
              scratchView.x = item.view.x + ox; scratchView.y = item.view.y + oy
              drawFrame(sHit.frame, scratchView, 1, 1, sHit.image)
            }
          }
          else if (item.storedGoods?.length && z >= 0.45) {
            for (let si = 0; si < item.storedGoods.length && si < STORAGE_BAY_SLOTS.length; si++) {
              const bay = item.storedGoods[si]!
              const [ox, oy] = STORAGE_BAY_SLOTS[si]!
              const sHit = frameWithSource(`stack:${bay.good}`, Math.max(0, Math.min(7, bay.amount - 1)))
              if (!sHit?.frame.width) continue
              scratchView.x = item.view.x + ox
              scratchView.y = item.view.y + oy
              drawFrame(sHit.frame, scratchView, 1, 1, sHit.image)
            }
          }
          // Authentic 1998 garrisoned melee infantry peeking out of military tower & castle windows (GARRISON_LEFT/RIGHT).
          if (item.windowInfantry?.length && z >= 0.45) {
            const wSlots = fortWindowSlotsFor(item.sprite, bSlug)
            if (wSlots) {
              const pSlot = item.owner > 0 ? playerSlots[item.owner - 1] : undefined
              for (let wi = 0; wi < item.windowInfantry.length && wi < wSlots.length; wi++) {
                const inf = item.windowInfantry[wi]!
                const [ox, oy, looksRight] = wSlots[wi]!
                const baseKey = inf.civ === 'amazon' ? 'vfx:death-amazon' : inf.civ === 'egyptian' ? 'vfx:death-egyptian' : inf.civ === 'asian' ? 'vfx:death-asian' : 'vfx:death-roman'
                const wHit = frameWithSource(`${baseKey}-${inf.variant}`, looksRight ? 1 : 0) ?? frameWithSource(baseKey, looksRight ? 1 : 0)
                if (!wHit?.frame.width) continue
                scratchView.x = item.view.x + ox; scratchView.y = item.view.y + oy
                const wMask = wHit.frame.torso && pSlot !== undefined ? frameByNumber(wHit.frame.torso, wHit.frame.frame) : null
                if (wMask && pSlot !== undefined) {
                  const comp = composedPlayerSprite(wHit.frame, wHit.image, wMask.frame, wMask.image, pSlot)
                  if (comp) {
                    const dx = camera.x + (scratchView.x + comp.ox) * z, dy = camera.y + (scratchView.y + comp.oy) * z
                    const dw = comp.w * z, dh = comp.h * z
                    if (dx <= width + 1 && dy <= height + 1 && dx + dw >= -1 && dy + dh >= -1) {
                      ctx!.drawImage(comp.surface, dx, dy, dw, dh)
                    }
                    continue
                  }
                }
                drawFrame(wHit.frame, scratchView, 1, 1, wHit.image)
              }
            }
          }
          // Authentic 1998 rooftop archers standing on tower/castle battlements behind the front stone merlons (frames[1]).
          if (item.roofBowmen?.length && z >= 0.45) {
            const fortCiv = item.sprite.includes('amazon/') ? 'amazon/' : item.sprite.includes('egyptian/') ? 'egyptian/' : item.sprite.includes('asian/') ? 'asian/' : ''
            const slots = (fortCiv ? FORT_ROOF_SLOTS[`${fortCiv}${bSlug}`] : undefined) ?? FORT_ROOF_SLOTS[bSlug]
            if (slots) {
              const pSlot = item.owner > 0 ? playerSlots[item.owner - 1] : undefined
              for (let bi = 0; bi < item.roofBowmen.length && bi < slots.length; bi++) {
                const bow = item.roofBowmen[bi]!
                const [ox, oy] = slots[bi]!
                const bGroup = resolveGroup(bow.sprite)
                const bLen = bGroup?.frames.length ?? 72
                const per = Math.max(1, Math.floor(bLen / 6))
                const bFrame = bow.progress !== undefined
                  ? bow.dir * per + Math.min(per - 1, Math.floor(bow.progress * per))
                  : bow.dir * per
                const bHit = frameWithSource(bow.sprite, bFrame)
                if (!bHit?.frame.width) continue
                scratchView.x = item.view.x + ox
                scratchView.y = item.view.y + oy
                const bMask = bHit.frame.torso && pSlot !== undefined ? frameByNumber(bHit.frame.torso, bHit.frame.frame) : null
                if (bMask && pSlot !== undefined) {
                  const comp = composedPlayerSprite(bHit.frame, bHit.image, bMask.frame, bMask.image, pSlot)
                  if (comp) {
                    const dx = camera.x + (scratchView.x + comp.ox) * z, dy = camera.y + (scratchView.y + comp.oy) * z
                    const dw = comp.w * z, dh = comp.h * z
                    if (dx <= width + 1 && dy <= height + 1 && dx + dw >= -1 && dy + dh >= -1) {
                      ctx!.drawImage(comp.surface, dx, dy, dw, dh)
                    }
                    continue
                  }
                }
                drawFrame(bHit.frame, scratchView, 1, 1, bHit.image)
              }
            }
          }
          const restStart = interleavedStorage ? 3 : 1
          for (let i = restStart; i < group.frames.length; i++) drawFrame(group.frames[i]!, item.view, 1, 1, group.image)
        }
        else drawFallbackBuilding(item, z, px, py, 1)
        if (item.working && !frameReduceMotion && CHIMNEY_BUILDINGS.has(bSlug)) {
          drawChimneySmoke(item.sprite, bSlug, item.view.x, item.view.y, px, py, z, item.entity ?? item.view.x, frameTime)
        }
        if (!item.suspended && !frameReduceMotion) {
          drawBuildingMotion(item, px, py, z)
        }
        // Authentic 1998 player-colored door flag (DAT 13:63) anchored at exact JSettlers XML <flag> doorway + roof flag on strongholds & harbors
        if (z >= 0.55) {
          if (item.owner > 0) {
            const flagOff = doorFlagAnchorFor(item.sprite, bSlug)
            drawPlayerFlag('vfx:flag-door', item.view.x + flagOff[0], item.view.y + flagOff[1], item.owner, item.entity ?? 1, !!item.suspended)
            if (item.stalled && !item.suspended && z >= 0.65) {
              const alertHit = frameWithSource('vfx:alert-stalled', 0) ?? frameWithSource('vfx:site-sign', 0)
              if (alertHit?.frame.width) {
                const sf = alertHit.frame
                ctx!.globalAlpha = 0.92
                ctx!.drawImage(alertHit.image, sf.x, sf.y, sf.width, sf.height, camera.x + (item.view.x + flagOff[0] - 8 + sf.offsetX) * z, camera.y + (item.view.y + flagOff[1] - 18 + sf.offsetY) * z, sf.width * z, sf.height * z)
                ctx!.globalAlpha = 1
              }
            }
          }
          if (bSlug === 'small-tower' || bSlug === 'large-tower' || bSlug === 'castle' || bSlug === 'barracks' || bSlug === 'harbor') {
            drawPlayerFlag('vfx:flag-roof', item.view.x + 2, item.view.y - 38, item.owner, item.entity ?? 1)
          }
          if ((bSlug === 'small-tower' || bSlug === 'large-tower' || bSlug === 'castle') && item.health !== undefined && item.health < 0.95) {
            const gateCiv = item.sprite.includes('amazon/') ? 'amazon' : item.sprite.includes('egyptian/') ? 'egyptian' : item.sprite.includes('asian/') ? 'asian' : 'roman'
            const gateFrame = Math.min(5, Math.max(0, Math.floor((1 - item.health) * 6)))
            const gateHit = frameWithSource(`vfx:gate-${gateCiv}`, gateFrame) ?? frameWithSource(`vfx:gate-${gateCiv}`, 0)
            if (gateHit?.frame.width) {
              const gf = gateHit.frame
              ctx!.globalAlpha = 0.86
              ctx!.drawImage(gateHit.image, gf.x, gf.y, gf.width, gf.height, camera.x + (item.view.x + gf.offsetX) * z, camera.y + (item.view.y + gf.offsetY) * z, gf.width * z, gf.height * z)
              ctx!.globalAlpha = 1
            }
          }
        }
        if (item.health !== undefined && item.health < 1) {
          ctx!.fillStyle = '#1d1a14cc'; ctx!.fillRect(px - 14 * z, py - 44 * z, 28 * z, 3 * z)
          ctx!.fillStyle = item.health > 0.5 ? '#9fd27a' : item.health > 0.25 ? '#e8c35a' : '#e4765a'
          ctx!.fillRect(px - 14 * z, py - 44 * z, 28 * z * item.health, 3 * z)
          // 3-tier progressive battle-damage smoke & flames (<75% light smoke, <45% fire + dark smoke, <20% dual inferno + tall plume)
          if (item.health < 0.75 && !frameReduceMotion && z >= 0.5) {
            const dmgSeed = (item.entity ?? 1) * 0.61
            if (item.health >= 0.45) {
              // Tier 1 (<75% HP): light grey-amber damage smoke wisp
              const lightSmoke = frameWithSource('vfx:smoke', Math.floor((frameTime * 0.008 + dmgSeed * 6) % 12))
              if (lightSmoke?.frame.width) {
                const sf = lightSmoke.frame
                ctx!.globalAlpha = 0.72
                ctx!.drawImage(lightSmoke.image, sf.x, sf.y, sf.width, sf.height, px + (sf.offsetX + 1) * z, py + (sf.offsetY - 22) * z, sf.width * z, sf.height * z)
                ctx!.globalAlpha = 1
              }
              else {
                for (let i = 0; i < 2; i++) {
                  const phase = ((frameTime * 0.00075 + dmgSeed + i * 0.5) % 1 + 1) % 1
                  const sx = px + Math.sin(phase * 5 + i * 2) * 4 * z
                  const sy = py - 20 * z - phase * 18 * z
                  ctx!.fillStyle = rgbaAt(LUT_SMOKE_LIGHT, 0.44 * (1 - phase))
                  ctx!.beginPath(); ctx!.arc(sx, sy, (2.2 + phase * 3.2) * z, 0, Math.PI * 2); ctx!.fill()
                }
              }
            }
            else {
              // Tier 2 (<45% HP) and Tier 3 (<20% HP): active flames, dark rising smoke, and roaring second blaze
              const fireHit = frameWithSource('vfx:fire', Math.floor((frameTime * 0.012 + dmgSeed * 8) % 32))
              if (fireHit?.frame.width) {
                const ff = fireHit.frame
                ctx!.drawImage(fireHit.image, ff.x, ff.y, ff.width, ff.height, px + (ff.offsetX - 2) * z, py + (ff.offsetY - 18) * z, ff.width * z, ff.height * z)
                if (item.health < 0.2) {
                  const blaze2 = frameWithSource('vfx:fire', Math.floor((frameTime * 0.014 + dmgSeed * 13 + 11) % 32))
                  if (blaze2?.frame.width) {
                    const bf = blaze2.frame
                    ctx!.drawImage(blaze2.image, bf.x, bf.y, bf.width, bf.height, px + (bf.offsetX + 9) * z, py + (bf.offsetY - 11) * z, bf.width * z, bf.height * z)
                  }
                  const smokeHit = frameWithSource('vfx:smoke-tall', Math.floor((frameTime * 0.008 + dmgSeed * 5) % 12))
                  if (smokeHit?.frame.width) {
                    const sf = smokeHit.frame
                    ctx!.drawImage(smokeHit.image, sf.x, sf.y, sf.width, sf.height, px + (sf.offsetX + 2) * z, py + (sf.offsetY - 28) * z, sf.width * z, sf.height * z)
                  }
                }
                else {
                  const smokeHit = frameWithSource('vfx:smoke', Math.floor((frameTime * 0.009 + dmgSeed * 5) % 12))
                  if (smokeHit?.frame.width) {
                    const sf = smokeHit.frame
                    ctx!.drawImage(smokeHit.image, sf.x, sf.y, sf.width, sf.height, px + (sf.offsetX + 3) * z, py + (sf.offsetY - 24) * z, sf.width * z, sf.height * z)
                  }
                }
              }
              else {
                const puffs = item.health < 0.2 ? 4 : 3
                for (let i = 0; i < puffs; i++) {
                  const phase = ((frameTime * 0.00085 + dmgSeed + i / puffs) % 1 + 1) % 1
                  const sx = px + Math.sin(phase * 6 + i * 2) * 5 * z
                  const sy = py - 22 * z - phase * 22 * z
                  ctx!.fillStyle = rgbaAt(LUT_SMOKE_DARK, 0.56 * (1 - phase))
                  ctx!.beginPath(); ctx!.arc(sx, sy, (2.6 + phase * 3.8) * z, 0, Math.PI * 2); ctx!.fill()
                }
                const flicker = 0.65 + 0.35 * Math.sin(frameTime * 0.012 + dmgSeed)
                ctx!.fillStyle = rgbaAt(LUT_FIRE_ORANGE, 0.84 * flicker)
                ctx!.beginPath(); ctx!.arc(px - 3 * z, py - 24 * z, (item.health < 0.2 ? 4.4 : 3.4) * z * flicker, 0, Math.PI * 2); ctx!.fill()
                ctx!.fillStyle = rgbaAt(LUT_FIRE_CORE, 0.92 * flicker)
                ctx!.beginPath(); ctx!.arc(px - 3 * z, py - 25 * z, (item.health < 0.2 ? 2.3 : 1.8) * z * flicker, 0, Math.PI * 2); ctx!.fill()
                if (item.health < 0.2) {
                  const flicker2 = 0.65 + 0.35 * Math.sin(frameTime * 0.015 + dmgSeed * 1.9 + 2)
                  ctx!.fillStyle = rgbaAt(LUT_FIRE_ORANGE, 0.82 * flicker2)
                  ctx!.beginPath(); ctx!.arc(px + 7 * z, py - 18 * z, 3.6 * z * flicker2, 0, Math.PI * 2); ctx!.fill()
                  ctx!.fillStyle = rgbaAt(LUT_FIRE_CORE, 0.88 * flicker2)
                  ctx!.beginPath(); ctx!.arc(px + 7 * z, py - 19 * z, 1.8 * z * flicker2, 0, Math.PI * 2); ctx!.fill()
                }
              }
            }
          }
        }
        if (item.owner !== player) { ctx!.fillStyle = ownerColor(item.owner); ctx!.fillRect(px - 3 * z, py - 46 * z, 6 * z, 4 * z) }
        if (frameStatusOverlay && item.owner === player && item.productivity) {
          const ringColor = item.productivity === 'active' ? '#5fd47c' : item.productivity === 'waiting' ? '#f5c451' : '#f06a5a'
          const mx = px + 13 * z, my = py - 38 * z
          ctx!.strokeStyle = ringColor
          ctx!.lineWidth = Math.max(1.4, 2 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py + 2 * z, 19 * z, 9.5 * z, 0, 0, Math.PI * 2); ctx!.stroke()
          ctx!.fillStyle = '#18110be6'
          ctx!.beginPath(); ctx!.arc(mx, my, 5 * z, 0, Math.PI * 2); ctx!.fill()
          ctx!.fillStyle = ringColor
          ctx!.beginPath()
          if (item.productivity === 'active') {
            ctx!.arc(mx, my, 2.8 * z, 0, Math.PI * 2)
          }
          else if (item.productivity === 'waiting') {
            // Colorblind-safe diamond marker for waiting workshops
            ctx!.moveTo(mx, my - 3.2 * z); ctx!.lineTo(mx + 3.2 * z, my); ctx!.lineTo(mx, my + 3.2 * z); ctx!.lineTo(mx - 3.2 * z, my); ctx!.closePath()
          }
          else {
            // Colorblind-safe warning triangle marker for stalled workshops
            ctx!.moveTo(mx, my - 3.3 * z); ctx!.lineTo(mx + 3.3 * z, my + 2.6 * z); ctx!.lineTo(mx - 3.3 * z, my + 2.6 * z); ctx!.closePath()
          }
          ctx!.fill()
        }
        if (item.suspended) {
          const pyBadge = py - 34 * z
          ctx!.fillStyle = 'rgba(20, 15, 11, 0.86)'
          ctx!.strokeStyle = '#d9b56c'
          ctx!.lineWidth = Math.max(1, 1.1 * z)
          ctx!.fillRect(px - 7 * z, pyBadge - 6 * z, 14 * z, 11 * z)
          ctx!.strokeRect(px - 7 * z, pyBadge - 6 * z, 14 * z, 11 * z)
          ctx!.fillStyle = '#f5dea0'
          ctx!.fillRect(px - 3.2 * z, pyBadge - 3.4 * z, 2.1 * z, 6.2 * z)
          ctx!.fillRect(px + 1.1 * z, pyBadge - 3.4 * z, 2.1 * z, 6.2 * z)
        }
        else if (item.stalled && z >= 0.65) {
          const by = py - 48 * z
          ctx!.fillStyle = '#1b120ae0'
          ctx!.strokeStyle = '#f4b54a'
          ctx!.lineWidth = Math.max(1, 1.1 * z)
          ctx!.beginPath(); ctx!.arc(px, by, 5.2 * z, 0, Math.PI * 2); ctx!.fill(); ctx!.stroke()
          ctx!.fillStyle = '#ffdf78'
          setFont(`700 ${Math.max(7, Math.round(7.5 * z))}px ui-sans-serif, system-ui`)
          ctx!.textAlign = 'center'
          ctx!.fillText('!', px, by + 2.6 * z)
        }
        return
      }
      case 'site': {
        const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
        if (item.phase === 'leveling') {
          // Corner foundation stakes & taut builder's rope while diggers flatten the plot.
          const hw = 16 * z, hh = 8 * z
          const c0x = px, c0y = py - hh, c1x = px + hw, c1y = py, c2x = px, c2y = py + hh, c3x = px - hw, c3y = py
          ctx!.strokeStyle = 'rgba(240, 210, 148, 0.72)'
          ctx!.lineWidth = Math.max(1, 1.1 * z)
          ctx!.beginPath()
          ctx!.moveTo(c0x, c0y - 4 * z)
          ctx!.lineTo(c1x, c1y - 4 * z)
          ctx!.lineTo(c2x, c2y - 4 * z)
          ctx!.lineTo(c3x, c3y - 4 * z)
          ctx!.closePath(); ctx!.stroke()
          const postHit = frameWithSource('vfx:site-post', 0)
          const signHit = frameWithSource('vfx:site-sign', 0)
          if (postHit?.frame.width) {
            const pf = postHit.frame
            const ox = pf.offsetX * z, oy = pf.offsetY * z, pw = pf.width * z, ph = pf.height * z
            ctx!.drawImage(postHit.image, pf.x, pf.y, pf.width, pf.height, c0x + ox, c0y + oy, pw, ph)
            ctx!.drawImage(postHit.image, pf.x, pf.y, pf.width, pf.height, c1x + ox, c1y + oy, pw, ph)
            ctx!.drawImage(postHit.image, pf.x, pf.y, pf.width, pf.height, c2x + ox, c2y + oy, pw, ph)
            ctx!.drawImage(postHit.image, pf.x, pf.y, pf.width, pf.height, c3x + ox, c3y + oy, pw, ph)
          }
          else {
            ctx!.fillStyle = '#3b2412'
            ctx!.fillRect(c0x - 1.5 * z, c0y - 7 * z, 3 * z, 8 * z)
            ctx!.fillRect(c1x - 1.5 * z, c1y - 7 * z, 3 * z, 8 * z)
            ctx!.fillRect(c2x - 1.5 * z, c2y - 7 * z, 3 * z, 8 * z)
            ctx!.fillRect(c3x - 1.5 * z, c3y - 7 * z, 3 * z, 8 * z)
            ctx!.fillStyle = '#d4a15e'
            ctx!.fillRect(c0x - 0.8 * z, c0y - 7 * z, 1.5 * z, 6.5 * z)
            ctx!.fillRect(c1x - 0.8 * z, c1y - 7 * z, 1.5 * z, 6.5 * z)
            ctx!.fillRect(c2x - 0.8 * z, c2y - 7 * z, 1.5 * z, 6.5 * z)
            ctx!.fillRect(c3x - 0.8 * z, c3y - 7 * z, 1.5 * z, 6.5 * z)
          }
          if (signHit?.frame.width) {
            const sf = signHit.frame
            ctx!.drawImage(signHit.image, sf.x, sf.y, sf.width, sf.height, px + (10 + sf.offsetX) * z, py + (6 + sf.offsetY) * z, sf.width * z, sf.height * z)
          }
          // Leveling earth mounds around freshly excavated foundation
          ctx!.fillStyle = '#5c4630'
          ctx!.beginPath(); ctx!.ellipse(px - 10 * z, py + 4 * z, 4.5 * z, 2.1 * z, 0, 0, Math.PI * 2); ctx!.fill()
          ctx!.beginPath(); ctx!.ellipse(px + 11 * z, py + 3 * z, 4 * z, 1.9 * z, 0, 0, Math.PI * 2); ctx!.fill()
          if (item.working && !frameReduceMotion) {
            for (let i = 0; i < 2; i++) {
              const phase = ((frameTime * 0.0012 + (item.entity ?? 0) * 0.31 + i * 0.5) % 1 + 1) % 1
              const dx = (i === 0 ? -6 : 6) * z + Math.sin(phase * 6) * 3 * z
              const dy = -phase * 9 * z
              ctx!.fillStyle = rgbaAt(LUT_LEVEL_DUST, 0.55 * (1 - phase))
              ctx!.beginPath(); ctx!.arc(px + dx, py + dy, (1.8 + phase * 2.4) * z, 0, Math.PI * 2); ctx!.fill()
            }
          }
          const lvl = Math.max(0.06, Math.min(1, item.reveal ?? 0.1))
          ctx!.fillStyle = '#18130dcc'; ctx!.fillRect(px - 14 * z, py + 10 * z, 28 * z, 3 * z)
          ctx!.fillStyle = '#8cc7e8'; ctx!.fillRect(px - 14 * z, py + 10 * z, 28 * z * lvl, 3 * z)
        }
        else if (item.phase === 'building') {
          const siteGroup = lookupDirect(item.sprite)
          const finalKey = item.sprite.startsWith('site:') ? `building:${item.sprite.slice(5)}` : item.sprite
          const finalGroup = lookupDirect(finalKey)
          const pct = Math.max(0, Math.min(1, item.reveal ?? 0))
          // Authentic 1998 two-phase building construction:
          // 0%..50%: site timber-frame artwork rises from the ground;
          // 50%..100%: completed site frame remains beneath the rising final masonry & roof.
          if (siteGroup?.frames.length) {
            if (pct <= 0.5) {
              const stage1 = Math.max(0.1, pct * 2)
              for (let i = 0; i < siteGroup.frames.length; i++) drawFrame(siteGroup.frames[i]!, item.view, 1, stage1, siteGroup.image)
            }
            else {
              for (let i = 0; i < siteGroup.frames.length; i++) drawFrame(siteGroup.frames[i]!, item.view, 1, 1, siteGroup.image)
              if (finalGroup?.frames.length) {
                const stage2 = Math.max(0.06, (pct - 0.5) * 2)
                for (let i = 0; i < finalGroup.frames.length; i++) drawFrame(finalGroup.frames[i]!, item.view, 1, stage2, finalGroup.image)
              }
            }
          }
          else drawFallbackBuilding(item, z, px, py, Math.max(0.15, pct))
          if (pct < 0.94 && item.working && !frameReduceMotion) {
            const sh = (12 + pct * 22) * z
            const phase = ((frameTime * 0.0022 + (item.entity ?? 0) * 0.19) % 1 + 1) % 1
            if (phase < 0.55) {
              const sa = (1 - phase / 0.55) * 0.85
              ctx!.fillStyle = rgbaAt(LUT_BUILD_SPARK, sa)
              ctx!.fillRect(px + (Math.sin(phase * 14) * 5) * z, py - sh - phase * 6 * z, 2 * z, 2 * z)
              ctx!.fillRect(px - (Math.cos(phase * 11) * 4) * z, py - sh - phase * 8 * z, 1.6 * z, 1.6 * z)
            }
          }
          if (pct < 1) {
            ctx!.fillStyle = '#18130dcc'; ctx!.fillRect(px - 14 * z, py + 7 * z, 28 * z, 3 * z)
            ctx!.fillStyle = item.working ? '#f2c864' : '#d6894b'; ctx!.fillRect(px - 14 * z, py + 7 * z, 28 * z * Math.max(0.06, pct), 3 * z)
          }
        }
        if (item.owner === player && (item.entity === frameSelected || z >= 0.95)) {
          const pct = Math.max(0, Math.min(1, item.reveal ?? 0))
          const pctLabel = `${Math.round(pct * 100)}%`
          const stage = item.phase === 'leveling'
            ? (pct < 0.35 ? 'Stakes' : 'Leveling')
            : (!item.working ? 'Waiting' : pct < 0.5 ? 'Framing' : 'Building')
          const crew = `D:${item.diggers ?? 0} B:${item.builders ?? 0}`
          const badge = `${stage} ${pctLabel} · ${crew}`
          const fontPx = Math.max(8, Math.round(8.5 * z))
          setFont(`600 ${fontPx}px ui-sans-serif, system-ui`)
          const cacheKey = `${fontPx}:${badge}`
          let textW = siteBadgeWidthCache.get(cacheKey)
          if (textW === undefined) {
            textW = ctx!.measureText(badge).width
            if (siteBadgeWidthCache.size > 512) siteBadgeWidthCache.clear()
            siteBadgeWidthCache.set(cacheKey, textW)
          }
          const bw = Math.max(46 * z, textW + 8 * z)
          const bh = 11 * z
          const by = py + 13 * z
          ctx!.fillStyle = 'rgba(18, 13, 9, 0.82)'
          ctx!.strokeStyle = item.phase === 'leveling' ? 'rgba(140, 199, 232, 0.65)' : 'rgba(242, 200, 100, 0.65)'
          ctx!.lineWidth = Math.max(0.8, 0.9 * z)
          ctx!.fillRect(px - bw / 2, by, bw, bh)
          ctx!.strokeRect(px - bw / 2, by, bw, bh)
          ctx!.fillStyle = '#f8ecd4'
          ctx!.textAlign = 'center'
          ctx!.fillText(badge, px, by + 8.3 * z)
        }
        if (item.owner !== player) { ctx!.fillStyle = ownerColor(item.owner); ctx!.fillRect(px - 3 * z, py - 46 * z, 6 * z, 4 * z) }
        if (frameStatusOverlay && item.owner === player && item.productivity) {
          const ringColor = item.productivity === 'active' ? '#5fd47c' : item.productivity === 'waiting' ? '#f5c451' : '#f06a5a'
          const mx = px + 13 * z, my = py - 38 * z
          ctx!.strokeStyle = ringColor
          ctx!.lineWidth = Math.max(1.4, 2 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py + 2 * z, 19 * z, 9.5 * z, 0, 0, Math.PI * 2); ctx!.stroke()
          ctx!.fillStyle = '#18110be6'
          ctx!.beginPath(); ctx!.arc(mx, my, 5 * z, 0, Math.PI * 2); ctx!.fill()
          ctx!.fillStyle = ringColor
          ctx!.beginPath()
          if (item.productivity === 'active') {
            ctx!.arc(mx, my, 2.8 * z, 0, Math.PI * 2)
          }
          else if (item.productivity === 'waiting') {
            // Colorblind-safe diamond marker for waiting workshops
            ctx!.moveTo(mx, my - 3.2 * z); ctx!.lineTo(mx + 3.2 * z, my); ctx!.lineTo(mx, my + 3.2 * z); ctx!.lineTo(mx - 3.2 * z, my); ctx!.closePath()
          }
          else {
            // Colorblind-safe warning triangle marker for stalled workshops
            ctx!.moveTo(mx, my - 3.3 * z); ctx!.lineTo(mx + 3.3 * z, my + 2.6 * z); ctx!.lineTo(mx - 3.3 * z, my + 2.6 * z); ctx!.closePath()
          }
          ctx!.fill()
        }
        if (item.suspended) {
          const pyBadge = py - 34 * z
          ctx!.fillStyle = 'rgba(20, 15, 11, 0.86)'
          ctx!.strokeStyle = '#d9b56c'
          ctx!.lineWidth = Math.max(1, 1.1 * z)
          ctx!.fillRect(px - 7 * z, pyBadge - 6 * z, 14 * z, 11 * z)
          ctx!.strokeRect(px - 7 * z, pyBadge - 6 * z, 14 * z, 11 * z)
          ctx!.fillStyle = '#f5dea0'
          ctx!.fillRect(px - 3.2 * z, pyBadge - 3.4 * z, 2.1 * z, 6.2 * z)
          ctx!.fillRect(px + 1.1 * z, pyBadge - 3.4 * z, 2.1 * z, 6.2 * z)
        }
        else if (item.stalled && z >= 0.65) {
          const by = py - 48 * z
          ctx!.fillStyle = '#1b120ae0'
          ctx!.strokeStyle = '#f4b54a'
          ctx!.lineWidth = Math.max(1, 1.1 * z)
          ctx!.beginPath(); ctx!.arc(px, by, 5.2 * z, 0, Math.PI * 2); ctx!.fill(); ctx!.stroke()
          ctx!.fillStyle = '#ffdf78'
          setFont(`700 ${Math.max(7, Math.round(7.5 * z))}px ui-sans-serif, system-ui`)
          ctx!.textAlign = 'center'
          ctx!.fillText('!', px, by + 2.6 * z)
        }
        return
      }
      case 'settler': {
        const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
        if (item.entity !== undefined && marked?.has(item.entity)) {
          const selHit = frameWithSource('vfx:settler-select', 0)
          if (selHit?.frame.width) {
            const sf = selHit.frame
            ctx!.drawImage(selHit.image, sf.x, sf.y, sf.width, sf.height, px + sf.offsetX * z, py + (sf.offsetY - 12) * z, sf.width * z, sf.height * z)
          }
          ctx!.strokeStyle = 'rgba(14, 10, 6, 0.75)'; ctx!.lineWidth = Math.max(2.2, 2.6 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, 7 * z, 3.2 * z, 0, 0, Math.PI * 2); ctx!.stroke()
          ctx!.strokeStyle = '#fce08b'; ctx!.lineWidth = Math.max(1.1, 1.3 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, 7 * z, 3.2 * z, 0, 0, Math.PI * 2); ctx!.stroke()
        }
        if (item.sprite.endsWith('priest')) {
          ctx!.strokeStyle = '#f6df9688'; ctx!.lineWidth = Math.max(1, 1.2 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, 6.5 * z, 3 * z, 0, 0, Math.PI * 2); ctx!.stroke()
        }
        if (item.aura) {
          const pulse = frameReduceMotion ? 1 : 0.9 + 0.16 * Math.sin(frameTime * 0.008 + (item.entity ?? 0))
          const badge = item.statusBadge
          const auraColor = badge === 'shield' ? 'rgba(94, 234, 212, 0.88)'
            : badge === 'growth' ? 'rgba(134, 239, 172, 0.88)'
              : badge === 'motivate' ? 'rgba(251, 191, 36, 0.9)'
                : badge === 'no-arrows' ? 'rgba(248, 113, 113, 0.88)'
                  : item.aura === 'bless' ? 'rgba(255, 224, 118, 0.85)'
                    : item.aura === 'frozen' ? 'rgba(130, 218, 255, 0.88)'
                      : 'rgba(232, 96, 152, 0.84)'
          ctx!.strokeStyle = auraColor
          ctx!.lineWidth = Math.max(1.2, 1.5 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py - 1 * z, 8.5 * z * pulse, 4 * z * pulse, 0, 0, Math.PI * 2); ctx!.stroke()
          const badgeKey = badge === 'motivate' ? 'vfx:status-motivate'
            : badge === 'shield' ? 'vfx:status-shield'
              : badge === 'no-arrows' ? 'vfx:status-noarrows'
                : badge === 'growth' ? 'vfx:status-greenthumb'
                  : badge === 'frozen' || item.aura === 'frozen' ? 'vfx:status-frozen'
                    : badge === 'fear' || item.aura === 'curse' ? 'vfx:status-fear'
                      : 'vfx:status-morale'
          const badgeHit = frameWithSource(badgeKey, 0)
          if (badgeHit?.frame.width) {
            const bf = badgeHit.frame
            ctx!.drawImage(badgeHit.image, bf.x, bf.y, bf.width, bf.height, px + bf.offsetX * z, py + (bf.offsetY - 36) * z, bf.width * z, bf.height * z)
          }
          if (item.aura === 'bless' && !frameReduceMotion) {
            const mote = ((frameTime * 0.0018 + (item.entity ?? 0) * 0.37) % 1 + 1) % 1
            ctx!.fillStyle = rgbaAt(LUT_BLESS_MOTE, 0.85 * (1 - mote))
            ctx!.beginPath(); ctx!.arc(px + Math.sin(mote * 8) * 4 * z, py - (6 + mote * 18) * z, 1.3 * z, 0, Math.PI * 2); ctx!.fill()
          }
        }
        // Subtle earthen dust puffs under carriers sprinting (+20%) along established beaten footpaths
        if (
          !frameReduceMotion
          && z >= 0.72
          && item.action === 'walking'
          && (item.sprite.endsWith('carrier') || item.sprite.includes('carrier:'))
          && sessionTrails
          && item.tile !== undefined
          && (sessionTrails[item.tile] ?? 0) >= 6
        ) {
          const dustPhase = ((frameTime * 0.0032 + (item.entity ?? 0) * 0.41) % 1 + 1) % 1
          ctx!.fillStyle = rgbaAt(LUT_TRAIL_DUST, 0.42 * (1 - dustPhase))
          ctx!.beginPath()
          ctx!.arc(px - 2 * z - dustPhase * 3.5 * z, py + 1.2 * z - dustPhase * 2.2 * z, (1.2 + dustPhase * 1.4) * z, 0, Math.PI * 2)
          ctx!.fill()
        }
        // Strike sequences hold equal runs per direction. Body and clothing
        // resolve the same actual frame before either layer is painted.
        const settlerKey = resolveSettlerSpriteKey(item)
        playerSprite(item, posedIndex(item, settlerKey), settlerKey)
        if (!frameReduceMotion && item.sprite.includes('strike:') && item.progress !== undefined && item.progress > 0.35 && item.progress < 0.72) {
          const sparkAlpha = 1 - Math.abs(item.progress - 0.53) * 5
          if (sparkAlpha > 0) {
            ctx!.strokeStyle = rgbaAt(LUT_STRIKE_SPARK, Math.min(0.9, sparkAlpha))
            ctx!.lineWidth = Math.max(1, 1.3 * z)
            const sx = px + (item.frame < 3 ? 5 : -5) * z, sy = py - 15 * z
            ctx!.beginPath()
            ctx!.moveTo(sx - 3 * z, sy - 2 * z); ctx!.lineTo(sx + 3 * z, sy + 2 * z)
            ctx!.moveTo(sx + 2 * z, sy - 3 * z); ctx!.lineTo(sx - 2 * z, sy + 3 * z)
            ctx!.stroke()
          }
        }
        if (item.owner !== player) { ctx!.fillStyle = ownerColor(item.owner); ctx!.fillRect(px - 2 * z, py - 34 * z, 4 * z, 2 * z) }
        else if (item.action === 'working' && item.health === undefined && !settlerKey.endsWith(':work')) {
          if (!frameReduceMotion && item.workProgress !== undefined && (item.profession === 'woodcutter' || item.profession === 'stonecutter' || item.profession === 'digger' || item.profession === 'builder')) {
            const swing = Math.sin(item.workProgress * Math.PI * 12)
            const arcColor = item.profession === 'woodcutter' ? '#e8eef5'
              : item.profession === 'stonecutter' ? '#ffe082'
                : item.profession === 'builder' ? '#f5c542'
                  : '#c8a472'
            ctx!.strokeStyle = arcColor
            ctx!.lineWidth = Math.max(1.2, 1.5 * z)
            ctx!.beginPath()
            const ox = px + 4 * z, oy = py - 15 * z
            ctx!.moveTo(ox - 2 * z, oy + 2 * z)
            ctx!.lineTo(ox + (4 + swing * 4.5) * z, oy - (3 + swing * 5) * z)
            ctx!.stroke()
          }
          else {
            ctx!.fillStyle = '#f2df9c'; ctx!.fillRect(px - 0.5 * z, py - 36 * z, z, 3 * z)
          }
        }
        if (item.health !== undefined) {
          // Authentic 1998 DAT 04:6 8-step green->red health pip indicator (MapObjectDrawer.java:967) when not in colorblind mode,
          // with crisp bar fallback & Okabe-Ito colorblind-safe palette when active.
          const pipIdx = Math.max(0, Math.min(7, Math.floor((1 - item.health) * 8)))
          const pipHit = !frameColorblind && !frameReduceMotion ? frameWithSource('vfx:construct-mark', pipIdx) : null
          if (pipHit?.frame.width) {
            const pf = pipHit.frame
            ctx!.drawImage(pipHit.image, pf.x, pf.y, pf.width, pf.height, px + pf.offsetX * z, py + (pf.offsetY - 37) * z, pf.width * z, pf.height * z)
          }
          else {
            ctx!.fillStyle = '#1d1a14cc'; ctx!.fillRect(px - 5 * z, py - 39 * z, 10 * z, 2 * z)
            ctx!.fillStyle = frameColorblind
              ? (item.health > 0.5 ? '#56b4e9' : item.health > 0.25 ? '#e69f00' : '#d55e00')
              : (item.health > 0.5 ? '#9fd27a' : item.health > 0.25 ? '#e8c35a' : '#e4765a')
            ctx!.fillRect(px - 5 * z, py - 39 * z, 10 * z * item.health, 2 * z)
          }
          const rank = item.sprite.endsWith('-3') ? 3 : item.sprite.endsWith('-2') ? 2 : 0
          if (rank >= 2) {
            const startX = px - ((rank - 1) * 3.2) * z / 2
            const sy = py - 43 * z
            const sr = 1.55 * z
            for (let r = 0; r < rank; r++) {
              const sx = startX + r * 3.2 * z
              ctx!.fillStyle = '#1b120ae6'
              ctx!.beginPath()
              ctx!.moveTo(sx, sy - sr - 0.6 * z); ctx!.lineTo(sx + sr + 0.6 * z, sy); ctx!.lineTo(sx, sy + sr + 0.6 * z); ctx!.lineTo(sx - sr - 0.6 * z, sy); ctx!.closePath()
              ctx!.fill()
              ctx!.fillStyle = rank === 3 ? '#fff08a' : '#f5c542'
              ctx!.beginPath()
              ctx!.moveTo(sx, sy - sr); ctx!.lineTo(sx + sr, sy); ctx!.lineTo(sx, sy + sr); ctx!.lineTo(sx - sr, sy); ctx!.closePath()
              ctx!.fill()
            }
          }
        }
        return
      }
      case 'siege': {
        const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
        const shHit = frameWithSource(`shadow:${item.sprite}`, item.frame) ?? frameWithSource(`shadow:${item.sprite}:sail`, item.frame)
        if (shHit?.frame.width) {
          drawFrame(shHit.frame, item.view, 1, 1, shHit.image)
        }
        else {
          ctx!.fillStyle = 'rgba(8, 16, 26, 0.28)'
          ctx!.beginPath(); ctx!.ellipse(px + 2 * z, py + 3.5 * z, 15 * z, 6.2 * z, 0, 0, Math.PI * 2); ctx!.fill()
        }
        let hit = null
        if (!frameReduceMotion && item.progress !== undefined && item.progress > 0 && item.progress < 0.85) {
          const fireKey = `${item.sprite}:fire-${item.frame % 6}`
          const fireGroup = lookupDirect(fireKey)
          if (fireGroup?.frames.length) {
            const fIdx = Math.min(fireGroup.frames.length - 1, Math.floor((item.progress / 0.85) * fireGroup.frames.length))
            hit = { frame: fireGroup.frames[fIdx]!, image: fireGroup.image }
          }
        }
        hit ??= frameWithSource(item.sprite, item.frame)
        if (hit) {
          drawFrame(hit.frame, item.view, 1, 1, hit.image)
          if (item.sprite === 'siege:catapult' && item.moving && !frameReduceMotion) {
            const wheelStep = Math.floor((frameTime * 0.006 + (item.entity ?? 0) * 2) % 4)
            const wheelHit = frameWithSource('siege:catapult:wheels', (item.frame % 6) * 4 + wheelStep)
            if (wheelHit?.frame.width) drawFrame(wheelHit.frame, item.view, 1, 1, wheelHit.image)
          }
        }
        else paintLocalArt(item.sprite, item.frame, item.owner, px, py)
        if (!frameReduceMotion && item.progress !== undefined && item.progress > 0) {
          if (item.sprite === 'siege:war-gong' && item.progress < 0.85) {
            // Authentic Amazon War Gong concentric golden acoustic shockwave rings
            const wavePhase = item.progress / 0.85
            const alpha = Math.max(0, (1 - wavePhase) * 0.82)
            ctx!.strokeStyle = rgbaAt(LUT_GONG_RING, alpha)
            ctx!.lineWidth = Math.max(1.2, 2.0 * z)
            const r1 = (10 + wavePhase * 28) * z
            ctx!.beginPath(); ctx!.ellipse(px, py - 10 * z, r1, r1 * 0.52, 0, 0, Math.PI * 2); ctx!.stroke()
            if (wavePhase > 0.18) {
              const r2 = (6 + (wavePhase - 0.18) * 24) * z
              ctx!.strokeStyle = rgbaAt(LUT_GONG_INNER, alpha * 0.7)
              ctx!.lineWidth = Math.max(1, 1.3 * z)
              ctx!.beginPath(); ctx!.ellipse(px, py - 10 * z, r2, r2 * 0.52, 0, 0, Math.PI * 2); ctx!.stroke()
            }
          }
          else if (item.sprite === 'siege:cannon' && item.progress < 0.48) {
            // Authentic Asian Cannon black-powder muzzle flash & rising smoke puff
            const blast = item.progress / 0.48
            const dir = item.frame % 6
            const mx = px + (dir === 0 || dir === 1 || dir === 2 ? -10 : 10) * z
            const my = py - 12 * z - blast * 7 * z
            if (blast < 0.35) {
              ctx!.fillStyle = rgbaAt(LUT_CANNON_FLASH, 0.88 * (1 - blast / 0.35))
              ctx!.beginPath(); ctx!.arc(mx, my + 2 * z, (4.5 - blast * 4) * z, 0, Math.PI * 2); ctx!.fill()
            }
            ctx!.fillStyle = rgbaAt(LUT_CANNON_SMOKE, 0.56 * (1 - blast))
            ctx!.beginPath(); ctx!.arc(mx, my, (4 + blast * 9) * z, 0, Math.PI * 2); ctx!.fill()
          }
        }
        if (item.health !== undefined) {
          ctx!.fillStyle = '#1d1a14cc'; ctx!.fillRect(px - 7 * z, py - 30 * z, 14 * z, 2 * z)
          ctx!.fillStyle = item.health > 0.5 ? '#9fd27a' : '#e4765a'; ctx!.fillRect(px - 7 * z, py - 30 * z, 14 * z * item.health, 2 * z)
        }
        if (item.ammo !== undefined && item.ammo > 0) {
          const ammoKey = item.sprite.includes('cannon') ? 'vfx:ammo-cannon' : item.sprite.includes('ballista') ? 'vfx:ammo-bolt' : 'vfx:ammo-boulder'
          const ammoHit = frameWithSource(ammoKey, 0)
          if (ammoHit?.frame.width && !item.sprite.includes('war-gong')) {
            const af = ammoHit.frame
            ctx!.drawImage(ammoHit.image, af.x, af.y, af.width, af.height, px + 8 * z, py - 6 * z, af.width * 0.45 * z, af.height * 0.45 * z)
          }
          ctx!.fillStyle = '#f2df9c'
          for (let a = 0; a < Math.min(6, item.ammo); a++) ctx!.fillRect(px - 6 * z + a * 2.4 * z, py - 27 * z, 1.6 * z, 1.6 * z)
        }
        return
      }
      case 'ship': {
        const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
        if (!frameReduceMotion) {
          const phase = ((frameTime * 0.001 + (item.entity ?? 0) * 0.27) % 1 + 1) % 1
          const wr = (11 + phase * 10) * z
          ctx!.globalAlpha = 0.34 * (1 - phase)
          ctx!.strokeStyle = '#daf0ff'
          ctx!.lineWidth = Math.max(1, 1.2 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py + 2 * z, wr, wr * 0.42, 0, 0, Math.PI * 2); ctx!.stroke()
          // Trailing dual-V foam wake ribbon streaming astern while sailing
          if (item.action === 'sailing') {
            const sDir = item.frame % 6
            const bkx = (sDir === 0 ? 10 : sDir === 1 ? 14 : sDir === 2 ? 10 : sDir === 3 ? -10 : sDir === 4 ? -14 : -10) * z
            const bky = (sDir === 0 ? -6 : sDir === 1 ? 0 : sDir === 2 ? 6 : sDir === 3 ? 6 : sDir === 4 ? 0 : -6) * z
            const perpx = -bky * 0.55, perpy = bkx * 0.28
            ctx!.globalAlpha = 0.42 * (1 - phase * 0.5)
            ctx!.strokeStyle = '#e0f4ff'
            ctx!.lineWidth = Math.max(1, 1.4 * z)
            ctx!.beginPath()
            ctx!.moveTo(px + bkx * 0.45, py + bky * 0.45 + 2 * z)
            ctx!.lineTo(px + bkx * (1.2 + phase * 0.55) + perpx, py + bky * (1.2 + phase * 0.55) + perpy + 2 * z)
            ctx!.moveTo(px + bkx * 0.45, py + bky * 0.45 + 2 * z)
            ctx!.lineTo(px + bkx * (1.2 + phase * 0.55) - perpx, py + bky * (1.2 + phase * 0.55) - perpy + 2 * z)
            ctx!.stroke()
          }
          ctx!.globalAlpha = 1
        }
        const shHit = frameWithSource(`shadow:${item.sprite}`, item.frame) ?? frameWithSource(`shadow:${item.sprite}:sail`, item.frame)
        if (shHit?.frame.width) {
          drawFrame(shHit.frame, item.view, 1, 1, shHit.image)
        }
        else {
          ctx!.fillStyle = 'rgba(8, 16, 26, 0.28)'
          ctx!.beginPath(); ctx!.ellipse(px + 2 * z, py + 3.5 * z, 15 * z, 6.2 * z, 0, 0, Math.PI * 2); ctx!.fill()
        }
        const hit = frameWithSource(item.sprite, item.frame)
        if (hit) {
          drawFrame(hit.frame, item.view, 1, 1, hit.image)
          // Match MapObjectDrawer.drawShip(): draw soldiers on ferry decks & cargo stacks on cargo decks
          // depth-sorted behind the sail (yShift < 0) and in front of the sail (yShift >= 0).
          const dir = item.frame % 6
          // Isometric forward/right deck basis per sprite direction (SW, W, NW, NE, E, SE)
          const fwdX = dir === 0 ? -4 : dir === 1 ? -5.5 : dir === 2 ? -4 : dir === 3 ? 4 : dir === 4 ? 5.5 : 4
          const fwdY = dir === 0 ? 2.8 : dir === 1 ? 0 : dir === 2 ? -2.8 : dir === 3 ? -2.8 : dir === 4 ? 0 : 2.8
          const rgtX = -fwdY * 1.15
          const rgtY = fwdX * 0.45
          const drawDeckLayer = (frontOfSail: boolean): void => {
            if (item.deckUnits?.length) {
              const slot = item.owner > 0 ? playerSlots[item.owner - 1] : undefined
              for (let pi = 0; pi < item.deckUnits.length && pi < 7; pi++) {
                const dy = SHIP_PASSENGER_F[pi]! * fwdY + SHIP_PASSENGER_R[pi]! * rgtY
                if ((dy >= 0) !== frontOfSail) continue
                const dx = SHIP_PASSENGER_F[pi]! * fwdX + SHIP_PASSENGER_R[pi]! * rgtX
                const uHit = frameWithSource(item.deckUnits[pi]!, ((dir + 3) % 6) * 12)
                if (!uHit?.frame.width) continue
                scratchView.x = item.view.x + dx; scratchView.y = item.view.y + dy - 10
                const uMask = uHit.frame.torso && slot !== undefined ? frameByNumber(uHit.frame.torso, uHit.frame.frame) : null
                if (uMask && slot !== undefined) {
                  const src = clothing(uMask.frame, slot, uMask.image)
                  if (src) ctx!.drawImage(src, camera.x + (scratchView.x + uMask.frame.offsetX) * z, camera.y + (scratchView.y + uMask.frame.offsetY) * z, uMask.frame.width * z, uMask.frame.height * z)
                }
                drawFrame(uHit.frame, scratchView, 1, 1, uHit.image)
              }
            }
            else if (item.deckCargo?.length) {
              for (let ci = 0; ci < item.deckCargo.length && ci < 3; ci++) {
                const dy = SHIP_CARGO_F[ci]! * fwdY
                if ((dy >= 0) !== frontOfSail) continue
                const dx = SHIP_CARGO_F[ci]! * fwdX
                const cargo = item.deckCargo[ci]!
                const cHit = frameWithSource(`stack:${cargo.good}`, Math.max(0, Math.min(7, cargo.count - 1)))
                if (cHit?.frame.width) {
                  scratchView.x = item.view.x + dx; scratchView.y = item.view.y + dy - 12
                  drawFrame(cHit.frame, scratchView, 1, 1, cHit.image)
                }
              }
            }
          }
          drawDeckLayer(false)
          // Draw authentic 1998 wooden boarding gangplank (DAT 46:6 / 36:14 / 36:18) when a ferry is docked/loading
          if (item.sprite.includes('ferry') && item.action !== 'sailing') {
            const rampHit = frameWithSource(`${item.sprite}:ramp`, item.frame)
            if (rampHit?.frame.width) drawFrame(rampHit.frame, item.view, 1, 1, rampHit.image)
          }
          // Overlay authentic 1998 player-colored billowing sail & mast onto vessels
          const sailHit = frameWithSource(`${item.sprite}:sail`, item.frame)
          if (sailHit?.frame.width) {
            const sf = sailHit.frame
            const maskHit = sf.torso ? frameByNumber(sf.torso, sf.frame) : null
            if (maskHit && item.owner > 0) {
              const slot = playerSlots[item.owner - 1]
              if (slot !== undefined) {
                const source = clothing(maskHit.frame, slot, maskHit.image)
                if (source) ctx!.drawImage(source, camera.x + (item.view.x + maskHit.frame.offsetX) * z, camera.y + (item.view.y + maskHit.frame.offsetY) * z, maskHit.frame.width * z, maskHit.frame.height * z)
              }
            }
            drawFrame(sf, item.view, 1, 1, sailHit.image)
          }
          drawDeckLayer(true)
          // Match MapObjectDrawer.java:422: draw cargo PLANK gunwale/superstructure over front deck cargo
          if (item.sprite.includes('cargo')) {
            const structHit = frameWithSource(`${item.sprite}:structures`, item.frame)
            if (structHit?.frame.width) drawFrame(structHit.frame, item.view, 1, 1, structHit.image)
          }
        }
        else {
          // Authentic isometric timber hull, animated oars, and faction-styled billowing sails
          const bob = frameReduceMotion ? 0 : Math.sin(frameTime * 0.0032 + (item.entity ?? 0) * 1.1) * 0.9 * z
          const by = py + bob
          const team = ownerColor(item.owner)
          const isCargo = item.sprite.includes('cargo')
          const isEgyptian = item.sprite.includes('egyptian/')
          const isAsian = item.sprite.includes('asian/')
          const isAmazon = item.sprite.includes('amazon/')
          // Soft water shadow beneath hull
          ctx!.fillStyle = 'rgba(7, 22, 32, 0.36)'
          ctx!.beginPath(); ctx!.ellipse(px, py + 3.5 * z, 15 * z, 5.5 * z, 0, 0, Math.PI * 2); ctx!.fill()
          // Dark oak outer hull + warm inner deck
          ctx!.fillStyle = '#5a351c'
          ctx!.beginPath()
          ctx!.moveTo(px - 16 * z, by - 2 * z)
          ctx!.quadraticCurveTo(px - 7 * z, by + 5.5 * z, px + 14 * z, by + 1 * z)
          ctx!.lineTo(px + 18 * z, by - 5.5 * z)
          ctx!.quadraticCurveTo(px + 2 * z, by - 9 * z, px - 14 * z, by - 6.5 * z)
          ctx!.closePath()
          ctx!.fill()
          ctx!.strokeStyle = '#331c0d'; ctx!.lineWidth = Math.max(0.9, 1 * z); ctx!.stroke()
          ctx!.fillStyle = '#8b5a34'
          ctx!.beginPath(); ctx!.ellipse(px + 1 * z, by - 4.2 * z, 11.5 * z, 3.6 * z, -0.06, 0, Math.PI * 2); ctx!.fill()
          // Animated rhythmic oars along hull flank
          const oarSwing = frameReduceMotion ? 0 : Math.sin(frameTime * 0.007 + (item.entity ?? 0)) * 2.2 * z
          ctx!.strokeStyle = '#c2925a'; ctx!.lineWidth = Math.max(0.9, 1 * z)
          for (let oi = -2; oi <= 2; oi++) {
            const ox = px + oi * 4.2 * z
            ctx!.beginPath(); ctx!.moveTo(ox, by - 1.5 * z); ctx!.lineTo(ox - 2.4 * z + oarSwing, by + 4.8 * z); ctx!.stroke()
          }
          // Deck cargo crates (cargo ship) or passenger round shields (ferry)
          if (isCargo && (item.cargoCount ?? 0) > 0) {
            ctx!.fillStyle = '#c9974c'; ctx!.fillRect(px - 8 * z, by - 7.5 * z, 4.5 * z, 3.5 * z)
            ctx!.fillStyle = '#a87638'; ctx!.fillRect(px + 4.5 * z, by - 7 * z, 4 * z, 3.2 * z)
          }
          else if (!isCargo && (item.passengers ?? 0) > 0) {
            const shields = Math.min(4, item.passengers ?? 0)
            ctx!.fillStyle = team
            for (let si = 0; si < shields; si++) {
              ctx!.beginPath(); ctx!.arc(px - 7 * z + si * 4.5 * z, by - 1.8 * z, 1.8 * z, 0, Math.PI * 2); ctx!.fill()
            }
          }
          // Mast & faction-authentic sail silhouette
          ctx!.strokeStyle = '#472812'; ctx!.lineWidth = Math.max(1.3, 1.6 * z)
          ctx!.beginPath(); ctx!.moveTo(px, by - 4 * z); ctx!.lineTo(px, by - 25 * z); ctx!.stroke()
          const billow = frameReduceMotion ? 3.2 * z : (3 + Math.sin(frameTime * 0.004 + (item.entity ?? 0)) * 0.8) * z
          if (isEgyptian) {
            // Curved Nile lateen sail
            ctx!.fillStyle = '#f3e6c8'
            ctx!.beginPath()
            ctx!.moveTo(px - 2 * z, by - 24 * z)
            ctx!.quadraticCurveTo(px + 10 * z + billow, by - 17 * z, px + 9 * z, by - 8 * z)
            ctx!.lineTo(px - 4 * z, by - 11 * z)
            ctx!.closePath(); ctx!.fill()
            ctx!.strokeStyle = team; ctx!.lineWidth = Math.max(1.2, 1.5 * z)
            ctx!.beginPath(); ctx!.moveTo(px - 2 * z, by - 15 * z); ctx!.lineTo(px + 8 * z, by - 13 * z); ctx!.stroke()
          }
          else if (isAsian) {
            // Horizontal-battened Asian junk sail
            ctx!.fillStyle = '#e8d8b0'
            ctx!.beginPath()
            ctx!.moveTo(px - 4 * z, by - 24 * z)
            ctx!.quadraticCurveTo(px + 10 * z + billow, by - 18 * z, px + 9 * z, by - 8 * z)
            ctx!.lineTo(px - 5 * z, by - 8.5 * z)
            ctx!.closePath(); ctx!.fill()
            ctx!.strokeStyle = '#5c3d22'; ctx!.lineWidth = Math.max(0.8, 0.9 * z)
            for (let bi = 0; bi < 4; bi++) {
              const ry = by - (21 - bi * 3.6) * z
              ctx!.beginPath(); ctx!.moveTo(px - 4 * z, ry); ctx!.lineTo(px + 9 * z, ry); ctx!.stroke()
            }
          }
          else {
            // Roman square billowing sail / Amazon twin-crest sail
            ctx!.fillStyle = isAmazon ? '#e5f0d8' : '#f4ebda'
            ctx!.beginPath()
            ctx!.moveTo(px - 6 * z, by - 23 * z)
            ctx!.lineTo(px + 8 * z, by - 22.5 * z)
            ctx!.quadraticCurveTo(px + 10 * z + billow, by - 15 * z, px + 7.5 * z, by - 9 * z)
            ctx!.lineTo(px - 6.5 * z, by - 9.5 * z)
            ctx!.quadraticCurveTo(px - 4 * z + billow * 0.4, by - 15 * z, px - 6 * z, by - 23 * z)
            ctx!.closePath(); ctx!.fill()
            ctx!.fillStyle = team
            ctx!.fillRect(px - 5.5 * z, by - 17.5 * z, 13 * z, 3.2 * z)
          }
          // Masthead faction pennant
          ctx!.fillStyle = team
          ctx!.beginPath(); ctx!.moveTo(px, by - 25 * z); ctx!.lineTo(px + 6 * z, by - 23.5 * z); ctx!.lineTo(px, by - 22 * z); ctx!.closePath(); ctx!.fill()
        }
        if (item.health !== undefined) {
          ctx!.fillStyle = '#1d1a14cc'; ctx!.fillRect(px - 8 * z, py - 21 * z, 16 * z, 2 * z)
          ctx!.fillStyle = item.health > 0.5 ? '#9fd27a' : '#e4765a'; ctx!.fillRect(px - 8 * z, py - 21 * z, 16 * z * item.health, 2 * z)
        }
        const load = (item.passengers ?? 0) + (item.cargoCount ?? 0)
        if (load > 0) {
          ctx!.fillStyle = '#f2df9c'; setFont(`${Math.max(8, Math.round(8 * z))}px ui-sans-serif, system-ui`); ctx!.textAlign = 'center'
          ctx!.fillText(String(load), px, py - 2 * z)
        }
        return
      }
      case 'donkey': {
        const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
        const donkeyKey = item.good ? 'donkey:loaded' : item.sprite
        const donkeyDir = (item.frame ?? 0) % 6
        const donkeyStep = frameReduceMotion ? 0 : Math.floor((frameTime * 0.012 + (item.entity ?? 0) * 3) % 12)
        const hit = frameWithSource(donkeyKey, donkeyDir * 12 + donkeyStep) ?? frameWithSource(item.sprite, item.frame)
        if (hit) {
          const body = hit.frame
          const shadowHit = body.shadow ? frameByNumber(body.shadow, body.frame) : null
          if (shadowHit?.frame.width && shadowHit.frame.height) {
            ctx!.drawImage(shadowHit.image, shadowHit.frame.x, shadowHit.frame.y, shadowHit.frame.width, shadowHit.frame.height, camera.x + (item.view.x + shadowHit.frame.offsetX) * z, camera.y + (item.view.y + shadowHit.frame.offsetY) * z, shadowHit.frame.width * z, shadowHit.frame.height * z)
          }
          const maskHit = body.torso ? frameByNumber(body.torso, body.frame) : null
          if (maskHit && item.owner > 0) {
            const comp = composedPlayerSprite(body, hit.image, maskHit.frame, maskHit.image, playerSlots[item.owner - 1]!)
            if (comp) {
              const dx = camera.x + (item.view.x + comp.ox) * z, dy = camera.y + (item.view.y + comp.oy) * z
              const dw = comp.w * z, dh = comp.h * z
              if (dx <= width + 1 && dy <= height + 1 && dx + dw >= -1 && dy + dh >= -1) {
                ctx!.drawImage(comp.surface, dx, dy, dw, dh)
              }
            }
            else {
              drawFrame(body, item.view, 1, 1, hit.image)
            }
          }
          else {
            drawFrame(body, item.view, 1, 1, hit.image)
          }
          if (item.good) {
            const cargoHit = frameWithSource(`stack:${item.good}`, 0)
            if (cargoHit?.frame.width) {
              const cf = cargoHit.frame
              ctx!.drawImage(cargoHit.image, cf.x, cf.y, cf.width, cf.height, px - cf.width * 0.35 * z, py - (11 + cf.height * 0.5) * z, cf.width * 0.7 * z, cf.height * 0.7 * z)
            }
            else {
              ctx!.fillStyle = '#fce08b'
              ctx!.strokeStyle = '#1b120a'
              ctx!.lineWidth = Math.max(0.8, 0.9 * z)
              ctx!.beginPath(); ctx!.arc(px, py - 14 * z, 2.2 * z, 0, Math.PI * 2); ctx!.fill(); ctx!.stroke()
            }
          }
        }
        else {
          // Authentic isometric 6-direction animated pack donkey with packsaddle & visible cargo
          const dir = (item.frame ?? 0) % 6
          const faceRight = dir === 0 || dir === 1 || dir === 5 ? 1 : -1
          const stride = frameReduceMotion ? 0 : Math.sin(frameTime * 0.012 + (item.entity ?? 0) * 1.7) * 1.8 * z
          // Ground shadow
          ctx!.fillStyle = 'rgba(0, 0, 0, 0.28)'
          ctx!.beginPath(); ctx!.ellipse(px, py + 0.8 * z, 6.2 * z, 2.6 * z, 0, 0, Math.PI * 2); ctx!.fill()
          // Four animated trotting legs
          ctx!.strokeStyle = '#5a4d42'; ctx!.lineWidth = Math.max(1, 1.3 * z)
          ctx!.beginPath()
          ctx!.moveTo(px - 3.2 * z, py - 4 * z); ctx!.lineTo(px - 3.2 * z + stride, py + 0.6 * z)
          ctx!.moveTo(px - 1.2 * z, py - 4 * z); ctx!.lineTo(px - 1.2 * z - stride, py + 0.6 * z)
          ctx!.moveTo(px + 1.6 * z, py - 4 * z); ctx!.lineTo(px + 1.6 * z - stride, py + 0.6 * z)
          ctx!.moveTo(px + 3.4 * z, py - 4 * z); ctx!.lineTo(px + 3.4 * z + stride, py + 0.6 * z)
          ctx!.stroke()
          // Body + tail
          ctx!.fillStyle = '#8f7f70'
          ctx!.beginPath(); ctx!.ellipse(px, py - 5.8 * z, 5.6 * z, 3.1 * z, 0, 0, Math.PI * 2); ctx!.fill()
          ctx!.strokeStyle = '#473c32'; ctx!.lineWidth = Math.max(0.8, 0.9 * z)
          ctx!.beginPath(); ctx!.moveTo(px - faceRight * 5.2 * z, py - 5.5 * z); ctx!.lineTo(px - faceRight * 7 * z, py - 3 * z); ctx!.stroke()
          // Neck, nodding head & long donkey ears
          const nod = frameReduceMotion ? 0 : Math.sin(frameTime * 0.008 + (item.entity ?? 0)) * 0.5 * z
          const hx = px + faceRight * 5.4 * z, hy = py - 9.2 * z + nod
          ctx!.fillStyle = '#857566'
          ctx!.beginPath(); ctx!.ellipse(hx, hy, 2.4 * z, 1.7 * z, faceRight * 0.25, 0, Math.PI * 2); ctx!.fill()
          ctx!.fillStyle = '#b9ab9c'
          ctx!.beginPath(); ctx!.arc(hx + faceRight * 1.6 * z, hy + 0.4 * z, 1 * z, 0, Math.PI * 2); ctx!.fill()
          ctx!.strokeStyle = '#6f6052'; ctx!.lineWidth = Math.max(0.9, 1.1 * z)
          ctx!.beginPath()
          ctx!.moveTo(hx - faceRight * 0.6 * z, hy - 1 * z); ctx!.lineTo(hx - faceRight * 1.6 * z, hy - 4.2 * z)
          ctx!.moveTo(hx + faceRight * 0.3 * z, hy - 1.2 * z); ctx!.lineTo(hx - faceRight * 0.2 * z, hy - 4.4 * z)
          ctx!.stroke()
          // Wooden packsaddle + faction trim + color-coded cargo bundle
          ctx!.fillStyle = '#5c3a1e'; ctx!.fillRect(px - 2.8 * z, py - 9.2 * z, 5.6 * z, 2.8 * z)
          ctx!.fillStyle = ownerColor(item.owner); ctx!.fillRect(px - 2.6 * z, py - 7.8 * z, 5.2 * z, 1.3 * z)
          if (item.good) {
            const g = item.good
            ctx!.fillStyle = g.includes('gold') ? '#f7ca45' : g.includes('iron') || g.includes('sword') ? '#b6c4d4' : g.includes('stone') ? '#cfc8bc' : g.includes('log') || g.includes('plank') ? '#b87a3d' : g.includes('coal') ? '#383438' : '#efe3be'
            ctx!.fillRect(px - 2.3 * z, py - 11.4 * z, 4.6 * z, 2.4 * z)
            ctx!.strokeStyle = '#2d1c0d'; ctx!.lineWidth = 0.7; ctx!.strokeRect(px - 2.3 * z, py - 11.4 * z, 4.6 * z, 2.4 * z)
          }
        }
        return
      }
      case 'arrow': {
        if (item.variant === 'boulder') {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          if (!frameReduceMotion) {
            ctx!.fillStyle = 'rgba(180, 168, 146, 0.35)'
            ctx!.beginPath(); ctx!.arc(px + 3.2 * z, py + 2.2 * z, 2.8 * z, 0, Math.PI * 2); ctx!.fill()
          }
          const spinFrame = frameReduceMotion ? 0 : Math.floor((frameTime * 0.018 + (item.entity ?? 0) * 3) % 12)
          const hit = frameWithSource('vfx:boulder-spin', spinFrame) ?? frameWithSource('vfx:boulder', 0)
          if (hit?.frame.width) {
            const f = hit.frame
            ctx!.drawImage(hit.image, f.x, f.y, f.width, f.height, px - f.width * 0.5 * z, py - f.height * 0.5 * z, f.width * z, f.height * z)
          }
          else {
            ctx!.fillStyle = '#756a5e'; ctx!.beginPath(); ctx!.arc(px, py, 4.2 * z, 0, Math.PI * 2); ctx!.fill()
            ctx!.fillStyle = '#a39789'; ctx!.beginPath(); ctx!.arc(px - 1.2 * z, py - 1.2 * z, 1.5 * z, 0, Math.PI * 2); ctx!.fill()
          }
        }
        else if (item.variant === 'cannonball') {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          if (!frameReduceMotion) {
            ctx!.fillStyle = 'rgba(242, 159, 75, 0.32)'
            ctx!.beginPath(); ctx!.arc(px + 4.5 * z, py + 3 * z, 3.4 * z, 0, Math.PI * 2); ctx!.fill()
          }
          const spinFrame = frameReduceMotion ? 0 : Math.floor((frameTime * 0.02 + (item.entity ?? 0) * 3) % 12)
          const hit = frameWithSource('vfx:cannonball-spin', spinFrame) ?? frameWithSource('vfx:cannonball', 0)
          if (hit?.frame.width) {
            const f = hit.frame
            ctx!.drawImage(hit.image, f.x, f.y, f.width, f.height, px - f.width * 0.5 * z, py - f.height * 0.5 * z, f.width * z, f.height * z)
          }
          else {
            ctx!.fillStyle = '#262426'; ctx!.beginPath(); ctx!.arc(px, py, 3.6 * z, 0, Math.PI * 2); ctx!.fill()
            ctx!.fillStyle = '#f29f4b99'; ctx!.beginPath(); ctx!.arc(px + 1.5 * z, py + 1.2 * z, 2.2 * z, 0, Math.PI * 2); ctx!.fill()
          }
        }
        else if (item.variant === 'wave') {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          ctx!.strokeStyle = 'rgba(255, 228, 138, 0.85)'; ctx!.lineWidth = Math.max(1.5, 2.1 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, 9.5 * z, 5.2 * z, 0, 0, Math.PI * 2); ctx!.stroke()
          ctx!.strokeStyle = 'rgba(255, 248, 210, 0.65)'; ctx!.lineWidth = Math.max(1, 1.3 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, 5.2 * z, 2.9 * z, 0, 0, Math.PI * 2); ctx!.stroke()
        }
        else if (item.variant === 'bolt') {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          const boltDir = item.from && item.to
            ? (Math.floor(((Math.atan2(item.to.y - item.from.y, item.to.x - item.from.x) + Math.PI) / (Math.PI * 2)) * 6) % 6)
            : 0
          const hit = frameWithSource(`vfx:ballista-bolt-${boltDir}`, 0) ?? frameWithSource('vfx:ballista-bolt', 0)
          if (hit?.frame.width) {
            const f = hit.frame
            ctx!.drawImage(hit.image, f.x, f.y, f.width, f.height, px - f.width * 0.45 * z, py - f.height * 0.45 * z, f.width * 0.72 * z, f.height * 0.72 * z)
          }
          else {
            ctx!.strokeStyle = '#d9b56c'; ctx!.lineWidth = Math.max(1.5, 2 * z)
            ctx!.beginPath(); ctx!.moveTo(px - 4 * z, py - 2 * z); ctx!.lineTo(px + 4 * z, py + 2 * z); ctx!.stroke()
          }
        }
        else {
          if (!frameReduceMotion && item.from && item.to && z >= 0.65) {
            const dx = item.to.x - item.from.x, dy = item.to.y - item.from.y
            const len = Math.hypot(dx, dy)
            if (len > 2) {
              const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
              const tail = Math.min(10, len * 0.25) * z
              ctx!.strokeStyle = 'rgba(255, 244, 200, 0.52)'
              ctx!.lineWidth = Math.max(1, 1.2 * z)
              ctx!.beginPath()
              ctx!.moveTo(px, py)
              ctx!.lineTo(px - (dx / len) * tail, py - (dy / len) * tail)
              ctx!.stroke()
            }
          }
          sprite(item.sprite, item.view, item.frame)
        }
        return
      }
      case 'effect': {
        if (item.variant === 'magic-eye') {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          const pulse = frameReduceMotion ? 1 : 0.92 + 0.14 * Math.sin(frameTime * 0.005)
          ctx!.strokeStyle = '#f2df9cbb'; ctx!.lineWidth = Math.max(1.2, 1.8 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, 26 * z * pulse, 14 * z * pulse, 0, 0, Math.PI * 2); ctx!.stroke()
          ctx!.strokeStyle = '#a7e2f599'; ctx!.lineWidth = Math.max(1, 1.2 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, 16 * z * pulse, 8.5 * z * pulse, 0, 0, Math.PI * 2); ctx!.stroke()
          // Glowing mystic iris pupil + remaining duration countdown arc
          ctx!.fillStyle = '#38bdf8cc'
          ctx!.beginPath(); ctx!.arc(px, py, Math.max(2.2, 3 * z), 0, Math.PI * 2); ctx!.fill()
          if (item.progress !== undefined && item.progress > 0) {
            ctx!.strokeStyle = '#fde047dd'; ctx!.lineWidth = Math.max(1.4, 2 * z)
            ctx!.beginPath()
            ctx!.arc(px, py, Math.max(9, 12 * z), -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * Math.max(0, Math.min(1, item.progress)))
            ctx!.stroke()
          }
        }
        return
      }
      case 'crop': {
        if (item.frame === 0 && item.sprite === 'crop') {
          // Authentic 1998 CORN_DEAD_STEP (DAT 01:23 frame 8) stubble bed beneath newly sown shoots.
          sprite('crop', item.view, 8)
        }
        else if (item.frame === 0 && item.sprite === 'vfx:rice' && z >= 0.65) {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          ctx!.fillStyle = 'rgba(92, 110, 62, 0.36)'
          ctx!.beginPath(); ctx!.ellipse(px, py + 0.5 * z, 7.2 * z, 3.4 * z, 0, 0, Math.PI * 2); ctx!.fill()
        }
        sprite(item.sprite, item.view, item.frame)
        // Subtle sunlit breeze wave across ripe grain fields, vineyards & rice paddies
        if (!frameReduceMotion && z >= 0.72 && ((item.sprite === 'crop' && item.frame === 7) || (item.sprite === 'vine' && item.frame === 3) || (item.sprite === 'vfx:rice' && item.frame === 5))) {
          const wave = Math.sin(frameTime * 0.003 + item.view.x * 0.04 + item.view.y * 0.03)
          if (wave > 0.35) {
            const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
            ctx!.globalAlpha = (wave - 0.35) * 0.28
            ctx!.fillStyle = item.sprite === 'crop' ? '#ffe588' : '#b7e888'
            ctx!.beginPath(); ctx!.ellipse(px + wave * 1.5 * z, py - 4 * z, 5.5 * z, 2.2 * z, 0, 0, Math.PI * 2); ctx!.fill()
            ctx!.globalAlpha = 1
          }
        }
        return
      }
      case 'stone': {
        const shHit = frameWithSource('shadow:stone', item.frame)
        if (shHit?.frame.width) drawFrame(shHit.frame, item.view, 1, 1, shHit.image)
        if (item.amount !== undefined && item.amount <= 1 && z >= 0.6) {
          // Authentic CUT_OFF_STONE low quarried slab dust halo for nearly-exhausted stone blocks.
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          ctx!.fillStyle = 'rgba(168, 160, 146, 0.28)'
          ctx!.beginPath(); ctx!.ellipse(px, py + 1 * z, 7.5 * z, 3.6 * z, 0, 0, Math.PI * 2); ctx!.fill()
        }
        sprite(item.sprite, item.view, item.frame)
        return
      }
      case 'sign': {
        sprite(item.sprite, item.view, item.frame)
        // Authentic 1998 surveyed mountain ore-vein metallic shimmer on gold, gems, iron & sulfur signs
        if (!frameReduceMotion && z >= 0.55 && item.sprite !== 'sign:empty' && item.sprite !== 'sign:coal') {
          const phase = ((frameTime * 0.0022 + (item.entity ?? 0) * 0.73) % 4 + 4) % 4
          if (phase < 0.85) {
            const glint = Math.sin((phase / 0.85) * Math.PI)
            const px = camera.x + item.view.x * z + 4 * z
            const py = camera.y + item.view.y * z - 5 * z
            const r = (2.2 + glint * 2.2) * z
            ctx!.globalAlpha = glint * 0.88
            ctx!.fillStyle = item.sprite === 'sign:goldore' ? '#ffe066'
              : item.sprite === 'sign:gems' ? '#6ee7b7'
                : item.sprite === 'sign:sulfur' ? '#f0abfc'
                  : '#bae6fd'
            ctx!.beginPath()
            ctx!.moveTo(px, py - r); ctx!.lineTo(px + r * 0.35, py - r * 0.35)
            ctx!.lineTo(px + r, py); ctx!.lineTo(px + r * 0.35, py + r * 0.35)
            ctx!.lineTo(px, py + r); ctx!.lineTo(px - r * 0.35, py + r * 0.35)
            ctx!.lineTo(px - r, py); ctx!.lineTo(px - r * 0.35, py - r * 0.35)
            ctx!.closePath(); ctx!.fill()
            ctx!.globalAlpha = 1
          }
        }
        return
      }
      default: sprite(item.sprite, item.view, item.frame)
    }
  }
  /** Rising chimney smoke/fire wisps positioned at exact 1998 JSettlers XML <smokePosition> coordinates. */
  function drawChimneySmoke(spriteKey: string, slug: string, viewX: number, viewY: number, px: number, py: number, z: number, seed: number, time: number): void {
    const anchor = smokeAnchorFor(spriteKey, slug)
    const sxView = anchor ? viewX + anchor[0] : viewX + 2
    const syView = anchor ? viewY + anchor[1] : viewY - 28
    const smokeKey = anchor?.[2]
      ? 'vfx:fire'
      : (slug === 'iron-smelter' || slug === 'gold-smelter' || slug === 'weaponsmith' || slug === 'toolsmith')
        ? 'vfx:smoke-forge'
        : (slug === 'bakery' || slug === 'charcoal-maker')
          ? 'vfx:smoke-hearth'
          : 'vfx:smoke'
    const smokeMod = smokeKey === 'vfx:fire' ? 32 : 12
    const smokeHit = frameWithSource(smokeKey, Math.floor((time * 0.008 + seed * 3) % smokeMod)) ?? frameWithSource('vfx:smoke', Math.floor((time * 0.008 + seed * 3) % 12))
    if (smokeHit?.frame.width) {
      const sf = smokeHit.frame
      ctx!.globalAlpha = anchor?.[2] ? 0.85 : 0.72
      ctx!.drawImage(smokeHit.image, sf.x, sf.y, sf.width, sf.height, camera.x + (sxView + sf.offsetX) * z, camera.y + (syView + sf.offsetY) * z, sf.width * z, sf.height * z)
      ctx!.globalAlpha = 1
      return
    }
    ctx!.fillStyle = '#e1ded2'
    for (let i = 0; i < 3; i++) {
      const phase = ((time * 0.00045 + seed * 0.17 + i / 3) % 1 + 1) % 1
      const sx = px + (2 + Math.sin(phase * Math.PI * 2 + seed) * 4 + phase * 6) * z
      const sy = py - (34 + phase * 24) * z
      const radius = (2.2 + phase * 4.2) * z
      ctx!.globalAlpha = 0.34 * (1 - phase)
      ctx!.beginPath(); ctx!.arc(sx, sy, radius, 0, Math.PI * 2); ctx!.fill()
    }
    ctx!.globalAlpha = 1
  }
  /** Draw local artwork only for keys absent from the loaded atlas. */
  function paintLocalArt(key: string, index: number, owner: number, px: number, py: number, reveal = 1, alpha = 1): boolean {
    const color = ownerColor(owner)
    const surface = siegeArt.surface(key, index, color) ?? settlementArt.surface(key, color)
    if (!surface) return false
    const { image, offsetX, offsetY } = surface, z = camera.zoom
    const h = Math.max(1, Math.round(image.height * reveal)), top = image.height - h
    if (alpha !== 1) ctx!.globalAlpha = alpha
    ctx!.drawImage(image, 0, top, image.width, h, px + offsetX * z, py + (offsetY + top) * z, image.width * z, h * z)
    if (alpha !== 1) ctx!.globalAlpha = 1
    return true
  }

  function drawFallbackBuilding(item: PaintItem, z: number, px: number, py: number, reveal: number): void {
    if (paintLocalArt(item.sprite, 0, item.owner, px, py, reveal)) return
    const isEgyptian = item.sprite.includes('egyptian/'), isAsian = item.sprite.includes('asian/'), isAmazon = item.sprite.includes('amazon/')
    const wallLeft = isEgyptian ? '#d8bd84' : isAsian ? '#d8d2c0' : isAmazon ? '#a88a68' : '#c8bca6'
    const wallRight = isEgyptian ? '#b79960' : isAsian ? '#b7b09d' : isAmazon ? '#84694a' : '#a2957e'
    const roof = isEgyptian ? '#c59c3f' : isAsian ? '#2e6b58' : isAmazon ? '#356a49' : '#a84e38'
    const h = 18 * z * reveal, w = 20 * z, d = 10 * z
    ctx!.save()
    // Base shadow diamond
    ctx!.fillStyle = '#00000033'
    ctx!.beginPath(); ctx!.moveTo(px, py + d + 2 * z); ctx!.lineTo(px + w + 2 * z, py + 2 * z); ctx!.lineTo(px, py - d + 2 * z); ctx!.lineTo(px - w - 2 * z, py + 2 * z); ctx!.closePath(); ctx!.fill()
    // Left wall face
    ctx!.fillStyle = wallLeft
    ctx!.beginPath(); ctx!.moveTo(px - w, py); ctx!.lineTo(px, py + d); ctx!.lineTo(px, py + d - h); ctx!.lineTo(px - w, py - h); ctx!.closePath(); ctx!.fill()
    // Right wall face
    ctx!.fillStyle = wallRight
    ctx!.beginPath(); ctx!.moveTo(px + w, py); ctx!.lineTo(px, py + d); ctx!.lineTo(px, py + d - h); ctx!.lineTo(px + w, py - h); ctx!.closePath(); ctx!.fill()
    // Roof peak
    ctx!.fillStyle = roof
    ctx!.beginPath(); ctx!.moveTo(px, py - d - h - 6 * z * reveal); ctx!.lineTo(px + w + 2 * z, py - h); ctx!.lineTo(px, py + d - h); ctx!.lineTo(px - w - 2 * z, py - h); ctx!.closePath(); ctx!.fill()
    // Player pennant flag
    ctx!.fillStyle = ownerColor(item.owner)
    ctx!.fillRect(px - 1 * z, py - d - h - 14 * z * reveal, 8 * z, 5 * z)
    // Short readable label on completed buildings
    if (reveal >= 0.99 && z >= 0.65) {
      const raw = buildingSlugOf(item.sprite)
      const label = raw.replace(/-/g, ' ')
      ctx!.fillStyle = '#141a16cc'; ctx!.fillRect(px - 24 * z, py + d - 2 * z, 48 * z, 11 * z)
      ctx!.fillStyle = '#f2e8cc'; ctx!.font = `${Math.max(8, Math.round(8 * z))}px ui-sans-serif, system-ui`; ctx!.textAlign = 'center'
      ctx!.fillText(label.slice(0, 12), px, py + d + 6 * z)
    }
    ctx!.restore()
  }
  function showPlot(session: Session, player: number, building: string, center: Point): void {
    const rule = session.context.building.get(building)
    if (!rule) return
    const { map, players } = session.state, viewer = players[player - 1]!
    const tiles = plotTiles(map, rule, center)
    if (!tiles) { outline(session, [center], '#e4765a', 0.5); return }
    const owned: Point[] = [], frontier: Point[] = [], foreign: Point[] = [], unknown: Point[] = []
    for (const tile of tiles) {
      const group = !viewer.explored[tile] ? unknown : map.owner[tile] === player ? owned : map.owner[tile] ? foreign : frontier
      group.push(pointOf(map, tile))
    }
    outline(session, owned, '#85dcb2', 0.22)
    outline(session, frontier, '#f4bf60', 0.4)
    outline(session, foreign, '#ed7257', 0.54)
    outline(session, unknown, '#bbc3cb', 0.2)
    outline(session, [center], '#fff6dc', 0.66)
  }
  function outlinePoint(session: Session, x: number, y: number, color: string, alpha: number): void {
    const { map } = session.state, { width: mapW, height: mapH, elevation: mapElev } = map
    if (x < 0 || y < 0 || x >= mapW || y >= mapH) return
    const z = camera.zoom, camX = camera.x, camY = camera.y
    const viewer = session.state.players[terrainPlayer - 1]!, exp = viewer.explored, vis = viewer.visible, memElev = viewer.memory?.elevation
    const tile = y * mapW + x
    const elev = exp[tile] ? (memElev && vis[tile] === 0 ? memElev[tile]! : mapElev[tile]!) : 0
    const px = camX + (x * 16 - y * 8) * z, py = camY + (y * 9 - elev * 2) * z
    const hw = 8 * z, hh = 4.5 * z
    ctx!.fillStyle = color; ctx!.strokeStyle = color; ctx!.lineWidth = Math.max(1, z * 0.8)
    ctx!.beginPath()
    ctx!.moveTo(px - hw, py); ctx!.lineTo(px, py - hh); ctx!.lineTo(px + hw, py); ctx!.lineTo(px, py + hh); ctx!.closePath()
    ctx!.globalAlpha = alpha; ctx!.fill()
    ctx!.globalAlpha = Math.min(1, alpha * 3); ctx!.stroke()
    ctx!.globalAlpha = 1
  }
  function outlineFootprint(session: Session, ox: number, oy: number, fp: readonly (readonly [number, number])[], color: string, alpha: number): void {
    if (!fp.length) return
    const { map } = session.state, { width: mapW, height: mapH, elevation: mapElev } = map, z = camera.zoom, camX = camera.x, camY = camera.y
    const viewer = session.state.players[terrainPlayer - 1]!, exp = viewer.explored, vis = viewer.visible, memElev = viewer.memory?.elevation
    const hw = 8 * z, hh = 4.5 * z
    ctx!.fillStyle = color; ctx!.strokeStyle = color; ctx!.lineWidth = Math.max(1, z * 0.8)
    ctx!.beginPath()
    let any = false
    for (let i = 0; i < fp.length; i++) {
      const offset = fp[i]!, x = ox + offset[0], y = oy + offset[1]
      if (x < 0 || y < 0 || x >= mapW || y >= mapH) continue
      const tile = y * mapW + x
      const elev = exp[tile] ? (memElev && vis[tile] === 0 ? memElev[tile]! : mapElev[tile]!) : 0
      const px = camX + (x * 16 - y * 8) * z, py = camY + (y * 9 - elev * 2) * z
      ctx!.moveTo(px - hw, py); ctx!.lineTo(px, py - hh); ctx!.lineTo(px + hw, py); ctx!.lineTo(px, py + hh); ctx!.closePath()
      any = true
    }
    if (!any) return
    ctx!.globalAlpha = alpha; ctx!.fill()
    ctx!.globalAlpha = Math.min(1, alpha * 3); ctx!.stroke()
    ctx!.globalAlpha = 1
  }
  function outline(session: Session, tiles: Point[], color: string, alpha: number): void {
    if (!tiles.length) return
    const { map } = session.state, { width: mapW, height: mapH, elevation: mapElev } = map, z = camera.zoom, camX = camera.x, camY = camera.y
    const viewer = session.state.players[terrainPlayer - 1]!, exp = viewer.explored, vis = viewer.visible, memElev = viewer.memory?.elevation
    const hw = 8 * z, hh = 4.5 * z
    ctx!.fillStyle = color; ctx!.strokeStyle = color; ctx!.lineWidth = Math.max(1, z * 0.8)
    ctx!.beginPath()
    let any = false
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i]!
      if (t.x < 0 || t.y < 0 || t.x >= mapW || t.y >= mapH) continue
      const tile = t.y * mapW + t.x
      const elev = exp[tile] ? (memElev && vis[tile] === 0 ? memElev[tile]! : mapElev[tile]!) : 0
      const px = camX + (t.x * 16 - t.y * 8) * z, py = camY + (t.y * 9 - elev * 2) * z
      ctx!.moveTo(px - hw, py); ctx!.lineTo(px, py - hh); ctx!.lineTo(px + hw, py); ctx!.lineTo(px, py + hh); ctx!.closePath()
      any = true
    }
    if (!any) return
    ctx!.globalAlpha = alpha; ctx!.fill()
    ctx!.globalAlpha = Math.min(1, alpha * 3); ctx!.stroke()
    ctx!.globalAlpha = 1
  }
  const RING_STEP_X = [1, 0, -1, -1, 0, 1] as const
  const RING_STEP_Y = [1, 1, 0, -1, -1, 0] as const
  function ring(session: Session, center: Point, radius: number): void {
    const { map } = session.state, { width: mapW, height: mapH, elevation: mapElev } = map, z = camera.zoom, camX = camera.x, camY = camera.y
    const viewer = session.state.players[terrainPlayer - 1]!, exp = viewer.explored, vis = viewer.visible, memElev = viewer.memory?.elevation, dotR = 1.6 * z
    const stakeGroup = z >= 0.55 ? lookupDirect('vfx:workarea-mark') : null
    const stakeFrame = stakeGroup?.frames.length ? stakeGroup.frames[Math.min(stakeGroup.frames.length - 1, 1)]! : null
    const stakeStride = Math.max(2, Math.floor(radius / 2))
    let stepIdx = 0
    ctx!.fillStyle = '#f2df9c'
    ctx!.beginPath()
    let any = false
    const stakeCoords: number[] = []
    const plotDot = (x: number, y: number): void => {
      if (x < 0 || y < 0 || x >= mapW || y >= mapH) return
      const tile = y * mapW + x
      const elev = memElev && exp[tile] === 1 && vis[tile] === 0 ? memElev[tile]! : mapElev[tile]!
      const px = camX + (x * 16 - y * 8) * z, py = camY + (y * 9 - elev * 2) * z
      if (stakeFrame?.width && (stepIdx % stakeStride === 0)) {
        stakeCoords.push(px, py)
      }
      else {
        ctx!.moveTo(px + dotR, py); ctx!.arc(px, py, dotR, 0, Math.PI * 2)
        any = true
      }
      stepIdx++
    }
    if (radius <= 0) {
      plotDot(center.x, center.y)
    }
    else {
      let x = center.x, y = center.y - radius
      for (let edge = 0; edge < 6; edge++) {
        const dx = RING_STEP_X[edge]!, dy = RING_STEP_Y[edge]!
        for (let step = 0; step < radius; step++) {
          plotDot(x, y)
          x += dx; y += dy
        }
      }
    }
    if (any) ctx!.fill()
    if (stakeCoords.length > 0 && stakeGroup && stakeFrame?.width) {
      for (let i = 0; i < stakeCoords.length; i += 2) {
        ctx!.drawImage(stakeGroup.image, stakeFrame.x, stakeFrame.y, stakeFrame.width, stakeFrame.height, stakeCoords[i]! + stakeFrame.offsetX * z, stakeCoords[i + 1]! + stakeFrame.offsetY * z, stakeFrame.width * z, stakeFrame.height * z)
      }
    }
  }

  resize()
  return {
    camera, resize, draw, drawShared, home,
    /** Canvas coordinates of a view point under the current camera. */
    screen: toScreen,
    siegeIcons: siegeArt.icons,
    settlementIcon: settlementArt.icon,
    overlayIcon,
    ping,
    popup,
    effect: triggerEffect,
    hasActivePings: () => pings.length > 0 || vfx.activeCount > 0 || vfx.activePopups > 0 || vfx.shake > 0.05,
    setAssets(value: Atlas) { siegeArt.dispose(); settlementArt.dispose(); clearTinted(); overlayIcons.clear(); frameIndexCache.clear(); groupCache.clear(); directGroupCache.clear(); borderBodyCache = undefined; borderMaskCache = undefined; borderTintedCache = []; factionOverlayRequested.clear(); atlas = value; terrain.setAssets(value) },
    setOverlay(overlay: AtlasOverlay | null) { if (atlas) atlas.overlay = overlay; clearTinted(); overlayIcons.clear(); frameIndexCache.clear(); groupCache.clear(); directGroupCache.clear(); borderBodyCache = undefined; borderMaskCache = undefined; borderTintedCache = [] },
    setPlayerSlots(slots: readonly number[]) { playerSlots = slots; ownerColors = []; borderTintedCache = []; terrain.clear() },
    setQuality(next: GraphicsQuality) { if (quality !== next) { quality = next; resize() } },
    getQuality: () => quality,
    tintedFrameCount: () => tinted.size + composed.size,
    /** Retained capacity and summed raster bytes drawn this frame, not RSS/GPU memory. */
    terrainCacheMemory: terrain.cacheMemory,
    terrainFrameMemory: terrain.frameMemory,
    terrainMaterialMemory: terrain.materialMemory,
    dispose() {
      vfx.clear(); siegeArt.dispose(); settlementArt.dispose(); clearTinted()
      frameIndexCache.clear(); groupCache.clear(); directGroupCache.clear()
      borderBodyCache = undefined; borderMaskCache = undefined; borderTintedCache = []
      terrain.dispose(); waterFeatureIndex = null; ambientFloraIndex = null; coastalWreckIndex = null
      if (cloudShadowSprite) { cloudShadowSprite.width = 0; cloudShadowSprite.height = 0 }
      if (duskTorchSprite) { duskTorchSprite.width = 0; duskTorchSprite.height = 0 }
      if (rainTorchSprite) { rainTorchSprite.width = 0; rainTorchSprite.height = 0 }
      cloudShadowSprite = undefined; duskTorchSprite = undefined; rainTorchSprite = undefined
      revealMask = null; atlas = null
    },
    invalidate() { ownerColors = []; clearTinted(); borderTintedCache = []; paddedStaticSession = null; cachedSceneSession = null; terrain.clear() },
    exportPostcardDataUrl(meta: { title: string, civilization: string, time: string, population: number, score?: number }): string | null {
      if (canvas.width <= 0 || canvas.height <= 0) return null
      try {
        const footerH = Math.max(44, Math.round(canvas.height * 0.08))
        const out = canvas.ownerDocument.createElement('canvas')
        out.width = canvas.width
        out.height = canvas.height + footerH
        const c = out.getContext('2d')
        if (!c) return null
        c.drawImage(canvas, 0, 0)
        c.fillStyle = '#140f0a'
        c.fillRect(0, canvas.height, out.width, footerH)
        c.strokeStyle = 'rgba(242, 200, 100, 0.55)'
        c.lineWidth = Math.max(2, Math.round(footerH * 0.04))
        c.strokeRect(2, 2, out.width - 4, out.height - 4)
        c.beginPath()
        c.moveTo(0, canvas.height + 1)
        c.lineTo(out.width, canvas.height + 1)
        c.stroke()
        const fontSize = Math.max(13, Math.round(footerH * 0.36))
        c.fillStyle = '#f5d27a'
        c.font = `700 ${fontSize}px ui-serif, Georgia, serif`
        c.textAlign = 'left'
        c.textBaseline = 'middle'
        c.fillText(`The Settlers III · ${meta.title}`, Math.round(footerH * 0.4), canvas.height + footerH / 2)
        c.fillStyle = '#e7dfd2'
        c.font = `500 ${Math.max(11, Math.round(footerH * 0.28))}px ui-sans-serif, system-ui`
        c.textAlign = 'right'
        const scorePart = meta.score !== undefined ? ` · Score ${meta.score}` : ''
        c.fillText(`${meta.civilization} · Pop ${meta.population}${scorePart} · ${meta.time}`, out.width - Math.round(footerH * 0.4), canvas.height + footerH / 2)
        return out.toDataURL('image/png')
      }
      catch { return null }
    },
    tileScreen(session: Session, player: number, tile: Point): Point {
      const map = session.state.map
      const viewer = session.state.players[player - 1]!
      return toScreen(toView(tile.x, tile.y, perceivedHeight(map, viewer, tile.y * map.width + tile.x)))
    },
    pick(session: Session, clientX: number, clientY: number, rect = canvas.getBoundingClientRect()): Point | null {
      const viewer = session.state.players[terrainPlayer - 1] ?? session.state.players[0]!
      return pick(session.state.map, (clientX - rect.left - camera.x) / camera.zoom, (clientY - rect.top - camera.y) / camera.zoom, tile => perceivedHeight(session.state.map, viewer, tile))
    },
  }
}
export type Renderer = ReturnType<typeof createRenderer>
