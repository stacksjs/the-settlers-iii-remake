import type { Session, Point } from './engine'
import { perceivedTerrain } from './engine/perception'
import { terrainIs } from './engine/landscapes'
import type { Race } from './engine/faction-names'
import type { GameEvent, Settler } from './engine/state'

export type AmbienceBiome = 'meadow' | 'forest' | 'coast' | 'sea' | 'mountain' | 'desert' | 'swamp'
export type AmbienceLayerKind = 'sea' | 'river' | 'forest' | 'desert' | 'mountain' | 'swamp' | 'meadow' | 'apiary'
export type WeatherAmbience = 'daylight' | 'dusk' | 'mist' | 'rain'
export type WorkshopAmbience = 'smithy' | 'weaponsmith' | 'smelter' | 'melter' | 'charcoal' | 'mill' | 'bakery' | 'waterworks' | 'winery' | 'miner' | 'forester' | 'temple' | 'farm' | 'pigs' | 'donkey' | 'butcher' | 'fisher' | 'construction' | 'harbor' | 'sawmill' | 'woodcutter' | 'stonecutter' | 'leveling' | 'burning' | 'sailing' | 'wildlife' | 'birds' | 'siege-workshop'
export type JukeboxTrack = 'auto' | 'roman' | 'egyptian' | 'asian' | 'amazon' | 'battle'
export type UiSoundKind = 'click' | 'place' | 'select' | 'order' | 'rally' | 'flare' | 'milestone' | 'ready' | 'reject' | 'tab' | 'panel' | 'confirm' | 'menu-open' | 'menu-close' | 'adjust-up' | 'adjust-down' | 'work-area' | 'scroll' | 'scroll-stop' | 'pip'
export type WeaponSoundKind = 'sword' | 'spear' | 'bow' | 'egyptian-bow' | 'siege-hit' | 'amazon-death' | 'standard-death' | 'shield-block' | 'combat-impact' | 'arrow-flight' | 'catapult-fire' | 'cannon-fire' | 'catapult-load' | 'cannon-impact' | 'earth-rumble' | 'war-gong'

export interface BiomeSoundLayer {
  weight: number
  pan: number
}

export interface BiomeSoundMix {
  dominant: AmbienceBiome
  layers: Record<AmbienceLayerKind, BiomeSoundLayer>
}

/** Maps a soldier profession + civilization to its distinct per-weapon combat cue. */
export function weaponCueFor(profession: string, civilization?: string): WeaponSoundKind {
  if (profession === 'bowman') return civilization === 'egyptian' ? 'egyptian-bow' : 'bow'
  if (profession === 'spearman') return 'spear'
  return 'sword'
}

/** Maps a fallen soldier's civilization to its death cue (distinguishing Amazon warriors). */
export function deathCueFor(civilization?: string): WeaponSoundKind {
  return civilization === 'amazon' ? 'amazon-death' : 'standard-death'
}

const WEAPON_CUE_MAP: Record<WeaponSoundKind, { name: string, priority: number }> = {
  'sword': { name: 'combat-clash', priority: 70 },
  'spear': { name: 'weapon-spear', priority: 70 },
  'bow': { name: 'arrow-shot', priority: 70 },
  'egyptian-bow': { name: 'weapon-egyptian-bow', priority: 70 },
  'siege-hit': { name: 'siege-impact', priority: 72 },
  'amazon-death': { name: 'death-amazon', priority: 66 },
  'standard-death': { name: 'death-standard', priority: 66 },
  'shield-block': { name: 'shield-block', priority: 64 },
  'combat-impact': { name: 'combat-impact', priority: 65 },
  'arrow-flight': { name: 'arrow-flight', priority: 62 },
  'catapult-fire': { name: 'catapult', priority: 72 },
  'cannon-fire': { name: 'cannon-shot', priority: 74 },
  'catapult-load': { name: 'catapult-load', priority: 58 },
  'cannon-impact': { name: 'cannon-impact', priority: 74 },
  'earth-rumble': { name: 'earth-rumble', priority: 70 },
  'war-gong': { name: 'war-gong', priority: 72 },
}

export interface SpatialContext {
  center: Point | null
  mapWidth: number
  radius?: number
}

/** Computes stereo pan (-0.85..+0.85) and normalized distance (0..1) from camera center to a map tile. */
export function spatializeTile(tile: number | undefined, spatial?: SpatialContext): { pan: number, distance: number } {
  if (tile === undefined || !spatial?.center || spatial.mapWidth <= 0) return { pan: 0, distance: 0 }
  const tx = tile % spatial.mapWidth
  const ty = Math.floor(tile / spatial.mapWidth)
  const dx = tx - spatial.center.x
  const dy = ty - spatial.center.y
  const radius = Math.max(8, spatial.radius ?? 26)
  // Isometric screen-X projection: (dx - dy) maps naturally to left/right stereo field.
  const screenX = (dx - dy) * 0.72
  const pan = Math.max(-0.85, Math.min(0.85, screenX / (radius * 0.75)))
  const dist = Math.min(1, Math.hypot(dx, dy) / radius)
  return { pan, distance: dist }
}

const SMITHY_TYPES = new Set(['toolsmith'])
const SMELTER_TYPES = new Set(['iron-smelter', 'gold-smelter'])

export interface SpatialWorkshopCue {
  kind: WorkshopAmbience
  pan: number
  distance: number
}

/** Detects active nearby workshops around the camera center for subtle spatial settlement ambience. */
export function sampleWorkshopAmbience(session: Session, player: number, center: Point | null, radius = 12): SpatialWorkshopCue | null {
  if (!center) return null
  const width = session.state.map.width
  const spatial: SpatialContext = { center, mapWidth: width, radius: radius + 4 }
  let bestKind: WorkshopAmbience | null = null
  let bestTile = -1
  let bestPriority = 0
  let bestDist = Infinity
  for (const b of session.state.buildings.values()) {
    if (b.owner !== player || b.suspended) continue
    const dx = Math.abs(b.x - center.x), dy = Math.abs(b.y - center.y)
    if (dx > radius || dy > radius) continue
    const dist = dx + dy
    let kind: WorkshopAmbience | null = null
    let prio = 0
    const activeCycle = b.phase === 'active' && (b.cycle ?? 0) > 0
    if (b.phase === 'active' && b.health !== undefined && b.health > 0 && b.health < 65) { kind = 'burning'; prio = 7 }
    else if (activeCycle && b.type === 'weaponsmith') { kind = 'weaponsmith'; prio = 6 }
    else if (activeCycle && SMITHY_TYPES.has(b.type)) { kind = 'smithy'; prio = 6 }
    else if (activeCycle && b.type === 'gold-smelter') { kind = 'melter'; prio = 5 }
    else if (activeCycle && SMELTER_TYPES.has(b.type)) { kind = 'smelter'; prio = 5 }
    else if (b.phase === 'building' && b.workers.length > 0) { kind = 'construction'; prio = 5 }
    else if (b.phase === 'leveling' && b.workers.length > 0) { kind = 'leveling'; prio = 4 }
    else if (activeCycle && b.type === 'sawmill') { kind = 'sawmill'; prio = 4 }
    else if (activeCycle && b.type === 'woodcutter') { kind = 'woodcutter'; prio = 3 }
    else if (activeCycle && b.type === 'stonecutter') { kind = 'stonecutter'; prio = 3 }
    else if (activeCycle && (b.type === 'mill' || b.type === 'windmill')) { kind = 'mill'; prio = 3 }
    else if (activeCycle && b.type === 'bakery') { kind = 'bakery'; prio = 3 }
    else if (activeCycle && b.type === 'waterworks') { kind = 'waterworks'; prio = 3 }
    else if (activeCycle && (b.type === 'winery' || b.type === 'brewery' || b.type === 'mead-brewery' || b.type === 'distillery')) { kind = 'winery'; prio = 3 }
    else if (activeCycle && (b.type === 'coal-mine' || b.type === 'iron-mine' || b.type === 'gold-mine' || b.type === 'sulfur-mine' || b.type === 'gem-mine')) { kind = 'miner'; prio = 3 }
    else if (activeCycle && b.type === 'forester') { kind = 'forester'; prio = 2 }
    else if (activeCycle && (b.type === 'small-temple' || b.type === 'large-temple' || b.type === 'big-temple' || b.type === 'alchemist')) { kind = 'temple'; prio = 2 }
    else if (activeCycle && (b.type === 'grain-farm' || b.type === 'rice-farm')) { kind = 'farm'; prio = 3 }
    else if (activeCycle && (b.type === 'charcoal-maker' || b.type === 'gunpowder-maker')) { kind = 'charcoal'; prio = 3 }
    else if (activeCycle && b.type === 'pig-farm') { kind = 'pigs'; prio = 2 }
    else if (activeCycle && b.type === 'donkey-farm') { kind = 'donkey'; prio = 2 }
    else if (activeCycle && b.type === 'slaughterhouse') { kind = 'butcher'; prio = 2 }
    else if (activeCycle && b.type === 'fisher') { kind = 'fisher'; prio = 2 }
    else if (activeCycle && (b.type === 'siege-workshop' || b.type === 'catapult-workshop' || b.type === 'catapult-hall' || b.type === 'ballista-hall' || b.type === 'cannon-hall' || b.type === 'gong-hall')) { kind = 'siege-workshop'; prio = 3 }
    else if (b.phase === 'active' && (b.type === 'harbor' || b.type === 'shipyard')) { kind = 'harbor'; prio = 2 }
    if (kind && (prio > bestPriority || (prio === bestPriority && dist < bestDist))) {
      bestKind = kind
      bestPriority = prio
      bestDist = dist
      bestTile = b.y * width + b.x
    }
  }
  if (!bestKind && session.state.ships?.length) {
    for (let i = 0; i < session.state.ships.length; i++) {
      const sh = session.state.ships[i]!
      if (sh.owner !== player || sh.next < 0) continue
      const dx = Math.abs(sh.x - center.x), dy = Math.abs(sh.y - center.y)
      if (dx > radius || dy > radius) continue
      const dist = dx + dy
      if (dist < bestDist) {
        bestKind = 'sailing'
        bestDist = dist
        bestTile = sh.y * width + sh.x
      }
    }
  }
  if (!bestKind) {
    // Authentic 1998 BackgroundSound.java woodland birds (grp 69/70) & wildlife (grp 74) when panning over forests.
    const { map, players } = session.state
    const viewer = players[player - 1]
    const treeId = session.rules.objects.findIndex(o => o.id === 'tree') + 1
    if (viewer && treeId > 0) {
      const minY = Math.max(0, center.y - 6), maxY = Math.min(map.height - 1, center.y + 6)
      const minX = Math.max(0, center.x - 6), maxX = Math.min(map.width - 1, center.x + 6)
      let treeCount = 0
      let sampleTile = -1
      for (let y = minY; y <= maxY; y += 2) {
        const row = y * map.width
        for (let x = minX; x <= maxX; x += 2) {
          const t = row + x
          if (viewer.explored[t] === 1 && map.object[t] === treeId) {
            treeCount++
            if (sampleTile < 0) sampleTile = t
          }
        }
      }
      if (treeCount >= 3 && sampleTile >= 0) {
        bestKind = 'wildlife'
        bestTile = sampleTile
      }
    }
  }
  if (!bestKind || bestTile < 0) return null
  const pos = spatializeTile(bestTile, spatial)
  return { kind: bestKind, pan: pos.pan, distance: pos.distance }
}

/** Detects active nearby workshops around the camera center for subtle spatial settlement ambience. */
export function workshopAmbienceAt(session: Session, player: number, center: Point | null, radius = 9): WorkshopAmbience | null {
  return sampleWorkshopAmbience(session, player, center, radius)?.kind ?? null
}

/** The camera may cross the fog. Unknown ground never reveals a shore. */
export function ambienceAt(session: Session, player: number, center: Point | null): AmbienceBiome {
  if (!center) return 'meadow'
  const { map, players } = session.state
  const owner = players[player - 1]!
  const index = center.y * map.width + center.x
  if (!owner.explored[index]) return 'meadow'
  const ground = session.context.terrain[perceivedTerrain(map, owner, index)]!
  if (terrainIs(ground, 'mountain') || ground.id === 'snow') return 'mountain'
  if (terrainIs(ground, 'desert') || ground.id === 'desert') return 'desert'
  if (terrainIs(ground, 'swamp') || ground.id === 'swamp' || ground.id === 'moor') return 'swamp'
  for (let y = Math.max(0, center.y - 3); y <= Math.min(map.height - 1, center.y + 3); y++) {
    for (let x = Math.max(0, center.x - 3); x <= Math.min(map.width - 1, center.x + 3); x++) {
      const tile = y * map.width + x
      if (!owner.explored[tile]) continue
      const terrain = session.context.terrain[perceivedTerrain(map, owner, tile)]!
      if (terrain.water || terrainIs(terrain, 'river')) return 'coast'
    }
  }
  return 'meadow'
}

// 0 = meadow, 1 = sea, 2 = river, 3 = desert, 4 = mountain, 5 = swamp
const ambienceLutCache = new WeakMap<Session['rules'], Uint8Array>()
const treeCodeCache = new WeakMap<Session['rules'], number>()
function treeObjectCodeFor(rules: Session['rules']): number {
  let code = treeCodeCache.get(rules)
  if (code === undefined) {
    const idx = rules.objects.findIndex(o => o.id === 'tree')
    code = idx >= 0 ? idx + 1 : -1
    treeCodeCache.set(rules, code)
  }
  return code
}
function ambienceLutFor(rules: Session['rules']): Uint8Array {
  let lut = ambienceLutCache.get(rules)
  if (!lut) {
    lut = new Uint8Array(rules.terrain.length)
    for (let i = 0; i < rules.terrain.length; i++) {
      const t = rules.terrain[i]!
      if (terrainIs(t, 'river')) lut[i] = 2
      else if (t.water) lut[i] = 1
      else if (terrainIs(t, 'mountain') || t.id === 'snow') lut[i] = 4
      else if (terrainIs(t, 'desert') || t.id === 'desert') lut[i] = 3
      else if (terrainIs(t, 'swamp') || t.id === 'swamp' || t.id === 'moor') lut[i] = 5
      else lut[i] = 0
    }
    ambienceLutCache.set(rules, lut)
  }
  return lut
}

/**
 * Samples explored terrain and active Amazon apiaries around the camera center,
 * returning normalized weights and isometric stereo pan (-0.8..+0.8) per ambience layer.
 */
export function sampleViewportAmbience(
  session: Session,
  player: number,
  center: Point | null,
  radius = 9,
): BiomeSoundMix {
  const emptyLayer = (): BiomeSoundLayer => ({ weight: 0, pan: 0 })
  const mix: BiomeSoundMix = {
    dominant: 'meadow',
    layers: {
      sea: emptyLayer(),
      river: emptyLayer(),
      forest: emptyLayer(),
      desert: emptyLayer(),
      mountain: emptyLayer(),
      swamp: emptyLayer(),
      meadow: emptyLayer(),
      apiary: emptyLayer(),
    },
  }
  if (!center) return mix

  const { map, players } = session.state
  const owner = players[player - 1]!
  const explored = owner.explored, visible = owner.visible
  const mapTerr = map.terrain, memTerr = owner.memory?.terrain
  const mapObj = map.object, memObj = owner.memory?.object
  const treeCode = treeObjectCodeFor(session.rules)
  const lut = ambienceLutFor(session.rules)
  const mapW = map.width
  const invPanSpan = 1 / Math.max(4, radius * 0.75)
  let cMeadow = 0, cSea = 0, cRiver = 0, cForest = 0, cDesert = 0, cMountain = 0, cSwamp = 0, cApiary = 0
  let pMeadow = 0, pSea = 0, pRiver = 0, pForest = 0, pDesert = 0, pMountain = 0, pSwamp = 0, pApiary = 0
  let exploredCount = 0

  const minY = Math.max(0, center.y - radius)
  const maxY = Math.min(map.height - 1, center.y + radius)
  const minX = Math.max(0, center.x - radius)
  const maxX = Math.min(mapW - 1, center.x + radius)

  for (let y = minY; y <= maxY; y++) {
    const row = y * mapW
    const dy = y - center.y
    for (let x = minX; x <= maxX; x++) {
      const tile = row + x
      if (explored[tile] !== 1) continue
      exploredCount++
      const tIdx = memTerr && visible[tile] === 0 ? memTerr[tile]! : mapTerr[tile]!
      const kind = lut[tIdx]!
      let pan = ((x - center.x) - dy) * 0.72 * invPanSpan
      if (pan < -0.8) pan = -0.8
      else if (pan > 0.8) pan = 0.8
      if (kind === 0) { cMeadow++; pMeadow += pan }
      else if (kind === 1) { cSea++; pSea += pan }
      else if (kind === 2) { cRiver++; pRiver += pan }
      else if (kind === 3) { cDesert++; pDesert += pan }
      else if (kind === 5) { cSwamp++; pSwamp += pan }
      else { cMountain++; pMountain += pan }
      if (treeCode > 0) {
        const obj = memObj && visible[tile] === 0 ? memObj[tile]! : mapObj[tile]!
        if (obj === treeCode) { cForest++; pForest += pan }
      }
    }
  }

  for (const b of session.state.buildings.values()) {
    if (b.phase !== 'active' || b.suspended || (b.type !== 'apiary' && b.type !== 'beekeeper')) continue
    if (Math.abs(b.x - center.x) > radius || Math.abs(b.y - center.y) > radius) continue
    if (explored[b.y * mapW + b.x] !== 1) continue
    let pan = ((b.x - center.x) - (b.y - center.y)) * 0.72 * invPanSpan
    if (pan < -0.8) pan = -0.8
    else if (pan > 0.8) pan = 0.8
    cApiary++
    pApiary += pan
  }

  if (exploredCount > 0) {
    if (cSea > 0) mix.layers.sea = { weight: Number((cSea / exploredCount).toFixed(3)), pan: Number((pSea / cSea).toFixed(3)) }
    if (cRiver > 0) mix.layers.river = { weight: Number((cRiver / exploredCount).toFixed(3)), pan: Number((pRiver / cRiver).toFixed(3)) }
    if (cForest > 0) mix.layers.forest = { weight: Number(Math.min(1, (cForest / exploredCount) * 2.2).toFixed(3)), pan: Number((pForest / cForest).toFixed(3)) }
    if (cDesert > 0) mix.layers.desert = { weight: Number((cDesert / exploredCount).toFixed(3)), pan: Number((pDesert / cDesert).toFixed(3)) }
    if (cMountain > 0) mix.layers.mountain = { weight: Number((cMountain / exploredCount).toFixed(3)), pan: Number((pMountain / cMountain).toFixed(3)) }
    if (cSwamp > 0) mix.layers.swamp = { weight: Number((cSwamp / exploredCount).toFixed(3)), pan: Number((pSwamp / cSwamp).toFixed(3)) }
    if (cMeadow > 0) mix.layers.meadow = { weight: Number((cMeadow / exploredCount).toFixed(3)), pan: Number((pMeadow / cMeadow).toFixed(3)) }
  }
  if (cApiary > 0) {
    // Cap apiary bee-buzz weight gently at 0.45 so dense hive clusters never overdrive the mix.
    mix.layers.apiary = {
      weight: Number(Math.min(0.45, cApiary * 0.18).toFixed(3)),
      pan: Number((pApiary / cApiary).toFixed(3)),
    }
  }

  const waterWeight = mix.layers.sea.weight + mix.layers.river.weight
  if (waterWeight >= 0.16 && waterWeight >= mix.layers.mountain.weight && waterWeight >= mix.layers.desert.weight && waterWeight >= mix.layers.swamp.weight) {
    mix.dominant = mix.layers.sea.weight > mix.layers.river.weight ? 'sea' : 'coast'
  }
  else if (mix.layers.swamp.weight >= 0.22 && mix.layers.swamp.weight >= mix.layers.mountain.weight && mix.layers.swamp.weight >= mix.layers.desert.weight) {
    mix.dominant = 'swamp'
  }
  else if (mix.layers.mountain.weight >= 0.25 && mix.layers.mountain.weight >= mix.layers.desert.weight) {
    mix.dominant = 'mountain'
  }
  else if (mix.layers.desert.weight >= 0.25) {
    mix.dominant = 'desert'
  }
  else {
    mix.dominant = ambienceAt(session, player, center)
  }
  return mix
}

export type AudioChannel = 'music' | 'sfx' | 'ambience' | 'voice'

export interface AudioCue {
  id: string
  channel: AudioChannel
  asset: string
  priority: number
  locale?: 'en' | 'de' | 'fr' | 'pl'
  loop?: boolean
  gain: number
  tick: number
  /** Stereo pan from -1 (left) to +1 (right). */
  pan?: number
  /** Normalized distance from camera center (0 = centered, 1 = far edge). */
  distance?: number
}

export interface AudioPlaybackHandle {
  cue: AudioCue
  stopped: boolean
  suspended: boolean
  setGain?: (gain: number) => void
  /** Smoothly updates stereo pan (-1..+1) on looping spatial ambience layers. */
  setPan?: (pan: number) => void
  /** Smoothly fades out this handle over `seconds` before stopping its audio nodes. */
  fadeOut?: (seconds: number) => void
  stop: () => void
  suspend: () => void
  resume: () => void
}

export interface AudioBackend {
  play: (cue: AudioCue) => AudioPlaybackHandle
  suspend?: () => void
  resume?: () => void
  dispose?: () => void
}

export interface AudioSettings {
  locale: 'en' | 'de' | 'fr' | 'pl'
  muted: boolean
  masterVolume: number
  volumes: Record<AudioChannel, number>
  maxConcurrentSfx: number
  cooldownTicks: number
}

const DEFAULT_SETTINGS: AudioSettings = {
  locale: 'en',
  muted: false,
  masterVolume: 0.85,
  volumes: { music: 0.6, sfx: 0.9, ambience: 0.45, voice: 1.0 },
  maxConcurrentSfx: 8,
  cooldownTicks: 6,
}

const CHANNELS: readonly AudioChannel[] = ['music', 'sfx', 'ambience', 'voice']

const FACTION_THEMES: Record<Race, string> = {
  roman: 'audio/music/roman-theme',
  egyptian: 'audio/music/egyptian-theme',
  asian: 'audio/music/asian-theme',
  amazon: 'audio/music/amazon-theme',
}

/** Deterministic in-memory audio backend for headless verification and soundscape inspection. */
export class RecordingAudioBackend implements AudioBackend {
  readonly played: AudioCue[] = []
  readonly active = new Set<AudioPlaybackHandle>()
  disposed = false

  play(cue: AudioCue): AudioPlaybackHandle {
    this.played.push(cue)
    const handle: AudioPlaybackHandle = {
      cue,
      stopped: false,
      suspended: false,
      stop: () => { handle.stopped = true; this.active.delete(handle) },
      suspend: () => { handle.suspended = true },
      resume: () => { handle.suspended = false },
    }
    this.active.add(handle)
    return handle
  }

  dispose(): void {
    for (const h of [...this.active]) h.stop()
    this.disposed = true
  }
}

type CueSpec = Omit<AudioCue, 'gain'>
function effect(name: string, priority: number, tick: number): CueSpec {
  return { id: 'sfx.' + name, channel: 'sfx', asset: 'audio/sfx/' + name, priority, tick }
}
function alertCue(name: string, locale: AudioSettings['locale'], priority: number, tick: number): CueSpec {
  return { id: 'voice.' + name, channel: 'voice', locale, asset: 'audio/voice/' + locale + '/' + name, priority, tick }
}

/** Resolves the distinct 1998 divine spell SFX key from a spell ID or event description. */
export function spellSoundKeyFor(spellOrText: string): string {
  const lower = spellOrText.toLowerCase()
  if (/freeze|frost|ice|snow/.test(lower)) return 'spell-freeze'
  if (/curse|ban|pest|plague|rot|spoil|weaken/.test(lower)) return 'spell-curse'
  if (/fog|eye|vision|reveal/.test(lower)) return 'magic-eye'
  if (/gild|convert|transmut|gold-to-stone|send|call|bring|gift|present/.test(lower)) return 'spell-transform'
  if (/growth|forest|green|irrigate|grassland/.test(lower)) return 'spell-chime'
  if (/fear|defeatism|motivate|morale/.test(lower)) return 'spell-resonance'
  if (/heal|bless|strength|shield|light|mana/.test(lower)) return 'spell-bless'
  return 'divine-intervention'
}

/** Prefer the simulation event kind. Only legacy broad categories and the
 * two outcomes sharing a kind need their historical English payload. */
export function cueForEvent(event: GameEvent, locale: AudioSettings['locale'], civilization?: Race): CueSpec | null {
  const { type, tick, text } = event
  switch (type) {
    case 'outcome': return alertCue(/^victory\b/i.test(text) ? 'victory' : 'defeat', locale, 100, tick)
    case 'captured': return alertCue('under-attack', locale, 90, tick)
    case 'building-attacked': return alertCue('raid', locale, 90, tick)
    case 'objective': return alertCue('objective', locale, 85, tick)
    case 'diplomacy': return alertCue('diplomacy', locale, 75, tick)
    case 'rejected':
    case 'spell-failed':
    case 'siege-blocked':
    case 'thief-seen': return effect('ui-reject', 30, tick)
    case 'site':
    case 'repaired': return effect('hammer', 50, tick)
    case 'site-levelled': return effect('site-levelled', 48, tick)
    case 'building-complete': return effect(/castle|large temple|tower/i.test(text) ? 'monument-fanfare' : 'building-complete', /castle|large temple|tower/i.test(text) ? 72 : 54, tick)
    case 'siege-built': return effect('building-complete', 60, tick)
    case 'demolished':
    case 'demolish': return effect('demolish', 60, tick)
    case 'destroyed':
    case 'building-destroyed': return effect('burning-collapse', 72, tick)
    case 'exhausted': return effect('earth-rumble', 52, tick)
    case 'prospect':
    case 'geologist':
    case 'survey-stranded':
    case 'deposit-found': return effect('geologist', 45, tick)
    case 'heal':
    case 'healed':
    case 'healer': return effect('healer', 40, tick)
    case 'recruit': return effect('recruit', 45, tick)
    case 'promotion': return effect('promotion', 65, tick)
    case 'shortage':
    case 'siege-out-of-ammo':
    case 'siege-no-ammo-stock': return effect('tool-missing', 36, tick)
    case 'theft':
    case 'thief-taken':
    case 'thief-delivered': return effect('thief-steal', 55, tick)
    case 'thief-empty':
    case 'thief-stranded':
    case 'cancel-claim': return effect('ui-toggle', 30, tick)
    case 'territory': return /pioneer/i.test(text) ? effect('pioneer-border', 38, tick) : null
    case 'building': {
      if (/complete/i.test(text)) {
        return effect(/castle|large temple|tower/i.test(text) ? 'monument-fanfare' : 'building-complete', /castle|large temple/i.test(text) ? 72 : 50, tick)
      }
      if (/destroyed|razed|collapsed|burned/i.test(text)) return effect('burning-collapse', 72, tick)
      return effect(/demolish/i.test(text) ? 'demolish' : 'hammer', 50, tick)
    }
    case 'siege-lost': return effect('burning-collapse', 70, tick)
    case 'siege-hit':
    case 'siege-destroyed-target': {
      if (/cannon/i.test(text)) return effect('cannon-impact', 74, tick)
      if (/gong/i.test(text)) return effect('war-gong', 72, tick)
      return effect('siege-impact', 70, tick)
    }
    case 'death': return effect(civilization === 'amazon' ? 'death-amazon' : civilization ? 'death-standard' : 'combat-clash', 70, tick)
    case 'capture': return effect(/captured a /i.test(text) ? 'tower-horn' : 'combat-clash', 70, tick)
    case 'combat': return effect(/siege|destroyed/i.test(text) ? 'siege-impact' : 'combat-clash', 70, tick)
    case 'cursed': return effect('spell-curse', 76, tick)
    case 'converted': return effect('spell-transform', 78, tick)
    case 'priest':
    case 'manna': return effect('temple-chant', 58, tick)
    case 'religion': return effect('divine-intervention', 80, tick)
    case 'intervention': return effect(spellSoundKeyFor(text), 80, tick)
    case 'ship-built': return effect('ship-launch', 65, tick)
    case 'ship-embark':
    case 'ship-disembark':
    case 'ship-blocked': return effect('harbor-bell', 52, tick)
    case 'ship-sunk': return effect('ship-sink', 65, tick)
    case 'naval': return effect(/sunk/i.test(text) ? 'ship-sink' : 'ship-launch', 65, tick)
    case 'donkey-bred':
    case 'donkey-lost':
    case 'trade-interrupted':
    case 'trade-blocked':
    case 'trade': return effect('donkey-bell', 40, tick)
    default: return null
  }
}

function sameEvent(a: GameEvent, b: GameEvent): boolean {
  return a === b || (a.tick === b.tick && a.player === b.player && a.type === b.type
    && a.entity === b.entity && a.tile === b.tile && a.text === b.text)
}

/**
 * Deterministic audio scheduler bridging real simulation events to browser or native audio backends.
 * Handles concurrency caps, voice preemption, cooldown throttling, localization, suspend/resume, and disposal.
 */
export class AudioScheduler {
  readonly settings: AudioSettings
  private readonly backend: AudioBackend
  private readonly activeByChannel: Record<AudioChannel, AudioPlaybackHandle[]> = { music: [], sfx: [], ambience: [], voice: [] }
  private readonly lastPlayedTick = new Map<string, number>()
  private history: GameEvent[] = []
  private readyAt = new Map<number, number>()
  private nextReadyAt = new Map<number, number>()
  private siegeReadyAt = new Map<number, number>()
  private invaded?: boolean
  private battleTick = -1
  private clashSeq = 0
  private workerTick = -1
  private lastBirdTick = -999
  private readonly ambienceLayerScale = new Map<string, number>()
  private readonly lastWorkStrikeBySettler = new Map<number, number>()
  private currentRace: Race = 'roman'
  private jukeboxTrack: JukeboxTrack = 'auto'
  private battleMusicUntil = -1
  private inBattleMusic = false
  private weatherHandle: AudioPlaybackHandle | null = null
  private currentWeather: WeatherAmbience = 'daylight'
  private suspended = false
  private disposed = false

  constructor(backend: AudioBackend, settings: Partial<AudioSettings> = {}) {
    this.backend = backend
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
      volumes: { ...DEFAULT_SETTINGS.volumes, ...(settings.volumes ?? {}) },
    }
  }

  get isSuspended(): boolean { return this.suspended }
  get isDisposed(): boolean { return this.disposed }

  private effectiveGain(channel: AudioChannel): number {
    if (this.settings.muted) return 0
    return Math.max(0, Math.min(1, this.settings.masterVolume * this.settings.volumes[channel]))
  }

  private prune(channel: AudioChannel): void {
    const list = this.activeByChannel[channel]
    let w = 0
    for (let i = 0; i < list.length; i++) {
      const h = list[i]!
      if (!h.stopped) list[w++] = h
    }
    list.length = w
  }

  setLocale(locale: AudioSettings['locale']): void {
    if (this.settings.locale === locale) return
    for (const h of this.activeByChannel.voice) h.stop()
    this.activeByChannel.voice = []
    this.settings.locale = locale
  }

  setVolume(channel: AudioChannel, level: number): void {
    if (!Number.isFinite(level)) return
    this.settings.volumes[channel] = Math.max(0, Math.min(1, level))
    this.prune(channel)
    const gain = this.effectiveGain(channel)
    for (const handle of this.activeByChannel[channel]) {
      if (!gain) handle.stop()
      else {
        const scale = channel === 'ambience' ? (this.ambienceLayerScale.get(handle.cue.id) ?? 1) : 1
        const nextGain = gain * scale
        handle.cue.gain = nextGain
        handle.setGain?.(nextGain)
      }
    }
    if (channel === 'ambience' && this.weatherHandle && !this.weatherHandle.stopped) {
      if (!gain) { this.weatherHandle.stop(); this.weatherHandle = null }
      else { this.weatherHandle.cue.gain = gain * 0.72; this.weatherHandle.setGain?.(gain * 0.72) }
    }
  }

  setMuted(muted: boolean): void {
    this.settings.muted = muted
    if (muted) {
      for (const ch of CHANNELS) {
        for (const h of this.activeByChannel[ch]) h.stop()
        this.activeByChannel[ch].length = 0
      }
      if (this.weatherHandle) { this.weatherHandle.stop(); this.weatherHandle = null }
    }
  }

  /** Layers subtle weather ambience (rain/dusk/mist) smoothly over the active biome soundscape. */
  setWeather(mode: WeatherAmbience, tick = 0): AudioPlaybackHandle | null {
    this.currentWeather = mode
    if (this.weatherHandle && !this.weatherHandle.stopped) {
      if (this.weatherHandle.cue.id === `weather.${mode}`) return this.weatherHandle
      if (this.weatherHandle.fadeOut) this.weatherHandle.fadeOut(1.2)
      else this.weatherHandle.stop()
      this.weatherHandle = null
    }
    if (mode === 'daylight' || this.disposed || this.suspended) return null
    const gain = this.effectiveGain('ambience') * 0.72
    if (gain <= 0) return null
    const cue: AudioCue = {
      id: `weather.${mode}`,
      channel: 'ambience',
      asset: `audio/ambience/weather-${mode}`,
      priority: 4,
      loop: true,
      gain,
      tick,
    }
    this.weatherHandle = this.backend.play(cue)
    return this.weatherHandle
  }

  /** Plays a crisp tactile UI or command micro-sound with optional stereo pan. */
  playUi(kind: UiSoundKind, tick = 0, pan = 0): AudioPlaybackHandle | null {
    const id = kind === 'reject' ? 'sfx.ui-reject' : `sfx.ui-${kind}`
    const priority = kind === 'flare' || kind === 'milestone' ? 68 : kind === 'reject' ? 35 : 28
    return this.trigger({ id, channel: 'sfx', asset: `audio/sfx/${id.slice(4)}`, priority, tick, pan })
  }

  /** Plays a distinct per-spell divine audio signature with optional stereo pan. */
  playSpell(spellId: string, tick = 0, pan = 0): AudioPlaybackHandle | null {
    const key = spellSoundKeyFor(spellId)
    return this.trigger({ id: `sfx.${key}`, channel: 'sfx', asset: `audio/sfx/${key}`, priority: 82, tick, pan })
  }

  previewAlert(): AudioPlaybackHandle | null {
    return this.trigger(alertCue('preview', this.settings.locale, 0, 0))
  }

  startMusic(civilization: Race, tick = 0): AudioPlaybackHandle | null {
    this.currentRace = civilization
    this.inBattleMusic = false
    if (this.jukeboxTrack !== 'auto') return this.setMusicTrack(this.jukeboxTrack, tick)
    return this.trigger({ id: `music.${civilization}`, channel: 'music', asset: FACTION_THEMES[civilization] ?? FACTION_THEMES.roman, priority: 10, loop: true, tick })
  }

  getMusicTrack(): JukeboxTrack { return this.jukeboxTrack }

  /** Switches the Music Jukebox to a specific civilization/battle soundtrack or returns to automatic dynamic scoring. */
  setMusicTrack(track: JukeboxTrack, tick = 0): AudioPlaybackHandle | null {
    this.jukeboxTrack = track
    if (track === 'auto') {
      this.inBattleMusic = false
      return this.trigger({ id: `music.${this.currentRace}`, channel: 'music', asset: FACTION_THEMES[this.currentRace] ?? FACTION_THEMES.roman, priority: 10, loop: true, tick })
    }
    if (track === 'battle') {
      this.inBattleMusic = true
      return this.trigger({ id: `music.battle.${this.currentRace}`, channel: 'music', asset: `audio/music/battle-${this.currentRace}`, priority: 12, loop: true, tick })
    }
    this.inBattleMusic = false
    return this.trigger({ id: `music.${track}`, channel: 'music', asset: FACTION_THEMES[track], priority: 10, loop: true, tick })
  }

  startAmbience(biome: AmbienceBiome, tick = 0, pan = 0): AudioPlaybackHandle | null {
    this.ambienceLayerScale.clear()
    this.ambienceLayerScale.set(`ambience.${biome}`, 1)
    return this.trigger({ id: `ambience.${biome}`, channel: 'ambience', asset: `audio/ambience/${biome}`, priority: 5, loop: true, tick, pan })
  }

  /** Applies a viewport-sampled biome ambience mix with up to 3 simultaneous stereo-panned layers, organic birds, and capped apiary bee buzz. */
  updateBiomeMix(mix: BiomeSoundMix, tick = 0): AudioPlaybackHandle | null {
    if (this.disposed || this.suspended) return null
    const baseGain = this.effectiveGain('ambience')
    if (baseGain <= 0) return null

    const panFor = (biome: AmbienceBiome): number => biome === 'sea'
      ? mix.layers.sea.pan
      : biome === 'coast'
        ? (mix.layers.sea.weight >= mix.layers.river.weight ? mix.layers.sea.pan : mix.layers.river.pan)
        : biome === 'forest'
          ? mix.layers.forest.pan
          : biome === 'swamp'
            ? mix.layers.swamp.pan
            : biome === 'mountain'
              ? mix.layers.mountain.pan
              : biome === 'desert'
                ? mix.layers.desert.pan
                : mix.layers.meadow.pan

    const desired: { biome: AmbienceBiome, scale: number, pan: number }[] = [
      { biome: mix.dominant, scale: 1, pan: panFor(mix.dominant) },
    ]
    const candidates: { biome: AmbienceBiome, weight: number, pan: number }[] = [
      { biome: 'sea', weight: mix.layers.sea.weight, pan: mix.layers.sea.pan },
      { biome: 'coast', weight: mix.layers.river.weight, pan: mix.layers.river.pan },
      { biome: 'forest', weight: mix.layers.forest.weight, pan: mix.layers.forest.pan },
      { biome: 'swamp', weight: mix.layers.swamp.weight, pan: mix.layers.swamp.pan },
      { biome: 'mountain', weight: mix.layers.mountain.weight, pan: mix.layers.mountain.pan },
      { biome: 'desert', weight: mix.layers.desert.weight, pan: mix.layers.desert.pan },
    ]
    candidates.sort((a, b) => b.weight - a.weight)
    for (let i = 0; i < candidates.length && desired.length < 3; i++) {
      const c = candidates[i]!
      if (c.weight < 0.14) break
      if (c.biome === mix.dominant) continue
      // Avoid layering both sea and coast simultaneously; pick the stronger water layer.
      if ((c.biome === 'sea' && desired.some(d => d.biome === 'coast')) || (c.biome === 'coast' && desired.some(d => d.biome === 'sea'))) continue
      desired.push({ biome: c.biome, scale: Math.min(0.85, Math.max(0.28, c.weight * 1.15)), pan: c.pan })
    }

    this.prune('ambience')
    const active = this.activeByChannel.ambience
    const keepIds = new Set(desired.map(d => `ambience.${d.biome}`))
    const kept: AudioPlaybackHandle[] = []
    for (let i = 0; i < active.length; i++) {
      const h = active[i]!
      if (keepIds.has(h.cue.id)) kept.push(h)
      else {
        this.ambienceLayerScale.delete(h.cue.id)
        if (h.fadeOut) h.fadeOut(1.1)
        else h.stop()
      }
    }
    this.activeByChannel.ambience = kept

    let primary: AudioPlaybackHandle | null = null
    for (let i = 0; i < desired.length; i++) {
      const d = desired[i]!
      const id = `ambience.${d.biome}`
      this.ambienceLayerScale.set(id, d.scale)
      const targetGain = baseGain * d.scale
      let handle = kept.find(h => h.cue.id === id) ?? null
      if (handle) {
        handle.cue.gain = targetGain
        handle.setGain?.(targetGain)
        handle.setPan?.(d.pan)
      }
      else {
        handle = this.backend.play({
          id,
          channel: 'ambience',
          asset: `audio/ambience/${d.biome}`,
          priority: i === 0 ? 5 : 4,
          loop: true,
          gain: targetGain,
          tick,
          pan: d.pan,
        })
        kept.push(handle)
        this.lastPlayedTick.set(id, tick)
      }
      if (i === 0) primary = handle
    }

    // Organic stereo bird chirps scaled by visible tree/meadow density.
    const birdWeight = Math.max(mix.layers.forest.weight, mix.layers.meadow.weight * 0.55)
    const birdCadence = Math.round(300 - Math.min(1, birdWeight) * 140)
    if (birdWeight >= 0.16 && tick > 0 && tick - this.lastBirdTick >= birdCadence) {
      this.lastBirdTick = tick
      const basePan = mix.layers.forest.weight >= 0.12 ? mix.layers.forest.pan : mix.layers.meadow.pan
      const jitterPan = Math.max(-0.85, Math.min(0.85, basePan + (((tick * 37) % 11) - 5) * 0.05))
      this.trigger({
        id: 'sfx.forest-birds',
        channel: 'sfx',
        asset: 'audio/sfx/forest-birds',
        priority: 10,
        tick,
        pan: jitterPan,
        distance: Math.max(0.25, 0.85 - birdWeight * 0.45),
      })
    }

    if (mix.layers.apiary.weight >= 0.15) {
      this.trigger({
        id: 'sfx.bee-buzz',
        channel: 'sfx',
        asset: 'audio/sfx/bee-buzz',
        priority: 12,
        tick,
        pan: mix.layers.apiary.pan,
        distance: Math.max(0.25, 1 - mix.layers.apiary.weight),
      })
    }
    return primary
  }

  /** Plays a distinct per-weapon or faction-specific combat sound cue with spatial stereo pan. */
  playCombatCue(kind: WeaponSoundKind, tick = 0, pan = 0, distance = 0): AudioPlaybackHandle | null {
    const spec = WEAPON_CUE_MAP[kind]
    return this.trigger({
      id: `sfx.${spec.name}`,
      channel: 'sfx',
      asset: `audio/sfx/${spec.name}`,
      priority: spec.priority,
      tick,
      pan,
      distance,
    })
  }

  /** Plays a subtle camera-proximal spatialized settlement ambience cue (throttled via SFX cooldown). */
  triggerWorkshopAmbience(kind: WorkshopAmbience, tick = 0, pan = 0, distance = 0): AudioPlaybackHandle | null {
    const spec = kind === 'burning' ? effect('fire-burn', 22, tick)
      : kind === 'sailing' ? effect('ship-sail', 16, tick)
        : kind === 'weaponsmith' ? effect('smith-weapon', 18, tick)
          : kind === 'smithy' ? effect('anvil-clang', 18, tick)
            : kind === 'melter' ? effect('melter', 17, tick)
              : kind === 'smelter' ? effect('iron-smelter', 17, tick)
                : kind === 'construction' ? effect('hammer-double', 16, tick)
                  : kind === 'leveling' ? effect('dig', 15, tick)
                    : kind === 'sawmill' ? effect('saw', 16, tick)
                      : kind === 'woodcutter' ? effect('wood-chop', 15, tick)
                        : kind === 'stonecutter' ? effect('stone-chop', 15, tick)
                          : kind === 'mill' ? effect('mill', 15, tick)
                            : kind === 'bakery' ? effect('bakery', 15, tick)
                              : kind === 'waterworks' ? effect('waterworks', 15, tick)
                                : kind === 'winery' ? effect('winery', 14, tick)
                                  : kind === 'miner' ? effect(tick % 2 === 0 ? 'miner' : 'mine-cart', 15, tick)
                                    : kind === 'forester' ? effect('forester', 13, tick)
                                      : kind === 'temple' ? effect('temple-chant', 14, tick)
                                        : kind === 'farm' ? effect(tick % 3 === 0 ? 'farmer-sow' : tick % 3 === 1 ? 'farmer-action' : 'farmer-harvest', 14, tick)
                                          : kind === 'charcoal' ? effect('charcoal-burner', 15, tick)
                                            : kind === 'pigs' ? effect('pigs', 14, tick)
                                              : kind === 'donkey' ? effect(tick % 2 === 0 ? 'donkey-bell' : 'pasture', 14, tick)
                                                : kind === 'butcher' ? effect('butcher', 14, tick)
                                                  : kind === 'fisher' ? effect((tick % 3 === 0 ? 'fisherman-cast' : tick % 3 === 1 ? 'fisherman' : 'fisherman-catch'), 14, tick)
                                                    : kind === 'siege-workshop' ? effect('catapult-load', 15, tick)
                                                      : kind === 'birds' ? effect('forest-birds', 12, tick)
                                                        : kind === 'wildlife' ? effect('wildlife', 12, tick)
                                                          : effect('harbor-bell', 15, tick)
    return this.trigger({ ...spec, pan, distance })
  }

  /** A restored event log is history. Keep the looping ambience and music running. */
  resetSession(events: readonly GameEvent[]): void {
    this.history = events.slice()
    this.readyAt.clear()
    this.siegeReadyAt.clear()
    this.battleTick = -1
    this.clashSeq = 0
    this.workerTick = -1
    this.lastBirdTick = -999
    this.lastWorkStrikeBySettler.clear()
    this.battleMusicUntil = -1
    this.inBattleMusic = false
    this.invaded = undefined
    this.lastPlayedTick.clear()
    for (const channel of ['voice', 'sfx'] as const) {
      for (const handle of this.activeByChannel[channel]) handle.stop()
      this.activeByChannel[channel] = []
    }
  }

  /** Local events retain identity. A network turn can replace the entire
   * bounded log with decoded objects. Match the overlapping suffix so that
   * a second event in the same tick is heard without replaying history. */
  updateSession(events: readonly GameEvent[], player: number, spatial?: SpatialContext): void {
    const last = this.history.at(-1)
    if (events.at(-1) === last) return
    let start = last ? events.lastIndexOf(last) + 1 : 0
    if (last && !start && events.length && events[0]!.tick <= last.tick) {
      for (let n = Math.min(events.length, this.history.length); n > 0; n--) {
        if (!sameEvent(last, events[n - 1]!)) continue
        const offset = this.history.length - n
        let i = 0
        while (i < n && sameEvent(this.history[offset + i]!, events[i]!)) i++
        if (i === n) { start = n; break }
      }
    }
    this.history = events.slice()
    for (let i = start; i < events.length; i++) {
      const ev = events[i]!
      if (ev.player !== player) continue
      const base = cueForEvent(ev, this.settings.locale, this.currentRace)
      if (!base) continue
      if (base.channel === 'sfx' && ev.tile !== undefined && spatial) {
        const pos = spatializeTile(ev.tile, spatial)
        this.trigger({ ...base, pan: pos.pan, distance: pos.distance })
      }
      else {
        this.trigger(base)
      }
    }
  }

  /** A strike resets the attacking soldier's cooldown. Use only our own
   * soldiers and the same visible intruder count as the map warning. */
  updateBattle(settlers: Iterable<Settler>, player: number, invaders: number, tick: number, spatial?: SpatialContext): void {
    if (tick === this.battleTick) return
    this.battleTick = tick
    const current = this.nextReadyAt
    current.clear()
    let clashCount = 0
    let clashWeapon: WeaponSoundKind = 'sword'
    let clashTile: number | undefined
    for (const person of settlers) {
      if (person.owner !== player || !person.soldier || person.aboard) continue
      if (person.effects) {
        let disabled = false
        for (let i = 0; i < person.effects.length; i++) {
          const e = person.effects[i]!
          if (e.until > tick && (e.kind === 'frozen' || (person.inside && e.kind === 'no-arrows'))) { disabled = true; break }
        }
        if (disabled) continue
      }
      // At 4x the HUD may sample precisely one strike apart. The remaining
      // cooldown can be identical, but the next ready tick has moved.
      const cooldown = person.soldier.cooldown
      const previous = this.readyAt.get(person.id)
      if (cooldown > 0 && previous !== undefined && tick + cooldown > previous) {
        clashCount++
        const cue = weaponCueFor(person.profession, this.currentRace)
        if (cue === 'bow' || cue === 'egyptian-bow' || (clashWeapon === 'sword' && cue === 'spear')) {
          clashWeapon = cue
        }
        if (clashTile === undefined && spatial?.mapWidth) clashTile = person.y * spatial.mapWidth + person.x
      }
      current.set(person.id, tick + cooldown)
    }
    this.nextReadyAt = this.readyAt
    this.readyAt = current
    const clash = clashCount > 0
    if (clash) {
      const pos = spatializeTile(clashTile, spatial)
      this.playCombatCue(clashWeapon, tick, pos.pan, pos.distance)
      if (clashWeapon === 'bow' || clashWeapon === 'egyptian-bow') {
        this.playCombatCue('arrow-flight', tick, Math.max(-0.85, Math.min(0.85, pos.pan + 0.06)), pos.distance)
      }
      else if (clashCount >= 2 || (this.clashSeq > 0 && this.clashSeq % 2 === 1)) {
        const accent: WeaponSoundKind = this.clashSeq % 2 === 1 ? 'shield-block' : 'combat-impact'
        const panShift = this.clashSeq % 2 === 1 ? -0.08 : 0.08
        this.playCombatCue(accent, tick, Math.max(-0.85, Math.min(0.85, pos.pan + panShift)), Math.min(1, pos.distance + 0.08))
      }
      this.clashSeq++
    }
    if (invaders && this.invaded === false) this.trigger(alertCue('under-attack', this.settings.locale, 90, tick))
    this.invaded = invaders > 0
    // Dynamic combat music transition: engage martial percussion during active clashes/raids and hold briefly.
    if (this.jukeboxTrack === 'auto') {
      if (clash || invaders > 0) {
        this.battleMusicUntil = tick + 140
        if (!this.inBattleMusic && this.activeByChannel.music.length > 0) {
          this.inBattleMusic = true
          this.trigger({ id: `music.battle.${this.currentRace}`, channel: 'music', asset: `audio/music/battle-${this.currentRace}`, priority: 12, loop: true, tick })
        }
      }
      else if (this.inBattleMusic && tick > this.battleMusicUntil && this.activeByChannel.music.length > 0) {
        this.inBattleMusic = false
        this.trigger({ id: `music.${this.currentRace}`, channel: 'music', asset: FACTION_THEMES[this.currentRace] ?? FACTION_THEMES.roman, priority: 10, loop: true, tick })
      }
    }
  }

  /**
   * Triggers spatialized, stereo-panned original Settlers III work sounds for visible
   * woodcutters (axe chop + falling tree), stonecutters, diggers (shoveling), and
   * builders (rhythmic hammering, double-taps & timber sawing) near the camera.
   */
  updateWorkerSounds(session: Session, player: number, spatial?: SpatialContext): void {
    const tick = session.state.tick
    if (tick === this.workerTick) return
    this.workerTick = tick
    const center = spatial?.center
    const radius = Math.min(24, spatial?.radius ?? 20)
    const width = session.state.map.width
    const visible = session.state.players[player - 1]?.visible

    for (const s of session.state.settlers.values()) {
      if (s.action !== 'working' || s.inside || s.aboard !== undefined) continue
      const tile = s.y * width + s.x
      if (s.owner !== player && visible?.[tile] !== 1) continue
      if (center && (Math.abs(s.x - center.x) > radius || Math.abs(s.y - center.y) > radius)) continue

      const step = s.program?.steps[s.program.pc]
      const workTicks = step?.op === 'work' ? step.ticks : 0
      const prevStrike = this.lastWorkStrikeBySettler.get(s.id) ?? -999
      const stagger = s.id % 5

      if (s.profession === 'builder') {
        const steps = s.program?.steps
        let isBuilding = false
        if (steps) {
          for (let si = 0; si < steps.length; si++) {
            const op = steps[si]!
            if (op.op === 'do' && op.effect === 'build') { isBuilding = true; break }
          }
        }
        if (!isBuilding) continue
        if (tick - prevStrike >= 11 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          const pos = spatializeTile(tile, spatial)
          const cycle = (Math.floor(tick / 11) + s.id) % 4
          const cueKind = cycle === 2 ? 'hammer-double' : cycle === 3 ? 'saw' : 'hammer'
          this.trigger({ ...effect(cueKind, 38, tick), pan: pos.pan, distance: pos.distance })
        }
      }
      else if (s.profession === 'digger') {
        const steps = s.program?.steps
        let isLeveling = false
        if (steps) {
          for (let si = 0; si < steps.length; si++) {
            const op = steps[si]!
            if (op.op === 'do' && op.effect === 'level') { isLeveling = true; break }
          }
        }
        if (!isLeveling) continue
        if (tick - prevStrike >= 14 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          const pos = spatializeTile(tile, spatial)
          this.trigger({ ...effect('dig', 32, tick), pan: pos.pan, distance: pos.distance })
        }
      }
      else if (s.profession === 'woodcutter') {
        const pos = spatializeTile(tile, spatial)
        if (workTicks > 0 && s.step >= workTicks - 3 && tick - prevStrike >= 6) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          this.trigger({ ...effect('tree-fall', 42, tick), pan: pos.pan, distance: pos.distance })
        }
        else if (tick - prevStrike >= 13 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          this.trigger({ ...effect('wood-chop', 32, tick), pan: pos.pan, distance: pos.distance })
        }
      }
      else if (s.profession === 'stonecutter') {
        if (tick - prevStrike >= 15 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          const pos = spatializeTile(tile, spatial)
          this.trigger({ ...effect('stone-chop', 28, tick), pan: pos.pan, distance: pos.distance })
        }
      }
      else if (s.profession === 'geologist') {
        if (tick - prevStrike >= 18 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          const pos = spatializeTile(tile, spatial)
          this.trigger({ ...effect('geologist', 30, tick), pan: pos.pan, distance: pos.distance })
        }
      }
      else if (s.profession === 'farmer') {
        if (tick - prevStrike >= 17 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          const pos = spatializeTile(tile, spatial)
          const farmCue = (s.id + Math.floor(tick / 17)) % 3 === 0 ? 'farmer-harvest' : (s.id + Math.floor(tick / 17)) % 3 === 1 ? 'farmer-action' : 'farmer-sow'
          this.trigger({ ...effect(farmCue, 24, tick), pan: pos.pan, distance: pos.distance })
        }
      }
      else if (s.profession === 'fisher') {
        if (tick - prevStrike >= 18 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          const pos = spatializeTile(tile, spatial)
          const fishCue = (s.id + Math.floor(tick / 18)) % 3 === 0 ? 'fisherman-cast' : (s.id + Math.floor(tick / 18)) % 3 === 1 ? 'fisherman' : 'fisherman-catch'
          this.trigger({ ...effect(fishCue, 24, tick), pan: pos.pan, distance: pos.distance })
        }
      }
      else if (s.profession === 'forester') {
        if (tick - prevStrike >= 18 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          const pos = spatializeTile(tile, spatial)
          this.trigger({ ...effect('forester', 24, tick), pan: pos.pan, distance: pos.distance })
        }
      }
      else if (s.profession === 'pioneer') {
        if (tick - prevStrike >= 18 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          const pos = spatializeTile(tile, spatial)
          this.trigger({ ...effect('pioneer-border', 26, tick), pan: pos.pan, distance: pos.distance })
        }
      }
      else if (s.profession === 'healer') {
        if (tick - prevStrike >= 22 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          const pos = spatializeTile(tile, spatial)
          this.trigger({ ...effect('healer', 28, tick), pan: pos.pan, distance: pos.distance })
        }
      }
      else if (s.profession === 'priest') {
        if (tick - prevStrike >= 24 + stagger) {
          this.lastWorkStrikeBySettler.set(s.id, tick)
          const pos = spatializeTile(tile, spatial)
          this.trigger({ ...effect('temple-chant', 26, tick), pan: pos.pan, distance: pos.distance })
        }
      }
    }
    if (session.state.siege?.length) {
      const siegeList = session.state.siege
      for (let i = 0; i < siegeList.length; i++) {
        const eng = siegeList[i]!
        const tile = eng.y * width + eng.x
        if (eng.owner !== player && visible?.[tile] !== 1) continue
        const prev = this.siegeReadyAt.get(eng.id)
        const nextReady = tick + eng.cooldown
        this.siegeReadyAt.set(eng.id, nextReady)
        if (eng.cooldown > 0 && prev !== undefined && nextReady > prev) {
          if (center && (Math.abs(eng.x - center.x) > radius || Math.abs(eng.y - center.y) > radius)) continue
          const pos = spatializeTile(tile, spatial)
          const cueName = eng.kind === 'cannon' ? 'cannon-shot' : eng.kind === 'ballista' ? 'arrow-shot' : eng.kind === 'war-gong' ? 'war-gong' : 'catapult'
          this.trigger({ ...effect(cueName, 72, tick), pan: pos.pan, distance: pos.distance })
        }
        else if (eng.ammo === 0 && eng.cooldown === 0 && tick % 24 === (eng.id % 24)) {
          if (center && (Math.abs(eng.x - center.x) > radius || Math.abs(eng.y - center.y) > radius)) continue
          const pos = spatializeTile(tile, spatial)
          this.trigger({ ...effect('catapult-load', 26, tick), pan: pos.pan, distance: pos.distance })
        }
      }
    }
    if (this.lastWorkStrikeBySettler.size > 256) {
      for (const [id, last] of this.lastWorkStrikeBySettler) {
        if (tick - last > 200) this.lastWorkStrikeBySettler.delete(id)
      }
    }
  }

  /** Consumes real simulation GameEvents for a player and schedules matching audio cues. */
  ingestEvents(events: readonly GameEvent[]): AudioPlaybackHandle[] {
    const started: AudioPlaybackHandle[] = []
    for (const ev of events) {
      const base = cueForEvent(ev, this.settings.locale)
      if (!base) continue
      const handle = this.trigger(base)
      if (handle) started.push(handle)
    }
    return started
  }

  /** Subtle contextual acoustic signature when inspecting a completed building. */
  playBuildingSignature(buildingType: string, tick: number): AudioPlaybackHandle | null {
    let cueName = 'ui-click'
    if (buildingType === 'sawmill') cueName = 'saw'
    else if (buildingType === 'woodcutter') cueName = 'wood-chop'
    else if (buildingType === 'forester') cueName = 'forester'
    else if (buildingType === 'stonecutter') cueName = 'stone-chop'
    else if (buildingType === 'weaponsmith') cueName = 'smith-weapon'
    else if (buildingType === 'toolsmith') cueName = 'anvil-clang'
    else if (buildingType === 'iron-smelter') cueName = 'iron-smelter'
    else if (buildingType === 'gold-smelter') cueName = 'melter'
    else if (buildingType === 'charcoal-maker' || buildingType === 'gunpowder-maker') cueName = 'charcoal-burner'
    else if (buildingType === 'bakery') cueName = 'bakery'
    else if (buildingType === 'mill') cueName = 'mill'
    else if (buildingType === 'waterworks') cueName = 'waterworks'
    else if (buildingType === 'winery' || buildingType === 'brewery' || buildingType === 'mead-brewery' || buildingType === 'distillery') cueName = 'winery'
    else if (buildingType === 'pig-farm') cueName = 'pigs'
    else if (buildingType === 'slaughterhouse') cueName = 'butcher'
    else if (buildingType === 'fisher') cueName = 'fisherman'
    else if (buildingType === 'grain-farm' || buildingType === 'rice-farm') cueName = 'farmer-harvest'
    else if (buildingType === 'beekeeper' || buildingType === 'apiary') cueName = 'bee-buzz'
    else if (buildingType.endsWith('-mine')) cueName = 'miner'
    else if (buildingType === 'small-temple' || buildingType === 'large-temple' || buildingType === 'big-temple') cueName = 'temple-chant'
    else if (buildingType === 'alchemist') cueName = 'spell-chime'
    else if (buildingType === 'shipyard' || buildingType === 'harbor') cueName = 'harbor-bell'
    else if (buildingType === 'marketplace' || buildingType === 'donkey-farm') cueName = 'donkey-bell'
    else if (buildingType === 'healers-hut' || buildingType === 'healer') cueName = 'healer'
    else if (buildingType === 'siege-workshop' || buildingType === 'catapult-workshop' || buildingType === 'catapult-hall' || buildingType === 'ballista-hall' || buildingType === 'cannon-hall' || buildingType === 'gong-hall') cueName = 'catapult-load'
    else if (buildingType === 'barracks' || buildingType === 'castle' || buildingType.includes('tower')) cueName = 'recruit'
    return this.trigger({
      id: 'sfx.inspect.' + buildingType,
      channel: 'sfx',
      asset: 'audio/sfx/' + cueName,
      priority: 18,
      tick,
      distance: 0.35,
    })
  }

  trigger(base: Omit<AudioCue, 'gain'>): AudioPlaybackHandle | null {
    if (this.disposed || this.suspended || (base.channel === 'sfx' && this.settings.maxConcurrentSfx <= 0)) return null
    const gain = this.effectiveGain(base.channel)
    if (gain <= 0) return null

    // Cooldown throttling for repeated non-looping SFX.
    if (base.channel === 'sfx') {
      const prev = this.lastPlayedTick.get(base.id)
      if (prev !== undefined && base.tick >= prev && base.tick - prev < this.settings.cooldownTicks) return null
    }

    this.prune(base.channel)
    const active = this.activeByChannel[base.channel]

    if (base.channel === 'music' || base.channel === 'ambience') {
      const existing = active.find(h => h.cue.id === base.id)
      if (existing) {
        if (base.channel === 'ambience' && base.pan !== undefined) existing.setPan?.(base.pan)
        return existing
      }
      for (const h of active) {
        if (h.fadeOut) h.fadeOut(base.channel === 'music' ? 1.4 : 1.1)
        else h.stop()
      }
      this.activeByChannel[base.channel] = []
    }
    else if (base.channel === 'voice') {
      const current = active[0]
      if (current && current.cue.priority > base.priority) return null
      if (current) current.stop()
      this.activeByChannel.voice = []
    }
    else if (base.channel === 'sfx' && active.length >= this.settings.maxConcurrentSfx) {
      // Evict lowest-priority active SFX if this cue has strictly higher priority.
      active.sort((a, b) => a.cue.priority - b.cue.priority)
      if (active[0]!.cue.priority >= base.priority) return null
      active.shift()!.stop()
    }

    const atten = base.channel === 'sfx' && base.distance !== undefined ? Math.max(0.32, 1 - base.distance * 0.65) : 1
    const cue: AudioCue = { ...base, gain: gain * atten }
    const handle = this.backend.play(cue)
    this.activeByChannel[base.channel].push(handle)
    this.lastPlayedTick.set(base.id, base.tick)
    return handle
  }

  suspend(): void {
    if (this.disposed || this.suspended) return
    this.suspended = true
    this.backend.suspend?.()
    for (const ch of CHANNELS) {
      this.prune(ch)
      for (const h of this.activeByChannel[ch]) h.suspend()
    }
    if (this.weatherHandle && !this.weatherHandle.stopped) this.weatherHandle.suspend()
  }

  resume(): void {
    if (this.disposed || !this.suspended) return
    this.suspended = false
    this.backend.resume?.()
    for (const ch of CHANNELS) {
      this.prune(ch)
      for (const h of this.activeByChannel[ch]) h.resume()
    }
    if (this.weatherHandle && !this.weatherHandle.stopped) this.weatherHandle.resume()
    else if (this.currentWeather !== 'daylight') this.setWeather(this.currentWeather)
  }

  dispose(): void {
    if (this.disposed) return
    for (const ch of CHANNELS) {
      for (const h of this.activeByChannel[ch]) h.stop()
      this.activeByChannel[ch].length = 0
    }
    if (this.weatherHandle) { this.weatherHandle.stop(); this.weatherHandle = null }
    this.backend.dispose?.()
    this.disposed = true
  }
}
