import { createSettlementArt } from './settlement-art'
import { createSiegeArt } from './siege-art'
import { applySourceTerrainFace } from './terrain-faces'
import { createTerrainMaterials } from './terrain-materials'
import { colorTorsoPixels, DEFAULT_PLAYER_SLOTS, playerCSS } from './player-colors'
import type { Atlas, AtlasFrame, AtlasOverlay } from './assets'
import type { Point, Session, RulesProfile } from './engine'
import type { WatchItem } from './watch-frame'
import { pick, toView } from './engine'
import { hasWorkingArea } from './engine/rules'
import { buildingArt, scene, type SeatMotion } from './scene'
import { plotTiles } from './engine/site-claim'
import { pointOf } from './engine/geometry'
import { perceivedHeight } from './engine/perception'
import { createVfxPool, cameraShakeOffset, type ParticleKind } from './vfx'
import { evaluatePlacementYield } from './placement-yield'
import { drawAmbientWildlife, drawBottleneckTraceOverlay, drawGrowthAndWorldDetails, drawLevellingEffortDots, drawLivingWorldEffects, drawLogisticsHeatmapOverlay, drawPatrolWaypointOverlay, drawPlacementWorkingAreaRing, drawSupplyChainOverlay } from './renderer-overlays'

// Presentation reads the session and the viewing player's sight. It never
// changes simulation state. Foreign units require current sight; persistent
// objects outside sight use the player's retained observations.
export interface Camera { x: number, y: number, zoom: number }
export type AtmosphereMode = 'daylight' | 'dusk' | 'mist' | 'rain' | 'cycle'

/** Resolves the dynamic 8-minute weather/time-of-day cycle deterministically from world elapsed time. */
export function resolveCycleAtmosphere(timeSec: number): 'daylight' | 'dusk' | 'mist' {
  const phase = ((timeSec % 480) + 480) % 480
  if (phase < 300) return 'daylight'
  if (phase < 405) return 'dusk'
  return 'mist'
}
type PaintItem = WatchItem & { entity?: number, cargoCount?: number, productivity?: 'active' | 'waiting' | 'stalled', aura?: 'bless' | 'curse' | 'frozen', diggers?: number, builders?: number, chopProgress?: number, workProgress?: number, profession?: string }
export interface TerrainLayer {
  width: number, height: number
  explored: Uint8Array, visible: Uint8Array, owner?: Uint8Array
  heightAt: (tile: number) => number
  kindAt: (tile: number) => number
  rules: RulesProfile
  source: object
  revision: string
}
const CHUNK = 32
const TERRAIN_CACHE_BYTES = 64 * 1024 * 1024
const CHUNK_STRIDE = CHUNK + 1
const CHUNK_VERTS = CHUNK_STRIDE * CHUNK_STRIDE
const chunkX = new Float64Array(CHUNK_VERTS)
const chunkY = new Float64Array(CHUNK_VERTS)
const chunkU = new Float64Array(CHUNK_VERTS)
const chunkV = new Float64Array(CHUNK_VERTS)
const chunkLight = new Float64Array(CHUNK_VERTS)
const chunkKind = new Uint8Array(CHUNK_VERTS)

type RendererIntervention = NonNullable<NonNullable<RulesProfile['religion']>['interventions']>[number]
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
  // The pinned reference's ScreenPosition starts at 100%, preserving original sprite pixels.
  const camera: Camera = { x: 0, y: 0, zoom: 1 }
  const chunks = new Map<string, { canvas: HTMLCanvasElement, left: number, top: number, bounds: ReturnType<typeof chunkBounds>, signature: string, inputs: Uint8Array, lastFrame: number }>()
  let terrainBytes = 0, terrainInputBytes = 0, terrainFrameBytes = 0, terrainFrameBuilds = 0, terrainDrawId = 0, terrainSession: object | null = null, terrainPlayer = 0, chunkScale = 2
  function retireChunk(key: string): void {
    const chunk = chunks.get(key)!
    terrainBytes -= chunk.canvas.width * chunk.canvas.height * 4
    terrainInputBytes -= chunk.inputs.byteLength
    chunk.canvas.width = 0; chunk.canvas.height = 0; chunks.delete(key)
  }
  const terrainFrame = canvas.ownerDocument.createElement('canvas')
  terrainFrame.width = terrainFrame.height = 0
  const terrainContext = terrainFrame.getContext('2d')!
  const clearChunks = (): void => { for (const key of chunks.keys()) retireChunk(key); terrainFrame.width = terrainFrame.height = 0 }
  function reserveTerrain(bytes: number): void {
    while (chunks.size && terrainBytes + bytes > TERRAIN_CACHE_BYTES) retireChunk(chunks.keys().next().value!)
  }
  let materials: ReturnType<typeof createTerrainMaterials> | null = null
  let playerSlots: readonly number[] = DEFAULT_PLAYER_SLOTS
  let ownerColors: (string | undefined)[] = []
  const ownerColor = (owner: number): string => ownerColors[owner] ?? (ownerColors[owner] = playerCSS(playerSlots, owner))
  const tinted = new Map<string, HTMLCanvasElement>(), tintLimit = 512
  const clearTinted = (): void => { for (const surface of tinted.values()) { surface.width = 0; surface.height = 0 }; tinted.clear() }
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
  type PingKind = 'gold' | 'move' | 'attack' | 'alert' | 'spell' | 'flare'
  const pings: { x: number, y: number, age: number, kind: PingKind }[] = []
  const vfx = createVfxPool(320)
  let lastVfxTime: number | null = null
  const FORGE_BUILDINGS = new Set(['iron-smelter', 'gold-smelter', 'weaponsmith', 'toolsmith', 'bakery', 'charcoal-burner'])
  const trackedSites = new Set<number>()
  const lastSoldierHp = new Map<number, number>()
  const lastSoldierPos = new Map<number, { vx: number, vy: number, owner: number }>()
  let trackedSession: object | null = null
  let footTraffic: Uint8Array | null = null
  let footTrafficTick = -1
  function updateFootTraffic(session: Session, player: number): void {
    const { map, settlers, tick } = session.state
    const len = map.width * map.height
    if (!footTraffic || footTraffic.length !== len) {
      footTraffic = new Uint8Array(len)
      footTrafficTick = -1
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
      if (cur < 250) footTraffic[t] = Math.min(255, cur + 3)
    }
    // Gentle gradual grass regrowth on unused footpaths every 200 ticks.
    if (tick > 0 && tick % 200 === 0) {
      for (let i = 0; i < len; i++) {
        if (footTraffic[i]! > 0) footTraffic[i] = footTraffic[i]! - 1
      }
    }
  }
  function drawLivingTerrain(session: Session, player: number, yMin: number, yMax: number, columns: (y: number) => [number, number]): void {
    const { map } = session.state, viewer = session.state.players[player - 1]
    if (!viewer) return
    const { width: mapW, height: mapH, elevation: mapElev, terrain: mapTerr, resource: mapResource, resourceAmount: mapResourceAmount } = map
    const fishGoodId = session.rules.goods.indexOf('fish') + 1
    const exp = viewer.explored, vis = viewer.visible, memElev = viewer.memory?.elevation, memTerr = viewer.memory?.terrain
    const terrains = session.rules.terrain
    const z = camera.zoom, camX = camera.x, camY = camera.y
    const rowStart = Math.max(1, yMin), rowEnd = Math.min(mapH - 2, yMax)

    // 1. Dynamic worn footpaths along frequent carrier corridors (Settlers III Wuselfaktor).
    if (footTraffic && z >= 0.55) {
      ctx!.save()
      for (let y = rowStart; y <= rowEnd; y++) {
        const [xMin, xMax] = columns(y)
        const colStart = Math.max(1, xMin), colEnd = Math.min(mapW - 2, xMax)
        const row = y * mapW
        for (let x = colStart; x <= colEnd; x++) {
          const t = row + x
          const wear = footTraffic[t]!
          if (wear < 12 || exp[t] !== 1) continue
          const alpha = Math.min(0.36, ((wear - 10) / 140) * (vis[t] === 1 ? 0.36 : 0.18))
          const el = memElev && vis[t] === 0 ? memElev[t]! : mapElev[t]!
          const px = camX + (x * 16 - y * 8) * z, py = camY + (y * 9 - el * 2) * z
          ctx!.fillStyle = `rgba(154, 126, 86, ${alpha.toFixed(3)})`
          ctx!.beginPath()
          ctx!.ellipse(px, py, 6.2 * z, 3.2 * z, 0, 0, Math.PI * 2)
          ctx!.fill()
        }
      }
      ctx!.restore()
    }

    // 2. Animated water shimmer, coastal surf, and fish ripples (disabled under reduced motion).
    if (frameReduceMotion || z < 0.45) return
    ctx!.save()
    const timeSec = frameTime * 0.001
    for (let y = rowStart; y <= rowEnd; y++) {
      const [xMin, xMax] = columns(y)
      const colStart = Math.max(1, xMin), colEnd = Math.min(mapW - 2, xMax)
      const row = y * mapW
      for (let x = colStart; x <= colEnd; x++) {
        const t = row + x
        if (exp[t] !== 1) continue
        const kind = memTerr && vis[t] === 0 ? memTerr[t]! : mapTerr[t]!
        const ground = terrains[kind]
        if (!ground?.water) continue
        const hash = ((x * 374761393 + y * 668265263) >>> 0)
        const el = memElev && vis[t] === 0 ? memElev[t]! : mapElev[t]!
        const px = camX + (x * 16 - y * 8) * z, py = camY + (y * 9 - el * 2) * z
        const isVis = vis[t] === 1
        // Shoreline foam where water borders dry land.
        const bordersLand = !terrains[mapTerr[t - 1]!]?.water || !terrains[mapTerr[t + 1]!]?.water
          || !terrains[mapTerr[t - mapW]!]?.water || !terrains[mapTerr[t + mapW]!]?.water
        if (bordersLand && (hash & 1) === 0) {
          const wave = Math.sin(timeSec * 2.1 + (hash & 63) * 0.25)
          const alpha = (0.14 + 0.1 * wave) * (isVis ? 1 : 0.45)
          ctx!.strokeStyle = `rgba(225, 244, 255, ${alpha.toFixed(3)})`
          ctx!.lineWidth = Math.max(1, 1.1 * z)
          ctx!.beginPath()
          ctx!.moveTo(px - 4.5 * z, py + wave * 0.8 * z)
          ctx!.lineTo(px + 4.5 * z, py - wave * 0.6 * z)
          ctx!.stroke()
        }
        else if ((hash & 7) === 0) {
          const glint = 0.5 + 0.5 * Math.sin(timeSec * 2.6 + (hash & 255) * 0.17)
          if (glint > 0.62) {
            const alpha = (glint - 0.62) * 0.72 * (isVis ? 1 : 0.4)
            ctx!.strokeStyle = `rgba(218, 240, 255, ${alpha.toFixed(3)})`
            ctx!.lineWidth = Math.max(1, 1.0 * z)
            ctx!.beginPath()
            ctx!.moveTo(px - 3 * z, py)
            ctx!.lineTo(px + 3 * z, py)
            ctx!.stroke()
          }
        }
        // Subtle fish ripples over active fish deposits in sight.
        if (isVis && fishGoodId > 0 && mapResource[t] === fishGoodId && mapResourceAmount[t]! > 0 && (hash & 3) === 0) {
          const phase = ((timeSec * 0.45 + (hash & 31) * 0.19) % 1 + 1) % 1
          if (phase < 0.45) {
            const p = phase / 0.45
            ctx!.strokeStyle = `rgba(232, 248, 255, ${((1 - p) * 0.42).toFixed(3)})`
            ctx!.lineWidth = Math.max(0.9, 1.0 * z)
            ctx!.beginPath()
            ctx!.ellipse(px, py, (2 + p * 6) * z, (1 + p * 3) * z, 0, 0, Math.PI * 2)
            ctx!.stroke()
          }
        }
      }
    }
    ctx!.restore()
  }
  function drawAmbientBirds(session: Session, player: number): void {
    if (frameReduceMotion || camera.zoom < 0.55) return
    const { map } = session.state, viewer = session.state.players[player - 1]
    if (!viewer) return
    const z = camera.zoom, t = frameTime * 0.001
    ctx!.save()
    ctx!.strokeStyle = 'rgba(34, 26, 20, 0.52)'
    ctx!.lineWidth = Math.max(1, 1.15 * z)
    for (let i = 0; i < 4; i++) {
      const fx = ((t * (1.8 + i * 0.35) + i * 29) % map.width + map.width) % map.width
      const fy = ((t * (0.9 + (i % 2) * 0.4) + i * 23) % map.height + map.height) % map.height
      const tx = Math.floor(fx), ty = Math.floor(fy)
      if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue
      const tile = ty * map.width + tx
      if (viewer.visible[tile] !== 1) continue
      const px = camera.x + (fx * 16 - fy * 8) * z
      const py = camera.y + (fy * 9 - 22) * z
      if (px < -20 || py < -20 || px > width + 20 || py > height + 20) continue
      const flap = Math.sin(t * 7.5 + i * 2.1) * 2.4 * z
      ctx!.beginPath()
      ctx!.moveTo(px - 4.5 * z, py + flap)
      ctx!.quadraticCurveTo(px - 1.5 * z, py - 2 * z, px, py)
      ctx!.quadraticCurveTo(px + 1.5 * z, py - 2 * z, px + 4.5 * z, py + flap)
      ctx!.stroke()
    }
    // Subtle sunlit water glints across visible ocean and river tiles.
    if (z >= 0.65) {
      for (let i = 0; i < 10; i++) {
        const seedX = ((Math.floor(t * 0.35 + i * 7) * 37 + i * 53) % map.width + map.width) % map.width
        const seedY = ((Math.floor(t * 0.25 + i * 11) * 41 + i * 29) % map.height + map.height) % map.height
        const tile = seedY * map.width + seedX
        if (viewer.visible[tile] !== 1) continue
        const terrain = session.context.terrain[map.terrain[tile]!]
        if (!terrain || (!terrain.water && terrain.id !== 'river-1')) continue
        const px = camera.x + (seedX * 16 - seedY * 8) * z
        const py = camera.y + (seedY * 9) * z
        if (px < -16 || py < -16 || px > width + 16 || py > height + 16) continue
        const shimmer = 0.16 + 0.34 * Math.abs(Math.sin(t * 2.6 + i * 1.3))
        ctx!.fillStyle = `rgba(248, 240, 206, ${shimmer.toFixed(3)})`
        ctx!.fillRect(px - 3.5 * z, py - 0.6 * z, 7 * z, 1.2 * z)
      }
    }
    // Subtle ambient meadow butterflies & desert dust motes over currently visible terrain.
    for (let i = 0; i < 6; i++) {
      const fx = ((t * (0.45 + (i % 3) * 0.16) + i * 19.7 + Math.sin(t * 1.4 + i) * 1.6) % map.width + map.width) % map.width
      const fy = ((t * (0.32 + (i % 2) * 0.21) + i * 17.3 + Math.cos(t * 1.1 + i) * 1.4) % map.height + map.height) % map.height
      const tx = Math.floor(fx), ty = Math.floor(fy)
      if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue
      const tile = ty * map.width + tx
      if (viewer.visible[tile] !== 1) continue
      const terrain = session.context.terrain[map.terrain[tile]!]
      if (!terrain || terrain.water) continue
      const px = camera.x + (fx * 16 - fy * 8) * z
      const py = camera.y + (fy * 9 - (map.elevation[tile] ?? 0) * 2 - 4) * z
      if (px < -12 || py < -12 || px > width + 12 || py > height + 12) continue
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
        ctx!.fillStyle = `rgba(255, 232, 128, ${(0.82 * pulse).toFixed(3)})`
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
    ctx!.restore()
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
    const mode = rawMode === 'cycle' ? resolveCycleAtmosphere(frameTime) : rawMode
    ctx!.save()
    if (mode === 'dusk') {
      const grad = ctx!.createLinearGradient(0, 0, 0, height)
      grad.addColorStop(0, 'rgba(224, 128, 48, 0.14)')
      grad.addColorStop(0.55, 'rgba(186, 98, 42, 0.08)')
      grad.addColorStop(1, 'rgba(38, 22, 54, 0.2)')
      ctx!.fillStyle = grad
      ctx!.fillRect(0, 0, width, height)
    }
    else if (mode === 'mist') {
      const grad = ctx!.createLinearGradient(0, 0, 0, height)
      grad.addColorStop(0, 'rgba(208, 224, 232, 0.14)')
      grad.addColorStop(1, 'rgba(180, 204, 214, 0.06)')
      ctx!.fillStyle = grad
      ctx!.fillRect(0, 0, width, height)
      if (!frameReduceMotion) {
        const t = frameTime * 0.00018
        ctx!.fillStyle = 'rgba(226, 238, 244, 0.09)'
        for (let i = 0; i < 4; i++) {
          const cx = (((t * (90 + i * 24) + i * 240) % (width + 360)) - 180)
          const cy = height * (0.18 + i * 0.22)
          ctx!.beginPath()
          ctx!.ellipse(cx, cy, 170 + i * 28, 42 + i * 10, 0, 0, Math.PI * 2)
          ctx!.fill()
        }
      }
    }
    else if (mode === 'rain') {
      ctx!.fillStyle = 'rgba(18, 32, 48, 0.14)'
      ctx!.fillRect(0, 0, width, height)
      if (!frameReduceMotion) {
        const t = frameTime * 0.42
        ctx!.strokeStyle = 'rgba(196, 226, 248, 0.28)'
        ctx!.lineWidth = 1
        ctx!.beginPath()
        for (let i = 0; i < 64; i++) {
          const rx = ((i * 97 + t * 0.35) % (width + 80)) - 40
          const ry = ((i * 53 + t * 1.15) % (height + 60)) - 30
          ctx!.moveTo(rx, ry)
          ctx!.lineTo(rx - 5, ry + 14)
        }
        ctx!.stroke()
      }
    }
    if (mode === 'daylight' && !frameReduceMotion) {
      // Soft drifting cloud shadows anchored in world space and blitted from a cached sprite
      // so viewport clipping during canvas resize never perturbs Bezier anti-aliasing.
      const sprite = getCloudShadowSprite()
      if (sprite) {
        ctx!.imageSmoothingEnabled = true
        const z = camera.zoom
        const t = frameTime * 0.00009
        const span = 1600
        for (let i = 0; i < 3; i++) {
          const wx = (((t * (75 + i * 22) + i * 520) % span) + span) % span - 240
          const wy = 160 + i * 290
          const rw = Math.round((190 + i * 35) * z)
          const rh = Math.round((62 + i * 16) * z)
          const cx = Math.round(camera.x + wx * z)
          const cy = Math.round(camera.y + wy * z)
          ctx!.drawImage(sprite, cx - rw, cy - rh, rw * 2, rh * 2)
        }
      }
    }
    ctx!.restore()
  }
  function drawTorchlight(session: Session, player: number, rawMode: AtmosphereMode): void {
    const mode = rawMode === 'cycle' ? resolveCycleAtmosphere(frameTime) : rawMode
    if (mode !== 'dusk' && mode !== 'rain') return
    const { map } = session.state, viewer = session.state.players[player - 1]
    if (!viewer) return
    const z = camera.zoom
    if (z < 0.45) return
    const flicker = frameReduceMotion ? 1 : 0.92 + 0.08 * Math.sin(frameTime * 0.008)
    ctx!.save()
    ctx!.globalCompositeOperation = 'lighter'
    for (const b of session.state.buildings.values()) {
      if (b.phase !== 'active') continue
      const tile = b.y * map.width + b.x
      if (b.owner !== player && viewer.visible[tile] !== 1) continue
      const v = toView(b.x, b.y, perceivedHeight(map, viewer, tile))
      const px = camera.x + v.x * z, py = camera.y + (v.y - 12) * z
      if (px < -60 || py < -60 || px > width + 60 || py > height + 60) continue
      const r = (mode === 'dusk' ? 38 : 26) * z * flicker
      const grad = ctx!.createRadialGradient(px, py, 2 * z, px, py, r)
      grad.addColorStop(0, mode === 'dusk' ? 'rgba(255, 198, 102, 0.24)' : 'rgba(255, 192, 108, 0.14)')
      grad.addColorStop(1, 'rgba(255, 160, 60, 0)')
      ctx!.fillStyle = grad
      ctx!.beginPath(); ctx!.arc(px, py, r, 0, Math.PI * 2); ctx!.fill()
      // Crisp warm window lantern gleam on residences, bakeries, taverns, and temples
      if (z >= 0.65 && (b.type.includes('residence') || b.type === 'bakery' || b.type === 'castle' || b.type.includes('temple'))) {
        ctx!.fillStyle = `rgba(255, 224, 138, ${(0.55 * flicker).toFixed(3)})`
        ctx!.fillRect(px - 4 * z, py - 4 * z, 2.4 * z, 3 * z)
        ctx!.fillRect(px + 2.5 * z, py - 4 * z, 2.4 * z, 3 * z)
      }
    }
    ctx!.restore()
  }
  function drawSupplyChainArcs(session: Session, player: number, selectedId: number | null): void {
    drawSupplyChainOverlay(ctx!, session, player, selectedId, {
      toScreen,
      zoom: camera.zoom,
      frameTime,
      reduceMotion: frameReduceMotion,
    })
  }
  function drawParticles(): void {
    if (frameReduceMotion || vfx.activeCount === 0) return
    const z = camera.zoom
    ctx!.save()
    for (let i = 0; i < vfx.pool.length; i++) {
      const p = vfx.pool[i]!
      if (!p.active) continue
      const t = p.age / p.life
      const alpha = Math.max(0, 1 - t)
      const px = camera.x + p.vx * z
      const py = camera.y + p.vy * z
      if (px < -30 || py < -30 || px > width + 30 || py > height + 30) continue
      ctx!.globalAlpha = alpha * (p.kind === 'dust' ? 0.45 : p.kind === 'wake' || p.kind === 'splash' ? 0.52 : 0.9)
      if (p.kind === 'wake' || p.kind === 'splash') {
        const r = (p.size + t * (p.kind === 'wake' ? 9 : 6)) * z
        ctx!.strokeStyle = p.color
        ctx!.lineWidth = Math.max(1, 1.3 * z)
        ctx!.beginPath(); ctx!.ellipse(px, py, r, r * 0.52, 0, 0, Math.PI * 2); ctx!.stroke()
      }
      else if (p.kind === 'ghost') {
        ctx!.globalAlpha = alpha * 0.72
        ctx!.fillStyle = p.color
        const r = p.size * z
        ctx!.beginPath(); ctx!.arc(px, py - r * 0.6, r * 0.65, 0, Math.PI * 2); ctx!.fill()
        ctx!.beginPath(); ctx!.ellipse(px, py + r * 0.35, r * 0.55, r * 0.9, 0, 0, Math.PI * 2); ctx!.fill()
      }
      else {
        ctx!.fillStyle = p.color
        const r = Math.max(0.8, p.size * (p.kind === 'dust' ? (0.8 + t * 0.9) : (1 - t * 0.4)) * z)
        ctx!.beginPath(); ctx!.arc(px, py, r, 0, Math.PI * 2); ctx!.fill()
      }
    }
    ctx!.restore()
  }
  function drawPopups(): void {
    if (frameReduceMotion || vfx.activePopups === 0) return
    const z = camera.zoom
    ctx!.save()
    setFont(`700 ${Math.max(10, Math.round(11 * Math.min(1.4, Math.max(0.85, z))))}px ui-sans-serif, system-ui`)
    ctx!.textAlign = 'center'
    for (let i = 0; i < vfx.popups.length; i++) {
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
  function drawBuildingMotion(item: PaintItem, px: number, py: number, z: number): void {
    if (frameReduceMotion || z < 0.45) return
    const slug = item.sprite.split('/').pop()?.replace(/^building:/, '') ?? ''
    const seed = (item.entity ?? 1) * 0.73
    if (slug === 'mill' || slug === 'windmill') {
      const cx = px + 3 * z, cy = py - 27 * z
      const angle = frameTime * 0.0022 + seed
      const len = 13 * z
      ctx!.save()
      ctx!.translate(cx, cy)
      ctx!.rotate(angle)
      for (let b = 0; b < 4; b++) {
        ctx!.rotate(Math.PI / 2)
        ctx!.strokeStyle = '#5c3b1e'
        ctx!.lineWidth = Math.max(1.2, 1.5 * z)
        ctx!.beginPath(); ctx!.moveTo(0, 0); ctx!.lineTo(len, 0); ctx!.stroke()
        ctx!.fillStyle = 'rgba(246, 234, 206, 0.84)'
        ctx!.fillRect(3.2 * z, 0.8 * z, len - 3.6 * z, 3.2 * z)
      }
      ctx!.fillStyle = '#3b2412'
      ctx!.beginPath(); ctx!.arc(0, 0, 2 * z, 0, Math.PI * 2); ctx!.fill()
      ctx!.restore()
    }
    else if (slug === 'waterworks' || slug === 'sawmill') {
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
      ctx!.save()
      ctx!.fillStyle = `rgba(216, 242, 255, ${(0.55 * (1 - splash)).toFixed(3)})`
      ctx!.beginPath(); ctx!.arc(cx + Math.sin(splash * 8) * 3 * z, cy + r + 1 * z - splash * 3 * z, 1.4 * z, 0, Math.PI * 2); ctx!.fill()
      ctx!.restore()
    }
    else if (slug === 'small-temple' || slug === 'big-temple') {
      ctx!.save()
      for (let i = 0; i < 3; i++) {
        const phase = ((frameTime * 0.0007 + seed + i * 0.33) % 1 + 1) % 1
        const ix = px + Math.sin(phase * 5 + i) * 4 * z
        const iy = py - 34 * z - phase * 18 * z
        ctx!.fillStyle = `rgba(255, 224, 130, ${(0.46 * (1 - phase)).toFixed(3)})`
        ctx!.beginPath(); ctx!.arc(ix, iy, (1.4 + phase * 2.1) * z, 0, Math.PI * 2); ctx!.fill()
      }
      ctx!.restore()
    }
  }
  function triggerEffect(session: Session, tile: Point, kind: 'siege' | 'demolish' | 'combat' | 'spell-bless' | 'spell-freeze' | 'spell-curse' | 'flare'): void {
    if (frameReduceMotion) return
    const { map } = session.state
    const idx = Math.max(0, Math.min(map.width * map.height - 1, tile.y * map.width + tile.x))
    const v = toView(tile.x, tile.y, map.elevation[idx] ?? 0)
    if (kind === 'siege') { vfx.burst('dust', v.x, v.y, 14); vfx.burst('spark', v.x, v.y, 10); vfx.addShake(3.6) }
    else if (kind === 'demolish') { vfx.burst('dust', v.x, v.y, 16); vfx.burst('chip', v.x, v.y, 8); vfx.addShake(2.6) }
    else if (kind === 'combat') { vfx.burst('spark', v.x, v.y, 6) }
    else if (kind === 'flare') { ping(tile, 'flare'); vfx.burst('spell-bless', v.x, v.y, 10) }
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
      const duration = p.kind === 'move' || p.kind === 'attack' ? 0.95 : p.kind === 'spell' ? 1.8 : p.kind === 'flare' ? 2.4 : 1.4
      const age = p.age / duration
      if (age >= 1) { pings.splice(i, 1); continue }
      if (p.x < 0 || p.y < 0 || p.x >= map.width || p.y >= map.height) continue
      const tile = p.y * map.width + p.x
      const elev = viewer.explored[tile] ? perceivedHeight(map, viewer, tile) : 0
      const v = toView(p.x, p.y, elev)
      const px = camera.x + v.x * z, py = camera.y + v.y * z
      const alpha = (1 - age) * 0.88
      const rgb = p.kind === 'move' ? '122, 232, 152' : p.kind === 'attack' ? '248, 114, 96' : p.kind === 'alert' ? '255, 178, 72' : p.kind === 'spell' ? '255, 224, 128' : p.kind === 'flare' ? '110, 228, 255' : '248, 212, 112'
      const r = p.kind === 'move' ? (26 - age * 18) * z : p.kind === 'spell' || p.kind === 'flare' ? (12 + age * 52) * z : (10 + age * 34) * z
      ctx!.save()
      if (p.kind === 'spell' || p.kind === 'flare') {
        const beamH = (p.kind === 'flare' ? 68 : 42 + age * 34) * z
        const grad = ctx!.createLinearGradient(px, py, px, py - beamH)
        grad.addColorStop(0, p.kind === 'flare' ? `rgba(110, 228, 255, ${(alpha * 0.62).toFixed(3)})` : `rgba(255, 236, 158, ${(alpha * 0.55).toFixed(3)})`)
        grad.addColorStop(1, 'rgba(255, 236, 158, 0)')
        ctx!.fillStyle = grad
        ctx!.fillRect(px - (10 * (1 - age * 0.5)) * z, py - beamH, (20 * (1 - age * 0.5)) * z, beamH)
      }
      ctx!.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`
      ctx!.lineWidth = Math.max(1.5, 2.2 * z)
      ctx!.beginPath(); ctx!.ellipse(px, py, Math.max(3, r), Math.max(1.6, r * 0.54), 0, 0, Math.PI * 2); ctx!.stroke()
      if (p.kind === 'attack' || p.kind === 'alert' || p.kind === 'spell') {
        const inner = Math.max(2, (6 + age * (p.kind === 'spell' ? 28 : 16)) * z)
        ctx!.strokeStyle = p.kind === 'spell' ? `rgba(170, 234, 255, ${(alpha * 0.78).toFixed(3)})` : `rgba(${rgb}, ${(alpha * 0.65).toFixed(3)})`
        ctx!.lineWidth = Math.max(1.2, 1.5 * z)
        ctx!.beginPath(); ctx!.ellipse(px, py, inner, inner * 0.54, 0, 0, Math.PI * 2); ctx!.stroke()
      }
      ctx!.restore()
    }
  }
  const frameIndexCache = new Map<string, Map<number, AtlasFrame>>()
  let lastFont = ''
  const setFont = (font: string): void => {
    if (lastFont !== font) { ctx!.font = font; lastFont = font }
  }
  const colRange: [number, number] = [0, 0]
  function clothing(frame: AtlasFrame, slot: number, sourceImage?: CanvasImageSource): HTMLCanvasElement | null {
    const img = sourceImage ?? atlas?.image
    if (!img || !frame.width || !frame.height) return null
    const key = `${frame.key}:${frame.frame}:${slot}:${img === atlas?.overlay?.image ? 'o' : 'b'}`, cached = tinted.get(key)
    if (cached) { tinted.delete(key); tinted.set(key, cached); return cached }
    const surface = canvas.ownerDocument.createElement('canvas')
    surface.width = frame.width; surface.height = frame.height
    const context = surface.getContext('2d')!
    context.drawImage(img, frame.x, frame.y, frame.width, frame.height, 0, 0, frame.width, frame.height)
    const data = context.getImageData(0, 0, frame.width, frame.height)
    data.data.set(colorTorsoPixels(data.data, slot)); context.putImageData(data, 0, 0)
    if (tinted.size >= tintLimit) { const first = tinted.keys().next().value!; const old = tinted.get(first)!; old.width = 0; old.height = 0; tinted.delete(first) }
    tinted.set(key, surface)
    return surface
  }

  function chunkBounds(map: TerrainLayer, cx: number, cy: number) {
    const x0 = cx * CHUNK, y0 = cy * CHUNK, x1 = Math.min(map.width - 1, x0 + CHUNK), y1 = Math.min(map.height - 1, y0 + CHUNK)
    const left = x0 * 16 - y1 * 8 - 16, right = x1 * 16 - y0 * 8 + 16
    let minY = Infinity, maxY = -Infinity
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const viewY = y * 9 - map.heightAt(y * map.width + x) * 2
      minY = Math.min(minY, viewY); maxY = Math.max(maxY, viewY)
    }
    const realTop = Math.floor((minY - 16) * chunkScale) / chunkScale, bottom = Math.ceil((maxY + 16) * chunkScale) / chunkScale
    return { x0, y0, x1, y1, left, right, realTop, bottom }
  }
  // Compare actual inputs after a visibility/navigation pass. A stationary
  // world must not rerasterize just because another pass ran. The halo includes
  // neighboring ownership used by border posts; comparison has no hash collisions.
  function terrainInputs(map: TerrainLayer, bounds: ReturnType<typeof chunkBounds>, previous?: Uint8Array): Uint8Array {
    const x0 = Math.max(0, bounds.x0 - 1), x1 = Math.min(map.width - 1, bounds.x1 + 1), y0 = Math.max(0, bounds.y0 - 1), y1 = Math.min(map.height - 1, bounds.y1 + 1)
    const length = (x1 - x0 + 1) * (y1 - y0 + 1) * 5
    const { width: mapWidth, owner, explored, visible, kindAt, heightAt } = map
    let index = 0, same = previous?.length === length
    if (same) {
      compare: for (let y = y0; y <= y1; y++) {
        const row = y * mapWidth
        for (let x = x0; x <= x1; x++) {
          const t = row + x
          if (previous![index++] !== kindAt(t)
            || previous![index++] !== heightAt(t)
            || previous![index++] !== (owner ? owner[t]! : 0)
            || previous![index++] !== explored[t]!
            || previous![index++] !== visible[t]!) { same = false; break compare }
        }
      }
      if (same) return previous!
    }
    const value = new Uint8Array(length); index = 0
    for (let y = y0; y <= y1; y++) {
      const row = y * mapWidth
      for (let x = x0; x <= x1; x++) {
        const t = row + x
        value[index++] = kindAt(t)
        value[index++] = heightAt(t)
        value[index++] = owner ? owner[t]! : 0
        value[index++] = explored[t]!
        value[index++] = visible[t]!
      }
    }
    return value
  }
  function renderChunk(map: TerrainLayer, bounds: ReturnType<typeof chunkBounds>) {
    const { x0, y0, x1, y1, left, right, realTop, bottom } = bounds
    const surfaceWidth = Math.ceil((right - left) * chunkScale), surfaceHeight = Math.ceil((bottom - realTop) * chunkScale)
    reserveTerrain(surfaceWidth * surfaceHeight * 4)
    const surface = canvas.ownerDocument.createElement('canvas')
    let complete = false
    try {
      surface.width = surfaceWidth; surface.height = surfaceHeight
      const g = surface.getContext('2d')!
      g.setTransform(chunkScale, 0, 0, chunkScale, -left * chunkScale, -realTop * chunkScale)
      const raster = new ImageData(surfaceWidth, surfaceHeight), pixels = new Uint32Array(raster.data.buffer)
      const mapWidth = map.width, mapHeight = map.height, terrains = map.rules.terrain
      const { explored, visible, heightAt, kindAt } = map
      const maxInteriorX = mapWidth - 2, maxInteriorY = mapHeight - 2
      const va = { x: 0, y: 0, u: 0, v: 0, light: 0 }
      const vb = { x: 0, y: 0, u: 0, v: 0, light: 0 }
      const vc = { x: 0, y: 0, u: 0, v: 0, light: 0 }
      const cols = x1 - x0 + 1
      // Precompute each vertex once per chunk instead of six times across shared triangles.
      for (let y = y0; y <= y1; y++) {
        const dy = (y - y0) * cols, row = y * mapWidth
        const interiorY = y > 0 && y < maxInteriorY
        const vyBase = y * 9, vCoord = y * 16
        for (let x = x0; x <= x1; x++) {
          const vi = dy + (x - x0), t = row + x, h = heightAt(t)
          const vx = x * 16 - y * 8, vy = vyBase - h * 2
          chunkX[vi] = (vx - left) * chunkScale
          chunkY[vi] = (vy - realTop) * chunkScale
          chunkU[vi] = vx + 8
          chunkV[vi] = vCoord
          chunkKind[vi] = kindAt(t)
          chunkLight[vi] = interiorY && x > 0 && x < maxInteriorX && explored[t]
            ? Math.max(0.4, 0.875 + (heightAt(t - mapWidth) - h) * 0.125) * (visible[t] ? 1 : 0.5) : 0
        }
      }
      const paint = materials!.paint
      const emitTri = (ai: number, bi: number, ci: number, ax: number, ay: number, up: boolean): void => {
        const aKind = terrains[chunkKind[ai]!]!, bKind = terrains[chunkKind[bi]!]!, cKind = terrains[chunkKind[ci]!]!
        va.x = chunkX[ai]!; va.y = chunkY[ai]!; va.u = chunkU[ai]!; va.v = chunkV[ai]!; va.light = chunkLight[ai]!
        vb.x = chunkX[bi]!; vb.y = chunkY[bi]!; vb.u = chunkU[bi]!; vb.v = chunkV[bi]!; vb.light = chunkLight[bi]!
        vc.x = chunkX[ci]!; vc.y = chunkY[ci]!; vc.u = chunkU[ci]!; vc.v = chunkV[ci]!; vc.light = chunkLight[ci]!
        const leftKind = up ? cKind : aKind, apexKind = up ? aKind : cKind
        let image: number | undefined
        if (leftKind.landscape && apexKind.landscape && bKind.landscape) {
          image = applySourceTerrainFace(leftKind.landscape, apexKind.landscape, bKind.landscape, ax, ay, up, va, vb, vc)
        }
        paint(pixels, surfaceWidth, surfaceHeight, image === undefined ? aKind : leftKind, va, vb, vc, image)
      }
      // Background.addTrianglesToGeometry emits the upward face first.
      for (let y = y0; y < y1; y++) {
        const r0 = (y - y0) * cols, r1 = r0 + cols
        for (let x = x0; x < x1; x++) {
          const dx = x - x0
          const tl = r0 + dx, tr = tl + 1, bl = r1 + dx, br = bl + 1
          emitTri(tl, br, bl, x, y, true)
          emitTri(tl, tr, br, x, y, false)
        }
      }
      g.putImageData(raster, 0, 0)
      complete = true
      return { canvas: surface, left, top: realTop }
    }
    finally { if (!complete) surface.width = surface.height = 0 }
  }

  function lookupDirect(key: string): { frames: AtlasFrame[], image: CanvasImageSource } | null {
    if (!atlas) return null
    const over = atlas.overlay?.frames.get(key)
    if (over?.length && atlas.overlay) return { frames: over, image: atlas.overlay.image }
    const base = atlas.frames.get(key)
    if (base?.length) return { frames: base, image: atlas.image }
    return null
  }
  function resolveGroup(key: string): { frames: AtlasFrame[], image: CanvasImageSource } | null {
    const exact = lookupDirect(key)
    if (exact) return exact
    // Faction-prefixed ships fall back to base ship key if only base ships are loaded.
    if (key.startsWith('ship:')) {
      const stripped = key.replace(/^ship:(?:amazon|egyptian|asian)\//, 'ship:')
      if (stripped !== key) return lookupDirect(stripped)
      return null
    }
    // Faction-prefixed settlers/warriors gracefully fall back: rank 2/3 -> faction rank 1 -> base Roman key.
    const prefixMatch = /^(amazon|egyptian|asian)\/(.+)$/.exec(key)
    if (prefixMatch) {
      const [, civ, rest] = prefixMatch
      if (rest!.startsWith('soldier:') && !rest!.endsWith('-1')) {
        const rank1 = lookupDirect(`${civ}/${rest!.replace(/-[23]$/, '-1')}`)
        if (rank1) return rank1
      }
      if (rest!.startsWith('strike:')) {
        const baseStrike = lookupDirect(rest!)
        if (baseStrike) return baseStrike
      }
      return lookupDirect(rest!)
    }
    return null
  }
  function frameWithSource(key: string, index = 0): { frame: AtlasFrame, image: CanvasImageSource } | null {
    const resolved = resolveGroup(key)
    if (!resolved) return null
    const list = resolved.frames
    return { frame: list[((index % list.length) + list.length) % list.length]!, image: resolved.image }
  }
  function frame(key: string, index = 0): AtlasFrame | null {
    return frameWithSource(key, index)?.frame ?? null
  }
  function drawFrame(f: AtlasFrame, view: Point, alpha = 1, reveal = 1, sourceImage?: CanvasImageSource): void {
    const img = sourceImage ?? atlas?.image
    if (!f.width || !img) return
    const z = camera.zoom, x = camera.x + (view.x + f.offsetX) * z, y = camera.y + (view.y + f.offsetY) * z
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
    if (direct?.frame === number) return { frame: direct, image: resolved.image }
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
    return found ? { frame: found, image: resolved.image } : null
  }
  function playerSprite(item: PaintItem, index: number): void {
    const bodyHit = frameWithSource(item.sprite, index)
    if (!bodyHit) return
    const body = bodyHit.frame
    const maskHit = body.torso ? frameByNumber(body.torso, body.frame) : null
    if (maskHit) {
      const source = clothing(maskHit.frame, playerSlots[item.owner - 1]!, maskHit.image)
      if (source) ctx!.drawImage(source, camera.x + (item.view.x + maskHit.frame.offsetX) * camera.zoom, camera.y + (item.view.y + maskHit.frame.offsetY) * camera.zoom, maskHit.frame.width * camera.zoom, maskHit.frame.height * camera.zoom)
    }
    // The reference gives opaque body pixels precedence over the mask.
    drawFrame(body, item.view, 1, 1, bodyHit.image)
  }
  const toScreen = (view: Point): Point => ({ x: camera.x + view.x * camera.zoom, y: camera.y + view.y * camera.zoom })

  function resize(): void {
    const rect = canvas.getBoundingClientRect()
    // A hidden map has no view centre. Retain its last visible geometry until it returns.
    if (rect.width <= 0 || rect.height <= 0) return
    const hadSize = width > 0 && height > 0
    const oldCenterX = hadSize ? Math.round(canvas.width / 2) / pixelRatio : 0
    const oldCenterY = hadSize ? Math.round(canvas.height / 2) / pixelRatio : 0
    width = rect.width; height = rect.height; pixelRatio = Math.min(2, devicePixelRatio || 1)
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
    terrainFrameBytes = 0; terrainFrameBuilds = 0
    ctx!.fillStyle = '#0d1714'; ctx!.fillRect(0, 0, width, height)
    if (!atlas) return
    // Retain at least one raster sample per displayed device pixel when
    // zooming out. Original 100% rendering keeps its existing 2x backing grid.
    const scale = Math.max(0.5, Math.min(2, 2 ** Math.ceil(Math.log2(camera.zoom * 2))))
    if (terrainSession !== map.source || terrainPlayer !== player || chunkScale !== scale) { clearChunks(); terrainSession = map.source; terrainPlayer = player; chunkScale = scale }
    ctx!.imageSmoothingEnabled = camera.zoom < 1
    // Terrain chunks are rebuilt when terrain, territory or sight changes.
    const signature = map.revision
    const z = camera.zoom
    const visible: { key: string, bounds: ReturnType<typeof chunkBounds> }[] = []
    for (let cy = 0; cy * CHUNK < map.height - 1; cy++) {
      for (let cx = 0; cx * CHUNK < map.width - 1; cx++) {
        const left = cx * CHUNK * 16 - Math.min(map.height - 1, cy * CHUNK + CHUNK) * 8 - 16
        const right = Math.min(map.width - 1, cx * CHUNK + CHUNK) * 16 - cy * CHUNK * 8 + 16
        const sx0 = camera.x + left * z, sx1 = camera.x + right * z, sy1 = camera.y + (Math.min(map.height - 1, cy * CHUNK + CHUNK) * 9 + 16) * z, sy0 = camera.y + (cy * CHUNK * 9 - 520) * z
        if (sx1 < 0 || sx0 > width || sy1 < 0 || sy0 > height) continue
        const key = `${cx}:${cy}`
        const existing = chunks.get(key)
        const bounds = existing && existing.signature === signature ? existing.bounds : chunkBounds(map, cx, cy)
        if (camera.y + bounds.bottom * z < 0 || camera.y + bounds.realTop * z > height) continue
        visible.push({ key, bounds })
      }
    }
    if (!visible.length) return
    const drawId = ++terrainDrawId
    // Assemble neighbors on one sampling grid. Screen tiles have disjoint
    // integer device-pixel clips. The sampling gutter copies actual neighboring
    // raster data without enlarging any triangle or painting across its edges.
    const tilePixels = Math.max(1, Math.floor(256 * pixelRatio))
    const frameSize = Math.ceil(tilePixels / pixelRatio / z * chunkScale) + 6
    if (frameSize * frameSize * 4 > 8 * 1024 * 1024) throw new RangeError('Terrain staging raster exceeds its supported capacity')
    if (terrainFrame.width !== frameSize || terrainFrame.height !== frameSize) {
      terrainFrame.width = terrainFrame.height = 0
      terrainFrame.width = terrainFrame.height = frameSize
    }
    terrainContext.imageSmoothingEnabled = false
    for (let py = 0; py < canvas.height; py += tilePixels) for (let px = 0; px < canvas.width; px += tilePixels) {
      const pw = Math.min(tilePixels, canvas.width - px), ph = Math.min(tilePixels, canvas.height - py)
      const left = Math.floor((px / pixelRatio - camera.x) / z * chunkScale) - 2, top = Math.floor((py / pixelRatio - camera.y) / z * chunkScale) - 2
      const right = Math.ceil(((px + pw) / pixelRatio - camera.x) / z * chunkScale) + 2, bottom = Math.ceil(((py + ph) / pixelRatio - camera.y) / z * chunkScale) + 2
      let drewAny = false
      for (let i = 0; i < visible.length; i++) {
        const { key, bounds } = visible[i]!
        if (bounds.right * chunkScale < left || bounds.left * chunkScale > right || bounds.bottom * chunkScale < top || bounds.realTop * chunkScale > bottom) continue
        if (!drewAny) { terrainContext.clearRect(0, 0, frameSize, frameSize); drewAny = true }
        let chunk = chunks.get(key)
        const inputs = !chunk || chunk.signature !== signature ? terrainInputs(map, bounds, chunk?.inputs) : chunk.inputs
        if (chunk && inputs === chunk.inputs) { chunk.signature = signature; chunk.bounds = bounds }
        if (!chunk || chunk.signature !== signature) {
          if (chunk) retireChunk(key)
          chunk = { ...renderChunk(map, bounds), bounds, signature, inputs, lastFrame: drawId }; terrainFrameBuilds++
          const bytes = chunk.canvas.width * chunk.canvas.height * 4
          if (bytes <= TERRAIN_CACHE_BYTES) { chunks.set(key, chunk); terrainBytes += bytes; terrainInputBytes += inputs.byteLength }
        }
        else if (chunk.lastFrame !== drawId) { chunk.lastFrame = drawId; chunks.delete(key); chunks.set(key, chunk) }
        terrainFrameBytes += chunk.canvas.width * chunk.canvas.height * 4
        terrainContext.drawImage(chunk.canvas, chunk.left * chunkScale - left, chunk.top * chunkScale - top)
        if (!chunks.has(key)) { chunk.canvas.width = 0; chunk.canvas.height = 0 }
      }
      if (!drewAny) continue
      ctx!.save(); ctx!.setTransform(1, 0, 0, 1, 0, 0)
      ctx!.beginPath(); ctx!.rect(px, py, pw, ph); ctx!.clip()
      ctx!.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
      // The reference background texture retains its default nearest filter.
      ctx!.imageSmoothingEnabled = false
      ctx!.drawImage(terrainFrame, 0, 0, right - left, bottom - top, camera.x + left / chunkScale * z, camera.y + top / chunkScale * z, (right - left) / chunkScale * z, (bottom - top) / chunkScale * z)
      ctx!.restore()
    }
  }

  /** A live spectator receives only the visible drawing layers. */
  function drawShared(map: TerrainLayer, items: WatchItem[], player: number, time: number, reduceMotion: boolean): void {
    drawTerrain(map, player)
    if (!atlas) return
    marked = null
    frameTime = time
    frameReduceMotion = reduceMotion
    for (const item of items) paint(item, player)
  }

  function draw(session: Session, options: DrawOptions): void {
    const { state, rules } = session, { map } = state, viewer = state.players[options.player - 1]!
    const mem = viewer.memory, vis = viewer.visible, exp = viewer.explored, elev = map.elevation, terr = map.terrain
    drawTerrain({
      source: options.terrainSource ?? session, revision: `${state.navigation}:${Math.floor(state.tick / rules.visibility.interval)}`, rules,
      width: map.width, height: map.height, owner: map.owner, visible: vis, explored: exp,
      heightAt: mem ? tile => (exp[tile] === 1 && vis[tile] === 0 ? mem.elevation[tile]! : elev[tile]!) : tile => elev[tile]!,
      kindAt: mem ? tile => (exp[tile] === 1 && vis[tile] === 0 ? mem.terrain[tile]! : terr[tile]!) : tile => terr[tile]!,
    }, options.player)
    if (!atlas) return
    const z = camera.zoom
    // Visible tile range for entity culling.
    const yMin = Math.max(0, Math.floor((-camera.y / z) / 9) - 2), yMax = Math.min(map.height - 1, Math.ceil(((height - camera.y) / z + 520) / 9) + 2)
    const columns = (y: number): [number, number] => {
      colRange[0] = Math.floor(((-camera.x) / z + y * 8) / 16) - 2
      colRange[1] = Math.ceil(((width - camera.x) / z + y * 8) / 16) + 2
      return colRange
    }
    const items = scene(session, { player: options.player, revealAll: options.revealAll, rows: [yMin, yMax], columns, motion: options.motion, reduceMotion: options.reduceMotion })
    if (trackedSession !== (options.terrainSource ?? session)) {
      trackedSession = options.terrainSource ?? session
      trackedSites.clear()
      lastSoldierHp.clear()
      lastSoldierPos.clear()
      pings.length = 0
      lastVfxTime = null
      vfx.clear()
      footTraffic = null
      footTrafficTick = -1
    }
    marked = options.marked ?? null
    const dtVfx = lastVfxTime !== null ? Math.min(0.08, Math.max(0, (options.time - lastVfxTime) / 1000)) : 0
    lastVfxTime = options.time
    vfx.step(dtVfx)
    const shake = cameraShakeOffset(vfx.shake, options.time, options.reduceMotion)
    if (shake.x !== 0 || shake.y !== 0) { ctx!.save(); ctx!.translate(shake.x, shake.y) }
    frameTime = options.time
    frameReduceMotion = options.reduceMotion
    frameStatusOverlay = !!options.statusOverlay
    frameSelected = options.selected ?? null
    frameAtmosphere = options.atmosphere ?? 'daylight'
    frameColorblind = !!options.colorblind
    // Emit crisp floating damage popups when visible soldiers take hits while simulation advances
    if (dtVfx > 0 && !frameReduceMotion) {
      const seenSoldiers = new Set<number>()
      for (const s of state.settlers.values()) {
        if (!s.soldier || s.inside || s.aboard !== undefined) continue
        seenSoldiers.add(s.id)
        const tile = s.y * map.width + s.x
        const visibleToMe = s.owner === options.player || viewer.visible[tile] === 1
        const prev = lastSoldierHp.get(s.id)
        const cur = s.soldier.health
        if (visibleToMe) {
          const sv = toView(s.x, s.y, perceivedHeight(map, viewer, tile))
          lastSoldierPos.set(s.id, { vx: sv.x, vy: sv.y, owner: s.owner })
          if (prev !== undefined && cur < prev) {
            const dmgColor = frameColorblind
              ? (s.owner === options.player ? '#d55e00' : '#56b4e9')
              : (s.owner === options.player ? '#fca5a5' : '#fde047')
            vfx.popup(sv.x, sv.y - 18, `−${prev - cur}`, dmgColor, 1.1)
          }
        }
        lastSoldierHp.set(s.id, cur)
      }
      // Spawn rising player-tinted spirit ghosts when tracked field soldiers fall in combat
      for (const [id, pos] of lastSoldierPos) {
        if (!seenSoldiers.has(id) && !state.settlers.has(id)) {
          const ghostColor = pos.owner === 1 ? '#fde68a' : pos.owner === 2 ? '#bae6fd' : pos.owner === 3 ? '#bbf7d0' : '#f5d0fe'
          vfx.spawnGhost(pos.vx, pos.vy, ghostColor)
          lastSoldierPos.delete(id)
          lastSoldierHp.delete(id)
        }
      }
      if (lastSoldierHp.size > seenSoldiers.size + 24) {
        for (const id of lastSoldierHp.keys()) if (!seenSoldiers.has(id)) { lastSoldierHp.delete(id); lastSoldierPos.delete(id) }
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
    for (const b of state.buildings.values()) {
      if (b.owner === options.player) {
        if (b.phase !== 'active') trackedSites.add(b.id)
        else if (trackedSites.delete(b.id) && dtVfx > 0) {
          ping({ x: b.x, y: b.y })
          if (!frameReduceMotion) {
            const bv = toView(b.x, b.y, perceivedHeight(map, viewer, b.y * map.width + b.x))
            vfx.burst('spell-bless', bv.x, bv.y, 10)
            vfx.popup(bv.x, bv.y - 28, 'Built!', '#a7f3d0')
          }
        }
      }
      if (options.selected !== b.id && b.phase !== 'leveling') continue
      const rule = session.context.building.get(b.type)!, selected = options.selected === b.id
      if (b.owner !== options.player && !rule.footprint.some(([dx, dy]) => viewer.visible[(b.y + dy) * map.width + b.x + dx])) continue
      outlineFootprint(session, b.x, b.y, rule.footprint, selected ? '#f3dd94' : '#d9c48a', selected ? 0.28 : 0.16)
      if (selected) {
        const bp = toScreen(toView(b.x, b.y, perceivedHeight(map, viewer, b.y * map.width + b.x)))
        const rx = 22 * z, ry = 11 * z
        ctx!.save()
        ctx!.strokeStyle = 'rgba(20, 14, 8, 0.72)'; ctx!.lineWidth = Math.max(2.5, 3.2 * z)
        ctx!.beginPath(); ctx!.ellipse(bp.x, bp.y + 2 * z, rx, ry, 0, 0, Math.PI * 2); ctx!.stroke()
        ctx!.strokeStyle = '#fce08b'; ctx!.lineWidth = Math.max(1.2, 1.6 * z)
        ctx!.beginPath(); ctx!.ellipse(bp.x, bp.y + 2 * z, rx, ry, 0, 0, Math.PI * 2); ctx!.stroke()
        ctx!.restore()
      }
      if (selected && b.owner === options.player && hasWorkingArea(rules, rule.workflow)) {
        const focus = options.tool === `work-area:${b.id}` && options.cursor ? options.cursor : b.workArea
        ring(session, focus, rule.workflow.radius)
        if (focus.x !== b.x || focus.y !== b.y) {
          const from = toScreen(toView(b.x, b.y, perceivedHeight(map, viewer, b.y * map.width + b.x)))
          const to = toScreen(toView(focus.x, focus.y, perceivedHeight(map, viewer, focus.y * map.width + focus.x)))
          ctx!.save()
          ctx!.strokeStyle = 'rgba(245, 212, 120, 0.72)'
          ctx!.lineWidth = Math.max(1.2, 1.6 * z)
          ctx!.setLineDash([5 * z, 4 * z])
          ctx!.beginPath(); ctx!.moveTo(from.x, from.y); ctx!.lineTo(to.x, to.y); ctx!.stroke()
          ctx!.setLineDash([])
          ctx!.fillStyle = '#fce08b'
          const pr = 3.5 * z
          ctx!.beginPath()
          ctx!.moveTo(to.x, to.y - pr); ctx!.lineTo(to.x + pr, to.y); ctx!.lineTo(to.x, to.y + pr); ctx!.lineTo(to.x - pr, to.y); ctx!.closePath()
          ctx!.fill()
          ctx!.restore()
        }
      }
    }
    for (const item of items) {
      paint(item, options.player)
      // Timber scaffolding frame on active building-phase construction sites proportional to progress.
      if (item.kind === 'site' && item.progress !== undefined && item.progress > 0.08 && item.progress < 0.96) {
        const sp = toScreen(item.view)
        const h = (10 + item.progress * 18) * z
        const w = 16 * z
        ctx!.save()
        ctx!.strokeStyle = 'rgba(216, 174, 102, 0.58)'
        ctx!.lineWidth = Math.max(1, 1.3 * z)
        ctx!.beginPath()
        ctx!.moveTo(sp.x - w, sp.y + 4 * z); ctx!.lineTo(sp.x - w, sp.y - h)
        ctx!.moveTo(sp.x + w, sp.y + 4 * z); ctx!.lineTo(sp.x + w, sp.y - h)
        ctx!.moveTo(sp.x - w, sp.y - h * 0.55); ctx!.lineTo(sp.x + w, sp.y - h * 0.55)
        ctx!.moveTo(sp.x - w, sp.y - h); ctx!.lineTo(sp.x + w, sp.y - h * 0.55)
        ctx!.stroke()
        ctx!.restore()
      }
      // Emit subtle ambient living-world particles only while simulation time is advancing
      if (dtVfx > 0 && !frameReduceMotion && Math.random() < 0.065) {
        if (item.kind === 'building' && item.working && FORGE_BUILDINGS.has(item.sprite.split('/').pop()?.replace(/^building:/, '') ?? '')) {
          vfx.burst('ember', item.view.x, item.view.y, 1)
        }
        else if (item.kind === 'site' && item.working) {
          vfx.burst('dust', item.view.x, item.view.y, 1)
        }
        else if (item.kind === 'ship') {
          vfx.burst('wake', item.view.x, item.view.y, 1)
        }
        else if (item.kind === 'settler' && item.progress !== undefined && item.progress > 0.45 && item.progress < 0.62) {
          vfx.burst('spark', item.view.x, item.view.y, 2)
        }
      }
    }
    if (dtVfx > 0 && !frameReduceMotion && options.atmosphere === 'rain' && Math.random() < 0.45) {
      const rx = ((Math.random() * width) - camera.x) / z
      const ry = ((Math.random() * height) - camera.y) / z
      vfx.burst('splash', rx, ry, 1)
    }
    drawParticles()
    drawPopups()
    drawSupplyChainArcs(session, options.player, options.selected ?? null)
    const overlayProj = {
      toScreen,
      zoom: camera.zoom,
      frameTime,
      reduceMotion: frameReduceMotion,
    }
    drawPatrolWaypointOverlay(ctx!, session, options.player, options.marked, overlayProj)
    drawLevellingEffortDots(ctx!, session, options.player, options.tool, options.cursor, overlayProj)
    drawPlacementWorkingAreaRing(ctx!, session, options.player, options.tool, options.cursor, overlayProj)
    drawLivingWorldEffects(ctx!, session, options.player, overlayProj, options.soldierGroups)
    drawAmbientWildlife(ctx!, session, options.player, overlayProj)
    drawGrowthAndWorldDetails(ctx!, session, options.player, overlayProj)
    if (options.selected) drawBottleneckTraceOverlay(ctx!, session, options.player, options.selected, overlayProj)
    if (options.logisticsHeatmap) drawLogisticsHeatmapOverlay(ctx!, session, options.player, overlayProj)
    // Draw golden dashed march & multi-waypoint route lines for currently marked soldiers.
    if (options.marked && options.marked.size > 0) {
      ctx!.save()
      ctx!.strokeStyle = 'rgba(246, 209, 114, 0.72)'
      ctx!.lineWidth = Math.max(1.1, 1.4 * z)
      ctx!.setLineDash([4 * z, 3.5 * z])
      const drawnTargets = new Set<number>()
      for (const id of options.marked) {
        const s = state.settlers.get(id)
        if (!s || s.owner !== options.player || !s.soldier || s.inside || s.aboard !== undefined) continue
        const orderTile = s.soldier.order
        if (orderTile < 0 || orderTile >= map.width * map.height) continue
        const waypoints = [orderTile, ...(s.soldier.route ?? [])].filter(t => t >= 0 && t < map.width * map.height)
        if (!waypoints.length) continue
        let cur = toScreen(toView(s.x, s.y, perceivedHeight(map, viewer, s.y * map.width + s.x)))
        ctx!.beginPath()
        ctx!.moveTo(cur.x, cur.y)
        for (const wt of waypoints) {
          const wx = wt % map.width, wy = Math.floor(wt / map.width)
          const pt = toScreen(toView(wx, wy, perceivedHeight(map, viewer, wt)))
          ctx!.lineTo(pt.x, pt.y)
          cur = pt
        }
        ctx!.stroke()
        const finalTile = waypoints[waypoints.length - 1]!
        if (!drawnTargets.has(finalTile)) {
          drawnTargets.add(finalTile)
          ctx!.setLineDash([])
          ctx!.fillStyle = '#f5c542'
          ctx!.beginPath(); ctx!.arc(cur.x, cur.y, 3.2 * z, 0, Math.PI * 2); ctx!.fill()
          ctx!.setLineDash([4 * z, 3.5 * z])
        }
      }
      ctx!.restore()
    }
    // Draw per-barracks persisted rally flags and selected Marketplace/Harbor route ribbons
    for (const b of state.buildings.values()) {
      if (b.owner !== options.player || b.phase !== 'active') continue
      if (b.type === 'barracks' && b.rally) {
        const rt = b.rally.y * map.width + b.rally.x
        if (rt >= 0 && rt < map.width * map.height) {
          const from = toScreen(toView(b.x, b.y, perceivedHeight(map, viewer, b.y * map.width + b.x)))
          const to = toScreen(toView(b.rally.x, b.rally.y, perceivedHeight(map, viewer, rt)))
          ctx!.save()
          ctx!.strokeStyle = options.selected === b.id ? 'rgba(250, 218, 122, 0.85)' : 'rgba(245, 212, 118, 0.42)'
          ctx!.lineWidth = Math.max(1.1, 1.5 * z)
          ctx!.setLineDash([5 * z, 4 * z])
          ctx!.beginPath(); ctx!.moveTo(from.x, from.y); ctx!.lineTo(to.x, to.y); ctx!.stroke()
          ctx!.setLineDash([])
          ctx!.strokeStyle = '#f5d476'; ctx!.lineWidth = Math.max(1.4, 1.8 * z)
          ctx!.beginPath(); ctx!.moveTo(to.x, to.y); ctx!.lineTo(to.x, to.y - 20 * z); ctx!.stroke()
          const wave = frameReduceMotion ? 0 : Math.sin(frameTime * 0.007 + b.id) * 1.8 * z
          ctx!.fillStyle = '#eab308'
          ctx!.beginPath()
          ctx!.moveTo(to.x, to.y - 20 * z)
          ctx!.lineTo(to.x + 12 * z, to.y - 16 * z + wave)
          ctx!.lineTo(to.x, to.y - 12 * z)
          ctx!.closePath()
          ctx!.fill()
          ctx!.restore()
        }
      }
      if (options.selected === b.id && b.tradeRoute) {
        const tr = b.tradeRoute
        const nodes = [...(tr.waypoints ?? []), tr.target].filter(t => t >= 0 && t < map.width * map.height)
        if (nodes.length) {
          let cur = toScreen(toView(b.x, b.y, perceivedHeight(map, viewer, b.y * map.width + b.x)))
          ctx!.save()
          ctx!.strokeStyle = tr.paused ? 'rgba(203, 213, 225, 0.55)' : 'rgba(94, 234, 212, 0.82)'
          ctx!.lineWidth = Math.max(1.4, 1.8 * z)
          ctx!.setLineDash([6 * z, 4 * z])
          ctx!.beginPath()
          ctx!.moveTo(cur.x, cur.y)
          for (const nt of nodes) {
            const nx = nt % map.width, ny = Math.floor(nt / map.width)
            const pt = toScreen(toView(nx, ny, perceivedHeight(map, viewer, nt)))
            ctx!.lineTo(pt.x, pt.y)
            cur = pt
          }
          ctx!.stroke()
          ctx!.setLineDash([])
          ctx!.fillStyle = tr.paused ? '#cbd5e1' : '#5eead4'
          ctx!.beginPath(); ctx!.arc(cur.x, cur.y, 4 * z, 0, Math.PI * 2); ctx!.fill()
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
        // Golden fluttering rally banner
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
        ctx!.strokeStyle = `rgba(250, 204, 21, ${(0.55 + 0.4 * pulse).toFixed(3)})`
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
        // Classic Settlers III buildable-spot markers around the cursor so valid plots light up immediately.
        const scanRadius = 7
        const x0 = Math.max(1, c.x - scanRadius), x1 = Math.min(map.width - 2, c.x + scanRadius)
        const y0 = Math.max(1, c.y - scanRadius), y1 = Math.min(map.height - 2, c.y + scanRadius)
        const exp = viewer.explored, ownArr = map.owner, vis = viewer.visible, memElev = viewer.memory?.elevation, elevArr = map.elevation
        ctx!.save()
        for (let sy = y0; sy <= y1; sy++) {
          const row = sy * map.width
          for (let sx = x0; sx <= x1; sx++) {
            if (sx === c.x && sy === c.y) continue
            const t = row + sx
            if (!exp[t] || ownArr[t] !== options.player) continue
            if (session.placement(options.player, options.tool, sx, sy) !== null) continue
            const el = memElev && vis[t] === 0 ? memElev[t]! : elevArr[t]!
            const px = camera.x + (sx * 16 - sy * 8) * z, py = camera.y + (sy * 9 - el * 2) * z
            const d = Math.max(Math.abs(sx - c.x), Math.abs(sy - c.y))
            const alpha = Math.max(0.24, 0.72 - d * 0.065)
            ctx!.fillStyle = `rgba(145, 228, 152, ${alpha.toFixed(3)})`
            ctx!.strokeStyle = `rgba(24, 48, 28, ${(alpha * 0.9).toFixed(3)})`
            ctx!.lineWidth = Math.max(1, 0.9 * z)
            const r = 3.2 * z
            ctx!.beginPath()
            ctx!.moveTo(px, py - r); ctx!.lineTo(px + r * 1.35, py); ctx!.lineTo(px, py + r); ctx!.lineTo(px - r * 1.35, py); ctx!.closePath()
            ctx!.fill(); ctx!.stroke()
          }
        }
        ctx!.restore()
        if (hasWorkingArea(rules, rule.workflow)) ring(session, c, rule.workflow.radius)
        outlineFootprint(session, c.x, c.y, rule.footprint, allowed ? '#98e6a0' : '#e4765a', 0.34)
        // Highlight the building's entrance door tile so players see where carriers will deliver materials.
        if (rule.door) outlinePoint(session, c.x + rule.door[0], c.y + rule.door[1], allowed ? '#ffdf78' : '#f09b7d', 0.42)
        if (allowed) {
          const key = buildingArt('building', viewer.civilization, options.tool)
          const view = toView(c.x, c.y, perceivedHeight(map, viewer, c.y * map.width + c.x))
          const ghost = frameWithSource(key, 0)
          if (ghost) drawFrame(ghost.frame, view, 0.58, 1, ghost.image)
          else paintLocalArt(key, 0, options.player, camera.x + view.x * z, camera.y + view.y * z, 1, 0.58)
        }
        const yieldInfo = evaluatePlacementYield(session, options.player, options.tool, c)
        if (yieldInfo) {
          const pv = toScreen(toView(c.x, c.y, perceivedHeight(map, viewer, c.y * map.width + c.x)))
          ctx!.save()
          ctx!.font = '700 11px system-ui, sans-serif'
          const tw = ctx!.measureText(yieldInfo.label).width
          const bx = pv.x + 16, by = pv.y - 26, bw = tw + 14, bh = 20
          ctx!.fillStyle = 'rgba(18, 12, 8, 0.9)'
          ctx!.strokeStyle = yieldInfo.rating === 'rich' ? '#4ade80' : yieldInfo.rating === 'fair' ? '#f5c542' : '#f87171'
          ctx!.lineWidth = 1.25
          ctx!.beginPath(); ctx!.roundRect(bx, by, bw, bh, 6); ctx!.fill(); ctx!.stroke()
          ctx!.fillStyle = yieldInfo.rating === 'rich' ? '#bbf7d0' : yieldInfo.rating === 'fair' ? '#fef08a' : '#fecaca'
          ctx!.textAlign = 'left'; ctx!.textBaseline = 'middle'
          ctx!.fillText(yieldInfo.label, bx + 7, by + bh / 2)
          ctx!.restore()
        }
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
  function posedIndex(item: PaintItem): number {
    const per = Math.max(1, Math.floor((resolveGroup(item.sprite)?.frames.length ?? 6) / 6))
    return item.progress === undefined ? item.frame : item.frame * per + Math.min(per - 1, Math.floor(item.progress * per))
  }
  function paint(item: PaintItem, player: number): void {
    const z = camera.zoom
    switch (item.kind) {
      case 'border': playerSprite(item, item.frame); return
      case 'tree': {
        const chop = item.chopProgress
        if (chop !== undefined && chop > 0 && !frameReduceMotion) {
          const hit = frameWithSource(item.sprite, item.frame)
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          // Draw fresh cut stump beneath the trunk base
          ctx!.save()
          ctx!.fillStyle = '#5a3a1e'
          ctx!.beginPath(); ctx!.ellipse(px, py - 1 * z, 4.2 * z, 2.2 * z, 0, 0, Math.PI * 2); ctx!.fill()
          ctx!.fillStyle = '#d8b074'
          ctx!.beginPath(); ctx!.ellipse(px, py - 2 * z, 3.2 * z, 1.5 * z, 0, 0, Math.PI * 2); ctx!.fill()

          if (hit) {
            const falling = chop >= 0.72
            const fallT = falling ? Math.min(1, (chop - 0.72) / 0.28) : 0
            // Rhythmic chop shudder before felling, then smooth gravity-accelerated topple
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

          // Flying golden woodchips on axe impact and falling green leaf burst as trunk topples
          ctx!.save()
          if (chop < 0.74) {
            const burst = (chop * 8) % 1
            if (burst < 0.45) {
              const t = burst / 0.45
              ctx!.fillStyle = `rgba(232, 196, 128, ${(0.95 * (1 - t)).toFixed(3)})`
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
            ctx!.fillStyle = `rgba(116, 178, 86, ${(0.8 * (1 - ft)).toFixed(3)})`
            for (let l = 0; l < 5; l++) {
              const lx = px + (8 + ft * 24 + l * 4) * z
              const ly = py - (18 * (1 - ft) + Math.sin(ft * 6 + l) * 4) * z
              ctx!.beginPath(); ctx!.arc(lx, ly, 2 * z, 0, Math.PI * 2); ctx!.fill()
            }
            if (ft > 0.65) {
              const dust = (ft - 0.65) / 0.35
              ctx!.fillStyle = `rgba(202, 186, 152, ${(0.45 * (1 - dust)).toFixed(3)})`
              ctx!.beginPath(); ctx!.ellipse(px + 20 * z, py + 1 * z, (6 + dust * 10) * z, (2.5 + dust * 4) * z, 0, 0, Math.PI * 2); ctx!.fill()
            }
          }
          ctx!.restore()
          return
        }
        sprite(item.sprite, item.view, item.frame)
        return
      }
      case 'sapling': {
        const group = resolveGroup(item.sprite)
        if (group?.frames.length) drawFrame(group.frames[Math.floor((item.growth ?? 0) * group.frames.length) % group.frames.length]!, item.view, 1, 1, group.image)
        return
      }
      case 'shadow': {
        const bodyHit = frameWithSource(item.sprite, posedIndex(item)), shadowHit = bodyHit?.frame.shadow ? frameByNumber(bodyHit.frame.shadow, bodyHit.frame.frame) : null
        if (shadowHit?.frame.width && shadowHit.frame.height) ctx!.drawImage(shadowHit.image, shadowHit.frame.x, shadowHit.frame.y, shadowHit.frame.width, shadowHit.frame.height, camera.x + (item.view.x + shadowHit.frame.offsetX) * z, camera.y + (item.view.y + shadowHit.frame.offsetY) * z, shadowHit.frame.width * z, shadowHit.frame.height * z)
        return
      }
      case 'building': {
        const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
        const group = lookupDirect(item.sprite)
        if (group?.frames.length) for (let i = 0; i < group.frames.length; i++) drawFrame(group.frames[i]!, item.view, 1, 1, group.image)
        else drawFallbackBuilding(item, z, px, py, 1)
        if (item.working && !frameReduceMotion) {
          drawChimneySmoke(px, py, z, item.entity ?? item.view.x, frameTime)
          drawBuildingMotion(item, px, py, z)
        }
        if (item.health !== undefined && item.health < 1) {
          ctx!.fillStyle = '#1d1a14cc'; ctx!.fillRect(px - 14 * z, py - 44 * z, 28 * z, 3 * z)
          ctx!.fillStyle = item.health > 0.5 ? '#9fd27a' : item.health > 0.25 ? '#e8c35a' : '#e4765a'
          ctx!.fillRect(px - 14 * z, py - 44 * z, 28 * z * item.health, 3 * z)
          // Battle-damage embers and dark smoke plumes when structure integrity drops below 65%
          if (item.health < 0.65 && !frameReduceMotion && z >= 0.5) {
            const dmgSeed = (item.entity ?? 1) * 0.61
            ctx!.save()
            for (let i = 0; i < 3; i++) {
              const phase = ((frameTime * 0.85 + dmgSeed + i * 0.33) % 1 + 1) % 1
              const sx = px + Math.sin(phase * 6 + i * 2) * 5 * z
              const sy = py - 22 * z - phase * 22 * z
              ctx!.fillStyle = `rgba(38, 30, 26, ${(0.52 * (1 - phase)).toFixed(3)})`
              ctx!.beginPath(); ctx!.arc(sx, sy, (2.6 + phase * 3.8) * z, 0, Math.PI * 2); ctx!.fill()
            }
            const flicker = 0.65 + 0.35 * Math.sin(frameTime * 12 + dmgSeed)
            ctx!.fillStyle = `rgba(255, 138, 42, ${(0.82 * flicker).toFixed(3)})`
            ctx!.beginPath(); ctx!.arc(px - 3 * z, py - 24 * z, 3.4 * z * flicker, 0, Math.PI * 2); ctx!.fill()
            ctx!.fillStyle = `rgba(255, 224, 118, ${(0.9 * flicker).toFixed(3)})`
            ctx!.beginPath(); ctx!.arc(px - 3 * z, py - 25 * z, 1.8 * z * flicker, 0, Math.PI * 2); ctx!.fill()
            ctx!.restore()
          }
        }
        if (item.owner !== player) { ctx!.fillStyle = ownerColor(item.owner); ctx!.fillRect(px - 3 * z, py - 46 * z, 6 * z, 4 * z) }
        if (frameStatusOverlay && item.owner === player && item.productivity) {
          const ringColor = item.productivity === 'active' ? '#5fd47c' : item.productivity === 'waiting' ? '#f5c451' : '#f06a5a'
          const mx = px + 13 * z, my = py - 38 * z
          ctx!.save()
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
          ctx!.restore()
        }
        if (item.suspended) { ctx!.fillStyle = '#f0d58ccc'; setFont(`${Math.round(9 * z)}px ui-sans-serif, system-ui`); ctx!.textAlign = 'center'; ctx!.fillText('II', px, py - 30 * z) }
        else if (item.stalled && z >= 0.65) {
          const by = py - 48 * z
          ctx!.save()
          ctx!.fillStyle = '#1b120ae0'
          ctx!.strokeStyle = '#f4b54a'
          ctx!.lineWidth = Math.max(1, 1.1 * z)
          ctx!.beginPath(); ctx!.arc(px, by, 5.2 * z, 0, Math.PI * 2); ctx!.fill(); ctx!.stroke()
          ctx!.fillStyle = '#ffdf78'
          setFont(`700 ${Math.max(7, Math.round(7.5 * z))}px ui-sans-serif, system-ui`)
          ctx!.textAlign = 'center'
          ctx!.fillText('!', px, by + 2.6 * z)
          ctx!.restore()
        }
        return
      }
      case 'site': {
        const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
        if (item.phase === 'leveling') {
          // Corner foundation stakes & taut builder's rope while diggers flatten the plot.
          const hw = 16 * z, hh = 8 * z
          const corners: [number, number][] = [[px, py - hh], [px + hw, py], [px, py + hh], [px - hw, py]]
          ctx!.save()
          ctx!.strokeStyle = 'rgba(240, 210, 148, 0.72)'
          ctx!.lineWidth = Math.max(1, 1.1 * z)
          ctx!.beginPath()
          ctx!.moveTo(corners[0]![0], corners[0]![1] - 4 * z)
          for (let i = 1; i < 4; i++) ctx!.lineTo(corners[i]![0], corners[i]![1] - 4 * z)
          ctx!.closePath(); ctx!.stroke()
          for (const [cx, cy] of corners) {
            ctx!.fillStyle = '#3b2412'; ctx!.fillRect(cx - 1.5 * z, cy - 7 * z, 3 * z, 8 * z)
            ctx!.fillStyle = '#d4a15e'; ctx!.fillRect(cx - 0.8 * z, cy - 7 * z, 1.5 * z, 6.5 * z)
          }
          if (item.working && !frameReduceMotion) {
            for (let i = 0; i < 2; i++) {
              const phase = ((frameTime * 0.0012 + (item.entity ?? 0) * 0.31 + i * 0.5) % 1 + 1) % 1
              const dx = (i === 0 ? -6 : 6) * z + Math.sin(phase * 6) * 3 * z
              const dy = -phase * 9 * z
              ctx!.fillStyle = `rgba(196, 168, 126, ${(0.55 * (1 - phase)).toFixed(3)})`
              ctx!.beginPath(); ctx!.arc(px + dx, py + dy, (1.8 + phase * 2.4) * z, 0, Math.PI * 2); ctx!.fill()
            }
          }
          const lvl = Math.max(0.06, Math.min(1, item.reveal ?? 0.1))
          ctx!.fillStyle = '#18130dcc'; ctx!.fillRect(px - 14 * z, py + 10 * z, 28 * z, 3 * z)
          ctx!.fillStyle = '#8cc7e8'; ctx!.fillRect(px - 14 * z, py + 10 * z, 28 * z * lvl, 3 * z)
          ctx!.restore()
        }
        else if (item.phase === 'building') {
          const group = lookupDirect(item.sprite)
          const pct = Math.max(0, Math.min(1, item.reveal ?? 0))
          if (group?.frames.length) {
            const reveal = Math.max(0.08, pct)
            for (let i = 0; i < group.frames.length; i++) drawFrame(group.frames[i]!, item.view, 1, reveal, group.image)
          }
          else drawFallbackBuilding(item, z, px, py, Math.max(0.15, pct))
          // Timber scaffolding poles & crossbeam framing the rising structure until nearly complete.
          if (pct < 0.94) {
            const sh = (12 + pct * 22) * z
            ctx!.save()
            ctx!.strokeStyle = 'rgba(196, 146, 86, 0.78)'
            ctx!.lineWidth = Math.max(1, 1.5 * z)
            ctx!.beginPath()
            ctx!.moveTo(px - 16 * z, py + 3 * z); ctx!.lineTo(px - 16 * z, py - sh)
            ctx!.moveTo(px + 16 * z, py + 3 * z); ctx!.lineTo(px + 16 * z, py - sh)
            ctx!.moveTo(px - 16 * z, py - sh * 0.55); ctx!.lineTo(px + 16 * z, py - sh * 0.55)
            ctx!.stroke()
            if (item.working && !frameReduceMotion) {
              const phase = ((frameTime * 0.0022 + (item.entity ?? 0) * 0.19) % 1 + 1) % 1
              if (phase < 0.55) {
                const sa = (1 - phase / 0.55) * 0.85
                ctx!.fillStyle = `rgba(255, 228, 142, ${sa.toFixed(3)})`
                ctx!.fillRect(px + (Math.sin(phase * 14) * 5) * z, py - sh - phase * 6 * z, 2 * z, 2 * z)
                ctx!.fillRect(px - (Math.cos(phase * 11) * 4) * z, py - sh - phase * 8 * z, 1.6 * z, 1.6 * z)
              }
            }
            ctx!.restore()
          }
          if (pct < 1) {
            ctx!.fillStyle = '#18130dcc'; ctx!.fillRect(px - 14 * z, py + 7 * z, 28 * z, 3 * z)
            ctx!.fillStyle = item.working ? '#f2c864' : '#d6894b'; ctx!.fillRect(px - 14 * z, py + 7 * z, 28 * z * Math.max(0.06, pct), 3 * z)
          }
        }
        if (item.owner === player && (item.entity === frameSelected || z >= 0.95)) {
          const pct = Math.max(0, Math.min(1, item.reveal ?? 0))
          const stage = item.phase === 'leveling'
            ? (pct < 0.35 ? 'Stakes' : 'Leveling')
            : (pct < 0.5 ? 'Framing' : 'Masonry')
          const crew = `D:${item.diggers ?? 0} B:${item.builders ?? 0}`
          const badge = `${stage} · ${crew}`
          ctx!.save()
          setFont(`600 ${Math.max(8, Math.round(8.5 * z))}px ui-sans-serif, system-ui`)
          const bw = Math.max(46 * z, ctx!.measureText(badge).width + 8 * z)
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
          ctx!.restore()
        }
        if (item.owner !== player) { ctx!.fillStyle = ownerColor(item.owner); ctx!.fillRect(px - 3 * z, py - 46 * z, 6 * z, 4 * z) }
        if (frameStatusOverlay && item.owner === player && item.productivity) {
          const ringColor = item.productivity === 'active' ? '#5fd47c' : item.productivity === 'waiting' ? '#f5c451' : '#f06a5a'
          const mx = px + 13 * z, my = py - 38 * z
          ctx!.save()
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
          ctx!.restore()
        }
        if (item.suspended) { ctx!.fillStyle = '#f0d58ccc'; setFont(`${Math.round(9 * z)}px ui-sans-serif, system-ui`); ctx!.textAlign = 'center'; ctx!.fillText('II', px, py - 30 * z) }
        else if (item.stalled && z >= 0.65) {
          const by = py - 48 * z
          ctx!.save()
          ctx!.fillStyle = '#1b120ae0'
          ctx!.strokeStyle = '#f4b54a'
          ctx!.lineWidth = Math.max(1, 1.1 * z)
          ctx!.beginPath(); ctx!.arc(px, by, 5.2 * z, 0, Math.PI * 2); ctx!.fill(); ctx!.stroke()
          ctx!.fillStyle = '#ffdf78'
          setFont(`700 ${Math.max(7, Math.round(7.5 * z))}px ui-sans-serif, system-ui`)
          ctx!.textAlign = 'center'
          ctx!.fillText('!', px, by + 2.6 * z)
          ctx!.restore()
        }
        return
      }
      case 'settler': {
        const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
        if (item.entity !== undefined && marked?.has(item.entity)) {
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
          const auraColor = item.aura === 'bless' ? 'rgba(255, 224, 118, 0.85)' : item.aura === 'frozen' ? 'rgba(130, 218, 255, 0.88)' : 'rgba(232, 96, 152, 0.84)'
          ctx!.save()
          ctx!.strokeStyle = auraColor
          ctx!.lineWidth = Math.max(1.2, 1.5 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py - 1 * z, 8.5 * z * pulse, 4 * z * pulse, 0, 0, Math.PI * 2); ctx!.stroke()
          if (item.aura === 'bless' && !frameReduceMotion) {
            const mote = ((frameTime * 0.0018 + (item.entity ?? 0) * 0.37) % 1 + 1) % 1
            ctx!.fillStyle = `rgba(255, 238, 168, ${(0.85 * (1 - mote)).toFixed(3)})`
            ctx!.beginPath(); ctx!.arc(px + Math.sin(mote * 8) * 4 * z, py - (6 + mote * 18) * z, 1.3 * z, 0, Math.PI * 2); ctx!.fill()
          }
          ctx!.restore()
        }
        // Strike sequences hold equal runs per direction. Body and clothing
        // resolve the same actual frame before either layer is painted.
        playerSprite(item, posedIndex(item))
        if (!frameReduceMotion && item.sprite.includes('strike:') && item.progress !== undefined && item.progress > 0.35 && item.progress < 0.72) {
          const sparkAlpha = 1 - Math.abs(item.progress - 0.53) * 5
          if (sparkAlpha > 0) {
            ctx!.save()
            ctx!.strokeStyle = `rgba(255, 236, 158, ${Math.min(0.9, sparkAlpha).toFixed(3)})`
            ctx!.lineWidth = Math.max(1, 1.3 * z)
            const sx = px + (item.frame < 3 ? 5 : -5) * z, sy = py - 15 * z
            ctx!.beginPath()
            ctx!.moveTo(sx - 3 * z, sy - 2 * z); ctx!.lineTo(sx + 3 * z, sy + 2 * z)
            ctx!.moveTo(sx + 2 * z, sy - 3 * z); ctx!.lineTo(sx - 2 * z, sy + 3 * z)
            ctx!.stroke()
            ctx!.restore()
          }
        }
        if (item.owner !== player) { ctx!.fillStyle = ownerColor(item.owner); ctx!.fillRect(px - 2 * z, py - 34 * z, 4 * z, 2 * z) }
        else if (item.action === 'working' && item.health === undefined) {
          if (!frameReduceMotion && item.workProgress !== undefined && (item.profession === 'woodcutter' || item.profession === 'stonecutter' || item.profession === 'digger' || item.profession === 'builder')) {
            const swing = Math.sin(item.workProgress * Math.PI * 12)
            const arcColor = item.profession === 'woodcutter' ? '#e8eef5'
              : item.profession === 'stonecutter' ? '#ffe082'
                : item.profession === 'builder' ? '#f5c542'
                  : '#c8a472'
            ctx!.save()
            ctx!.strokeStyle = arcColor
            ctx!.lineWidth = Math.max(1.2, 1.5 * z)
            ctx!.beginPath()
            const ox = px + 4 * z, oy = py - 15 * z
            ctx!.moveTo(ox - 2 * z, oy + 2 * z)
            ctx!.lineTo(ox + (4 + swing * 4.5) * z, oy - (3 + swing * 5) * z)
            ctx!.stroke()
            ctx!.restore()
          }
          else {
            ctx!.fillStyle = '#f2df9c'; ctx!.fillRect(px - 0.5 * z, py - 36 * z, z, 3 * z)
          }
        }
        if (item.health !== undefined) {
          // Soldiers show remaining health above their heads (Okabe-Ito colorblind-safe when active), plus crisp gold diamond stars for Rank 2/3 veterans.
          ctx!.fillStyle = '#1d1a14cc'; ctx!.fillRect(px - 5 * z, py - 39 * z, 10 * z, 2 * z)
          ctx!.fillStyle = frameColorblind
            ? (item.health > 0.5 ? '#56b4e9' : item.health > 0.25 ? '#e69f00' : '#d55e00')
            : (item.health > 0.5 ? '#9fd27a' : item.health > 0.25 ? '#e8c35a' : '#e4765a')
          ctx!.fillRect(px - 5 * z, py - 39 * z, 10 * z * item.health, 2 * z)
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
        const hit = frameWithSource(item.sprite, item.frame)
        if (hit) drawFrame(hit.frame, item.view, 1, 1, hit.image)
        else paintLocalArt(item.sprite, item.frame, item.owner, px, py)
        if (item.health !== undefined) {
          ctx!.fillStyle = '#1d1a14cc'; ctx!.fillRect(px - 7 * z, py - 30 * z, 14 * z, 2 * z)
          ctx!.fillStyle = item.health > 0.5 ? '#9fd27a' : '#e4765a'; ctx!.fillRect(px - 7 * z, py - 30 * z, 14 * z * item.health, 2 * z)
        }
        if (item.ammo !== undefined && item.ammo > 0) {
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
          ctx!.save()
          ctx!.strokeStyle = `rgba(218, 240, 255, ${(0.34 * (1 - phase)).toFixed(3)})`
          ctx!.lineWidth = Math.max(1, 1.2 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py + 2 * z, wr, wr * 0.42, 0, 0, Math.PI * 2); ctx!.stroke()
          ctx!.restore()
        }
        const hit = frameWithSource(item.sprite, item.frame)
        if (hit) drawFrame(hit.frame, item.view, 1, 1, hit.image)
        else {
          ctx!.fillStyle = '#7a4d2b'; ctx!.beginPath(); ctx!.ellipse(px, py - 3 * z, 12 * z, 5 * z, 0, 0, Math.PI * 2); ctx!.fill()
          ctx!.fillStyle = ownerColor(item.owner); ctx!.fillRect(px - 2 * z, py - 16 * z, 8 * z, 10 * z)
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
        const f = frame(item.sprite, item.frame)
        if (f) {
          drawFrame(f, item.view)
          if (item.good) {
            ctx!.fillStyle = '#fce08b'
            ctx!.strokeStyle = '#1b120a'
            ctx!.lineWidth = Math.max(0.8, 0.9 * z)
            ctx!.beginPath(); ctx!.arc(px, py - 14 * z, 2.2 * z, 0, Math.PI * 2); ctx!.fill(); ctx!.stroke()
          }
        }
        else {
          ctx!.fillStyle = '#8b7b6b'; ctx!.fillRect(px - 5 * z, py - 8 * z, 10 * z, 6 * z)
          if (item.good) { ctx!.fillStyle = ownerColor(item.owner); ctx!.fillRect(px - 3 * z, py - 11 * z, 6 * z, 3 * z) }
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
          ctx!.fillStyle = '#756a5e'; ctx!.beginPath(); ctx!.arc(px, py, 4.2 * z, 0, Math.PI * 2); ctx!.fill()
          ctx!.fillStyle = '#a39789'; ctx!.beginPath(); ctx!.arc(px - 1.2 * z, py - 1.2 * z, 1.5 * z, 0, Math.PI * 2); ctx!.fill()
        }
        else if (item.variant === 'cannonball') {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          if (!frameReduceMotion) {
            ctx!.fillStyle = 'rgba(242, 159, 75, 0.32)'
            ctx!.beginPath(); ctx!.arc(px + 4.5 * z, py + 3 * z, 3.4 * z, 0, Math.PI * 2); ctx!.fill()
          }
          ctx!.fillStyle = '#262426'; ctx!.beginPath(); ctx!.arc(px, py, 3.6 * z, 0, Math.PI * 2); ctx!.fill()
          ctx!.fillStyle = '#f29f4b99'; ctx!.beginPath(); ctx!.arc(px + 1.5 * z, py + 1.2 * z, 2.2 * z, 0, Math.PI * 2); ctx!.fill()
        }
        else if (item.variant === 'wave') {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          ctx!.strokeStyle = '#f2df9ccc'; ctx!.lineWidth = Math.max(1.5, 2 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, 8 * z, 4.5 * z, 0, 0, Math.PI * 2); ctx!.stroke()
        }
        else if (item.variant === 'bolt') {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          ctx!.strokeStyle = '#d9b56c'; ctx!.lineWidth = Math.max(1.5, 2 * z)
          ctx!.beginPath(); ctx!.moveTo(px - 4 * z, py - 2 * z); ctx!.lineTo(px + 4 * z, py + 2 * z); ctx!.stroke()
        }
        else sprite(item.sprite, item.view, item.frame)
        return
      }
      case 'effect': {
        if (item.variant === 'magic-eye') {
          const px = camera.x + item.view.x * z, py = camera.y + item.view.y * z
          const pulse = frameReduceMotion ? 1 : 0.92 + 0.14 * Math.sin(frameTime * 0.005)
          ctx!.save()
          ctx!.strokeStyle = '#f2df9cbb'; ctx!.lineWidth = Math.max(1.2, 1.8 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, 26 * z * pulse, 14 * z * pulse, 0, 0, Math.PI * 2); ctx!.stroke()
          ctx!.strokeStyle = '#a7e2f599'; ctx!.lineWidth = Math.max(1, 1.2 * z)
          ctx!.beginPath(); ctx!.ellipse(px, py, 16 * z * pulse, 8.5 * z * pulse, 0, 0, Math.PI * 2); ctx!.stroke()
          ctx!.restore()
        }
        return
      }
      default: sprite(item.sprite, item.view, item.frame)
    }
  }
  /** Subtle rising chimney smoke wisps for active workshops. */
  function drawChimneySmoke(px: number, py: number, z: number, seed: number, time: number): void {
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
      const raw = item.sprite.split('/').pop()?.replace(/^building:|^site:/, '') ?? ''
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
    ctx!.fillStyle = '#f2df9c'
    ctx!.beginPath()
    let any = false
    const plotDot = (x: number, y: number): void => {
      if (x < 0 || y < 0 || x >= mapW || y >= mapH) return
      const tile = y * mapW + x
      const elev = memElev && exp[tile] === 1 && vis[tile] === 0 ? memElev[tile]! : mapElev[tile]!
      const px = camX + (x * 16 - y * 8) * z, py = camY + (y * 9 - elev * 2) * z
      ctx!.moveTo(px + dotR, py); ctx!.arc(px, py, dotR, 0, Math.PI * 2)
      any = true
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
    setAssets(value: Atlas) { siegeArt.dispose(); settlementArt.dispose(); clearTinted(); overlayIcons.clear(); frameIndexCache.clear(); materials?.dispose(); atlas = value; materials = createTerrainMaterials(canvas.ownerDocument, value); clearChunks() },
    setOverlay(overlay: AtlasOverlay | null) { if (atlas) atlas.overlay = overlay; clearTinted(); overlayIcons.clear(); frameIndexCache.clear() },
    setPlayerSlots(slots: readonly number[]) { playerSlots = slots; ownerColors = []; clearChunks() },
    tintedFrameCount: () => tinted.size,
    /** Retained capacity and summed raster bytes drawn this frame, not RSS/GPU memory. */
    terrainCacheMemory: () => ({ entries: chunks.size, bytes: terrainBytes, inputBytes: terrainInputBytes, frameBytes: terrainFrameBytes, rebuiltChunks: terrainFrameBuilds, limit: TERRAIN_CACHE_BYTES }),
    terrainFrameMemory: () => ({ bytes: terrainFrame.width * terrainFrame.height * 4, limit: 8 * 1024 * 1024 }),
    terrainMaterialMemory: () => materials?.memory() ?? { bytes: 0, limit: 2 * 1024 * 1024, entries: 0 },
    dispose() { vfx.clear(); siegeArt.dispose(); settlementArt.dispose(); clearTinted(); frameIndexCache.clear(); clearChunks(); materials?.dispose(); materials = null; atlas = null; terrainSession = null },
    invalidate() { ownerColors = []; clearTinted(); clearChunks() },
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
