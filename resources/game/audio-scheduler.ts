import type { Race } from './engine/faction-names'
import type { GameEvent } from './engine/state'

export type AudioChannel = 'music' | 'sfx' | 'ambience' | 'voice'

export interface AudioCue {
  id: string
  channel: AudioChannel
  asset: string
  priority: number
  loop?: boolean
  gain: number
  tick: number
}

export interface AudioPlaybackHandle {
  cue: AudioCue
  stopped: boolean
  suspended: boolean
  stop: () => void
  suspend: () => void
  resume: () => void
}

export interface AudioBackend {
  play: (cue: AudioCue) => AudioPlaybackHandle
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

/** Maps a simulation GameEvent into a concrete localized AudioCue, or null if silent. */
export function cueForEvent(event: GameEvent, locale: AudioSettings['locale']): Omit<AudioCue, 'gain'> | null {
  const text = event.text.toLowerCase()
  switch (event.type) {
    case 'outcome':
      return { id: text.includes('victory') ? 'voice.victory' : 'voice.defeat', channel: 'voice', asset: `audio/voice/${locale}/${text.includes('victory') ? 'victory' : 'defeat'}`, priority: 100, tick: event.tick }
    case 'objective':
      return { id: 'voice.objective', channel: 'voice', asset: `audio/voice/${locale}/objective`, priority: 85, tick: event.tick }
    case 'rejected':
      return { id: 'sfx.ui-reject', channel: 'sfx', asset: 'audio/sfx/ui-reject', priority: 30, tick: event.tick }
    case 'combat':
      return { id: text.includes('siege') || text.includes('destroyed') ? 'sfx.siege-impact' : 'sfx.combat-clash', channel: 'sfx', asset: text.includes('siege') ? 'audio/sfx/siege-impact' : 'audio/sfx/combat-clash', priority: 70, tick: event.tick }
    case 'religion':
      return { id: 'sfx.divine-intervention', channel: 'sfx', asset: 'audio/sfx/divine-intervention', priority: 80, tick: event.tick }
    case 'naval':
      return { id: text.includes('sunk') ? 'sfx.ship-sink' : 'sfx.ship-launch', channel: 'sfx', asset: text.includes('sunk') ? 'audio/sfx/ship-sink' : 'audio/sfx/ship-launch', priority: 65, tick: event.tick }
    case 'diplomacy':
      return { id: 'voice.diplomacy', channel: 'voice', asset: `audio/voice/${locale}/diplomacy`, priority: 75, tick: event.tick }
    case 'building':
      return { id: text.includes('complete') ? 'sfx.building-complete' : 'sfx.hammer', channel: 'sfx', asset: text.includes('complete') ? 'audio/sfx/building-complete' : 'audio/sfx/hammer', priority: 50, tick: event.tick }
    case 'trade':
      return { id: 'sfx.donkey-bell', channel: 'sfx', asset: 'audio/sfx/donkey-bell', priority: 40, tick: event.tick }
    default:
      if (text.includes('complete')) return { id: 'sfx.building-complete', channel: 'sfx', asset: 'audio/sfx/building-complete', priority: 50, tick: event.tick }
      if (text.includes('attack') || text.includes('captured')) return { id: 'voice.under-attack', channel: 'voice', asset: `audio/voice/${locale}/under-attack`, priority: 90, tick: event.tick }
      return null
  }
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
    this.activeByChannel[channel] = this.activeByChannel[channel].filter(h => !h.stopped)
  }

  setLocale(locale: AudioSettings['locale']): void {
    this.settings.locale = locale
  }

  setMuted(muted: boolean): void {
    this.settings.muted = muted
    if (muted) {
      for (const ch of Object.keys(this.activeByChannel) as AudioChannel[]) {
        for (const h of this.activeByChannel[ch]) h.stop()
        this.activeByChannel[ch] = []
      }
    }
  }

  startMusic(civilization: Race, tick = 0): AudioPlaybackHandle | null {
    return this.trigger({ id: `music.${civilization}`, channel: 'music', asset: FACTION_THEMES[civilization] ?? FACTION_THEMES.roman, priority: 10, loop: true, tick })
  }

  startAmbience(biome: 'meadow' | 'coast' | 'mountain', tick = 0): AudioPlaybackHandle | null {
    return this.trigger({ id: `ambience.${biome}`, channel: 'ambience', asset: `audio/ambience/${biome}`, priority: 5, loop: true, tick })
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
    if (this.disposed || this.suspended) return null
    const gain = this.effectiveGain(base.channel)
    if (gain <= 0) return null

    // Cooldown throttling for repeated non-looping SFX.
    if (base.channel === 'sfx') {
      const prev = this.lastPlayedTick.get(base.id)
      if (prev !== undefined && base.tick - prev < this.settings.cooldownTicks) return null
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
    for (const ch of Object.keys(this.activeByChannel) as AudioChannel[]) {
      this.prune(ch)
      for (const h of this.activeByChannel[ch]) h.suspend()
    }
  }

  resume(): void {
    if (this.disposed || !this.suspended) return
    this.suspended = false
    for (const ch of Object.keys(this.activeByChannel) as AudioChannel[]) {
      this.prune(ch)
      for (const h of this.activeByChannel[ch]) h.resume()
    }
  }

  dispose(): void {
    if (this.disposed) return
    for (const ch of Object.keys(this.activeByChannel) as AudioChannel[]) {
      for (const h of this.activeByChannel[ch]) h.stop()
      this.activeByChannel[ch] = []
    }
    this.backend.dispose?.()
    this.disposed = true
  }
}
