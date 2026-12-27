import type { Session, Point } from './engine'
import { perceivedTerrain } from './engine/perception'
import { terrainIs } from './engine/landscapes'
import type { Race } from './engine/faction-names'
import type { GameEvent, Settler } from './engine/state'

export type AmbienceBiome = 'meadow' | 'coast' | 'mountain' | 'desert'
export type WorkshopAmbience = 'smithy' | 'construction' | 'harbor'

const SMITHY_TYPES = new Set(['weaponsmith', 'toolsmith', 'iron-smelter', 'gold-smelter'])

/** Detects active nearby workshops around the camera center for subtle spatial settlement ambience. */
export function workshopAmbienceAt(session: Session, player: number, center: Point | null, radius = 9): WorkshopAmbience | null {
  if (!center) return null
  let foundConstruction = false
  let foundHarbor = false
  for (const b of session.state.buildings.values()) {
    if (b.owner !== player || b.suspended) continue
    if (Math.abs(b.x - center.x) > radius || Math.abs(b.y - center.y) > radius) continue
    if (b.phase === 'active' && (b.cycle ?? 0) > 0 && SMITHY_TYPES.has(b.type)) return 'smithy'
    if (b.phase === 'building' && b.workers.length > 0) foundConstruction = true
    if (b.phase === 'active' && (b.type === 'harbor' || b.type === 'shipyard')) foundHarbor = true
  }
  if (foundConstruction) return 'construction'
  if (foundHarbor) return 'harbor'
  return null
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

export type AudioChannel = 'music' | 'sfx' | 'ambience' | 'voice'

export interface AudioCue {
  id: string
  channel: AudioChannel
  asset: string
  priority: number
  locale?: 'en' | 'de' | 'fr'
  loop?: boolean
  gain: number
  tick: number
}

export interface AudioPlaybackHandle {
  cue: AudioCue
  stopped: boolean
  suspended: boolean
  setGain?: (gain: number) => void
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
  locale: 'en' | 'de' | 'fr'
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

/** Prefer the simulation event kind. Only legacy broad categories and the
 * two outcomes sharing a kind need their historical English payload. */
export function cueForEvent(event: GameEvent, locale: AudioSettings['locale']): CueSpec | null {
  const { type, tick, text } = event
  switch (type) {
    case 'outcome': return alertCue(/^victory\b/i.test(text) ? 'victory' : 'defeat', locale, 100, tick)
    case 'captured': return alertCue('under-attack', locale, 90, tick)
    case 'objective': return alertCue('objective', locale, 85, tick)
    case 'diplomacy': return alertCue('diplomacy', locale, 75, tick)
    case 'rejected':
    case 'spell-failed': return effect('ui-reject', 30, tick)
    case 'site': return effect('hammer', 50, tick)
    case 'building-complete': return effect('building-complete', 50, tick)
    case 'demolished':
    case 'demolish': return effect('demolish', 60, tick)
    case 'prospect':
    case 'geologist':
    case 'deposit-found': return effect('geologist', 45, tick)
    case 'heal':
    case 'healed':
    case 'healer': return effect('healer', 40, tick)
    case 'recruit': return effect('recruit', 45, tick)
    case 'promotion': return effect('promotion', 65, tick)
    case 'theft': return effect('ui-reject', 55, tick)
    case 'building': return effect(/complete/i.test(text) ? 'building-complete' : /demolish/i.test(text) ? 'demolish' : 'hammer', 50, tick)
    case 'siege-lost':
    case 'siege-hit':
    case 'siege-destroyed-target': return effect('siege-impact', 70, tick)
    case 'death':
    case 'capture': return effect('combat-clash', 70, tick)
    case 'combat': return effect(/siege|destroyed/i.test(text) ? 'siege-impact' : 'combat-clash', 70, tick)
    case 'religion':
    case 'converted':
    case 'intervention': return effect('divine-intervention', 80, tick)
    case 'ship-built': return effect('ship-launch', 65, tick)
    case 'ship-sunk': return effect('ship-sink', 65, tick)
    case 'naval': return effect(/sunk/i.test(text) ? 'ship-sink' : 'ship-launch', 65, tick)
    case 'donkey-bred':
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
  private invaded?: boolean
  private battleTick = -1
  private currentRace: Race = 'roman'
  private battleMusicUntil = -1
  private inBattleMusic = false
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
        handle.cue.gain = gain
        handle.setGain?.(gain)
      }
    }
  }

  setMuted(muted: boolean): void {
    this.settings.muted = muted
    if (muted) {
      for (const ch of CHANNELS) {
        for (const h of this.activeByChannel[ch]) h.stop()
        this.activeByChannel[ch].length = 0
      }
    }
  }

  previewAlert(): AudioPlaybackHandle | null {
    return this.trigger(alertCue('preview', this.settings.locale, 0, 0))
  }

  startMusic(civilization: Race, tick = 0): AudioPlaybackHandle | null {
    this.currentRace = civilization
    this.inBattleMusic = false
    return this.trigger({ id: `music.${civilization}`, channel: 'music', asset: FACTION_THEMES[civilization] ?? FACTION_THEMES.roman, priority: 10, loop: true, tick })
  }

  startAmbience(biome: AmbienceBiome, tick = 0): AudioPlaybackHandle | null {
    return this.trigger({ id: `ambience.${biome}`, channel: 'ambience', asset: `audio/ambience/${biome}`, priority: 5, loop: true, tick })
  }

  /** Plays a subtle camera-proximal settlement ambience cue (throttled via SFX cooldown). */
  triggerWorkshopAmbience(kind: WorkshopAmbience, tick = 0): AudioPlaybackHandle | null {
    if (kind === 'smithy') return this.trigger(effect('anvil-clang', 18, tick))
    if (kind === 'construction') return this.trigger(effect('hammer', 15, tick))
    return this.trigger(effect('harbor-bell', 15, tick))
  }

  /** A restored event log is history. Keep the looping ambience and music running. */
  resetSession(events: readonly GameEvent[]): void {
    this.history = events.slice()
    this.readyAt.clear()
    this.battleTick = -1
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
  updateSession(events: readonly GameEvent[], player: number): void {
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
      const base = cueForEvent(ev, this.settings.locale)
      if (base) this.trigger(base)
    }
  }

  /** A strike resets the attacking soldier's cooldown. Use only our own
   * soldiers and the same visible intruder count as the map warning. */
  updateBattle(settlers: Iterable<Settler>, player: number, invaders: number, tick: number): void {
    if (tick === this.battleTick) return
    this.battleTick = tick
    const current = this.nextReadyAt
    current.clear()
    let clash = false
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
      if (cooldown > 0 && previous !== undefined && tick + cooldown > previous) clash = true
      current.set(person.id, tick + cooldown)
    }
    this.nextReadyAt = this.readyAt
    this.readyAt = current
    if (clash) this.trigger(effect('combat-clash', 70, tick))
    if (invaders && this.invaded === false) this.trigger(alertCue('under-attack', this.settings.locale, 90, tick))
    this.invaded = invaders > 0
    // Dynamic combat music transition: engage martial percussion during active clashes/raids and hold briefly.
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
      if (active.some(h => h.cue.id === base.id)) return active[0]!
      for (const h of active) h.stop()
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

    const cue: AudioCue = { ...base, gain }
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
  }

  resume(): void {
    if (this.disposed || !this.suspended) return
    this.suspended = false
    this.backend.resume?.()
    for (const ch of CHANNELS) {
      this.prune(ch)
      for (const h of this.activeByChannel[ch]) h.resume()
    }
  }

  dispose(): void {
    if (this.disposed) return
    for (const ch of CHANNELS) {
      for (const h of this.activeByChannel[ch]) h.stop()
      this.activeByChannel[ch].length = 0
    }
    this.backend.dispose?.()
    this.disposed = true
  }
}
