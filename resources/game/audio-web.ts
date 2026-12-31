import type { Race } from './engine/faction-names'
import type { AudioBackend, AudioCue, AudioPlaybackHandle } from './audio-scheduler'
import { t } from './i18n'
import { playVoicePackCue, stopActiveVoiceLine } from './voice-pack'

interface ToneLayer {
  freq: number
  endFreq?: number
  type: OscillatorType
  delay?: number
  duration: number
  gain: number
  attack?: number
}

interface NoiseLayer {
  filterType: BiquadFilterType
  frequency: number
  q?: number
  delay?: number
  duration: number
  gain: number
}

interface FoleyRecipe {
  tones?: readonly ToneLayer[]
  noise?: readonly NoiseLayer[]
}

/** Minimal emergency tone stingers used only if decoded 1998 MP3/WAV audio is unavailable offline. */
const FOLEY_RECIPES: Record<string, FoleyRecipe> = {
  'voice.preview': {
    tones: [
      { freq: 493.88, type: 'triangle', duration: 0.2, gain: 0.16 },
      { freq: 659.25, type: 'triangle', delay: 0.12, duration: 0.28, gain: 0.17 },
    ],
  },
  'voice.objective': {
    tones: [
      { freq: 587.33, type: 'triangle', duration: 0.18, gain: 0.16 },
      { freq: 783.99, type: 'triangle', delay: 0.1, duration: 0.28, gain: 0.17 },
    ],
  },
  'voice.diplomacy': {
    tones: [
      { freq: 392, type: 'sine', duration: 0.18, gain: 0.14 },
      { freq: 493.88, type: 'sine', delay: 0.09, duration: 0.24, gain: 0.15 },
    ],
  },
  'voice.victory': {
    tones: [
      { freq: 523.25, type: 'triangle', duration: 0.24, gain: 0.18 },
      { freq: 659.25, type: 'triangle', delay: 0.14, duration: 0.24, gain: 0.18 },
      { freq: 783.99, type: 'triangle', delay: 0.28, duration: 0.28, gain: 0.2 },
      { freq: 1046.5, type: 'sine', delay: 0.42, duration: 0.65, gain: 0.22 },
    ],
  },
  'voice.defeat': {
    tones: [
      { freq: 349.23, type: 'triangle', duration: 0.26, gain: 0.18 },
      { freq: 311.13, type: 'triangle', delay: 0.18, duration: 0.28, gain: 0.18 },
      { freq: 261.63, endFreq: 196, type: 'sine', delay: 0.36, duration: 0.56, gain: 0.2 },
    ],
  },
  'voice.under-attack': {
    tones: [
      { freq: 349.23, endFreq: 311.13, type: 'sawtooth', duration: 0.2, gain: 0.12 },
      { freq: 261.63, type: 'triangle', delay: 0.04, duration: 0.26, gain: 0.16 },
      { freq: 392, endFreq: 349.23, type: 'sawtooth', delay: 0.16, duration: 0.22, gain: 0.11 },
    ],
  },
}

/** Canonical 1998/1999 Settlers III Ultimate Collection orchestrated soundtrack tracks per faction. */
export const OFFICIAL_MUSIC_TRACKS: Record<Race | 'battle' | 'title', readonly string[]> = {
  roman: ['/audio/music/roman-1.mp3', '/audio/music/roman-2.mp3', '/audio/music/roman-3.mp3'],
  egyptian: ['/audio/music/egyptian-1.mp3', '/audio/music/egyptian-2.mp3', '/audio/music/egyptian-3.mp3'],
  asian: ['/audio/music/asian-1.mp3', '/audio/music/asian-2.mp3', '/audio/music/asian-3.mp3'],
  amazon: ['/audio/music/amazon-1.mp3', '/audio/music/amazon-2.mp3', '/audio/music/amazon-3.mp3'],
  battle: ['/audio/music/roman-3.mp3', '/audio/music/egyptian-3.mp3', '/audio/music/asian-3.mp3', '/audio/music/amazon-3.mp3'],
  title: ['/audio/music/title-1.mp3'],
}

/** Modal plucked-instrument background scales per civilization (Hz) — emergency offline fallback. */
export const FACTION_SCALES: Record<Race, readonly number[]> = {
  // Roman: warm pastoral D Dorian / Lydian lute motif
  roman: [293.66, 329.63, 369.99, 440.0, 493.88, 440.0, 369.99, 329.63],
  // Egyptian: Phrygian dominant desert oud motif
  egyptian: [293.66, 311.13, 369.99, 392.0, 440.0, 466.16, 440.0, 369.99],
  // Asian: Yo pentatonic koto/flute motif
  asian: [293.66, 329.63, 392.0, 440.0, 493.88, 587.33, 493.88, 440.0],
  // Amazon: Aeolian forest harp motif
  amazon: [329.63, 392.0, 440.0, 493.88, 587.33, 493.88, 440.0, 392.0],
}

// All 101 unique audible original 1998 Settlers III sound groups (190 total recordings
// including every multi-variant alternative) extracted from Siedler3_00.dat.
export const DEMO_WAV_MAP: Record<string, string> = {
  'sfx.wood-chop': 'wood',
  'sfx.tree-fall': 'fallingTree',
  'sfx.forester': 'forester',
  'sfx.hammer': 'build',
  'sfx.hammer-double': 'build',
  'sfx.site-levelled': 'build',
  'sfx.building-complete': 'buildingComplete',
  'sfx.monument-fanfare': 'spellFanfare',
  'sfx.dig': 'dig',
  'sfx.stone-chop': 'stone',
  'sfx.saw': 'sawmill',
  'sfx.anvil-clang': 'smith',
  'sfx.smith-weapon': 'smithWeapon',
  'sfx.iron-smelter': 'ironSmelter',
  'sfx.melter': 'melter',
  'sfx.charcoal-burner': 'charcoalBurner',
  'sfx.mill': 'mill',
  'sfx.bakery': 'bakery',
  'sfx.waterworks': 'waterworks',
  'sfx.winery': 'winery',
  'sfx.miner': 'miner',
  'sfx.mine-cart': 'mineCart',
  'sfx.pigs': 'pigs',
  'sfx.pasture': 'pasture',
  'sfx.butcher': 'butcher',
  'sfx.fisherman': 'fisherman',
  'sfx.fisherman-cast': 'fishermanCast',
  'sfx.fisherman-catch': 'fishermanCatch',
  'sfx.farmer-sow': 'farmerSow',
  'sfx.farmer-harvest': 'farmerHarvest',
  'sfx.farmer-action': 'farmerAction',
  'sfx.pioneer-border': 'pioneerBorder',
  'sfx.geologist': 'geologist',
  'sfx.healer': 'healer',
  'sfx.donkey-bell': 'donkey',
  'sfx.bee-buzz': 'bees',
  'sfx.ship-launch': 'shipLaunch',
  'sfx.ship-sail': 'shipSail',
  // Group 92 in Siedler3_00.dat is byte-identical to charcoalBurner; use authentic collapsing timber/impact instead.
  'sfx.ship-sink': 'burningCollapse',
  'sfx.harbor-bell': 'harbor',
  'sfx.tower-horn': 'towerHorn',
  'sfx.thief-steal': 'thiefSteal',
  'sfx.shield-block': 'shieldBlock',
  'sfx.fire-burn': 'fireBurn',
  'sfx.burning-collapse': 'burningCollapse',
  'sfx.building-destroyed': 'burningCollapse',
  'sfx.combat-clash': 'swordsmanStrike',
  'sfx.combat-impact': 'combatImpact',
  'sfx.weapon-spear': 'pikemanThrust',
  'sfx.arrow-shot': 'bowShot',
  'sfx.weapon-egyptian-bow': 'egyptianBowShot',
  'sfx.arrow-flight': 'arrow',
  'sfx.death-standard': 'combat',
  'sfx.death-amazon': 'amazonDeath',
  'sfx.catapult': 'catapult',
  'sfx.catapult-load': 'catapultLoad',
  'sfx.cannon-shot': 'cannonShot',
  'sfx.cannon-impact': 'cannonImpact',
  'sfx.war-gong': 'amazonGong',
  'sfx.earth-rumble': 'earthRumble',
  'sfx.siege-impact': 'siege',
  'sfx.wildlife': 'wildlife',
  'sfx.forest-birds': 'birds',
  // Group 106 in Siedler3_00.dat is byte-identical to the raid/under-attack siren (109); use a crisp UI reject cue instead.
  'sfx.tool-missing': 'uiReject',
  'sfx.demolish': 'demolish',
  'sfx.divine-intervention': 'divine',
  'sfx.temple-chant': 'templeChant',
  'sfx.spell-bless': 'spellBless',
  'sfx.spell-freeze': 'spellFreeze',
  'sfx.spell-curse': 'spellCurse',
  'sfx.spell-chime': 'spellChime',
  'sfx.spell-resonance': 'spellResonance',
  'sfx.spell-transform': 'spellTransform',
  'sfx.magic-eye': 'magicEye',
  'sfx.recruit': 'towerHorn',
  // Group 90 v0 in Siedler3_00.dat is byte-identical to earthRumble; use the authentic brass fanfare instead.
  'sfx.promotion': 'spellFanfare',
  'sfx.ui-click': 'click',
  'sfx.ui-confirm': 'uiConfirm',
  'sfx.ui-tab': 'uiTab',
  'sfx.ui-panel': 'uiPanel',
  'sfx.ui-menu-open': 'uiMenuOpen',
  'sfx.ui-menu-close': 'uiMenuClose',
  'sfx.ui-select': 'uiToggle',
  'sfx.ui-toggle': 'uiToggle',
  'sfx.ui-adjust-up': 'uiAdjustUp',
  'sfx.ui-adjust-down': 'uiAdjustDown',
  'sfx.ui-scroll': 'uiScroll',
  'sfx.ui-scroll-stop': 'uiScrollStop',
  'sfx.ui-pip': 'uiPip',
  'sfx.ui-place': 'uiPlace',
  'sfx.ui-order': 'objective',
  'sfx.ui-rally': 'towerHorn',
  'sfx.ui-flare': 'alertEvent',
  'sfx.ui-milestone': 'victory',
  'sfx.ui-ready': 'alertEvent',
  'sfx.ui-reject': 'uiReject',
  'sfx.ui-work-area': 'workAreaMoved',
  'voice.under-attack': 'alertAttack',
  'voice.raid': 'raid',
  'voice.objective': 'alertEvent',
  'voice.diplomacy': 'diplomacy',
  'voice.victory': 'victory',
  'voice.defeat': 'defeat',
  'ambience.meadow': 'birds',
  'ambience.forest': 'forest',
  'ambience.coast': 'river',
  'ambience.sea': 'sea',
  'ambience.desert': 'desert',
  'ambience.mountain': 'mountain',
  'ambience.swamp': 'swamp',
  'weather.rain': 'rain',
}

// Per-cue playback rate offsets (only slight cadence accents where one original sample plays twice).
const WAV_RATE_MAP: Record<string, number> = {
  'sfx.hammer-double': 1.04,
}

// Full Gold sound mapping (identical to DEMO_WAV_MAP now that all 54 original groups ship directly).
export const GOLD_WAV_MAP: Record<string, string> = {
  ...DEMO_WAV_MAP,
}

export interface CustomMusicTrack {
  id: string
  mime: string
  bytes: ArrayBuffer
}

interface WebAudioBackend extends AudioBackend {
  prepare: () => Promise<void>
  prewarm?: () => void
  setSpokenAlerts: (enabled: boolean) => void
  setCustomSounds?: (wavs: Record<string, ArrayBuffer> | null) => Promise<void>
  setCustomMusic?: (tracks: Partial<Record<Race, CustomMusicTrack[]>> | null) => Promise<void>
}

/**
 * Selects a variant index from `[0, count)` avoiding back-to-back repeats when `count > 1`,
 * matching the original 1998 Blue Byte multi-sample sound bank behavior.
 */
export function selectVariantIndex(count: number, lastIndex: number | undefined, rng: () => number = Math.random): number {
  if (count <= 1) return 0
  if (lastIndex === undefined || lastIndex < 0 || lastIndex >= count) {
    return Math.floor(rng() * count) % count
  }
  const pick = Math.floor(rng() * (count - 1)) % (count - 1)
  return pick >= lastIndex ? pick + 1 : pick
}

/** Resolves the base sound group key for a manifest entry (folding `birds2` into `birds`). */
export function baseSoundKeyFor(entryKey: string): string {
  const splitAt = entryKey.indexOf('__v')
  const base = splitAt >= 0 ? entryKey.slice(0, splitAt) : entryKey
  return base === 'birds2' ? 'birds' : base
}

export function createWebAudioBackend(): WebAudioBackend {
  let context: AudioContext | null = null
  let masterBus: AudioNode | null = null
  let breezeBuffer: AudioBuffer | null = null
  let noiseBuffer: AudioBuffer | null = null
  let rainBuffer: AudioBuffer | null = null
  const buffers = new Map<string, AudioBuffer>()
  const variantBuffers = new Map<string, AudioBuffer[]>()
  const lastVariantIndex = new Map<string, number>()
  const prefetchedWavs = new Map<string, ArrayBuffer>()
  let prefetchPromise: Promise<void> | undefined
  const customBuffers = new Map<string, AudioBuffer>()
  const customMusic = new Map<Race, AudioBuffer[]>()
  let pendingCustomWavs: Record<string, ArrayBuffer> | null = null
  let pendingCustomMusic: Partial<Record<Race, CustomMusicTrack[]>> | null = null
  const active = new Set<AudioPlaybackHandle>()
  const lifetime = new AbortController()
  let loading: Promise<void> | undefined
  let disposed = false, suspended = false, spoken = false

  function ensureMasterBus(ctx: AudioContext): AudioNode {
    if (masterBus) return masterBus
    try {
      const bus = ctx.createGain()
      bus.gain.value = 1
      let tail: AudioNode = bus
      if (typeof ctx.createBiquadFilter === 'function') {
        const warmth = ctx.createBiquadFilter()
        warmth.type = 'lowpass'
        warmth.frequency.value = 10500
        warmth.Q.value = 0.5
        tail.connect(warmth)
        tail = warmth
      }
      if (typeof ctx.createDynamicsCompressor === 'function') {
        const comp = ctx.createDynamicsCompressor()
        comp.threshold.value = -14
        comp.knee.value = 18
        comp.ratio.value = 4
        comp.attack.value = 0.004
        comp.release.value = 0.18
        tail.connect(comp)
        tail = comp
      }
      tail.connect(ctx.destination)
      masterBus = bus
      return bus
    }
    catch {
      return ctx.destination
    }
  }

  function ensureNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (noiseBuffer) return noiseBuffer
    const len = Math.max(1024, Math.floor(ctx.sampleRate * 0.6))
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const ch = buf.getChannelData(0)
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1
    noiseBuffer = buf
    return buf
  }

  function ensureRainBuffer(ctx: AudioContext): AudioBuffer {
    if (rainBuffer) return rainBuffer
    const len = Math.max(4096, Math.floor(ctx.sampleRate * 3))
    const buf = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c)
      let b0 = 0, b1 = 0, b2 = 0
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1
        b0 = 0.997 * b0 + white * 0.029
        b1 = 0.985 * b1 + white * 0.032
        b2 = 0.950 * b2 + white * 0.048
        const droplet = Math.random() < 0.0018 ? (Math.random() * 0.45) : 0
        ch[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.04 + droplet) * 1.15))
      }
    }
    rainBuffer = buf
    return buf
  }

  async function fetchSampleBytes(): Promise<void> {
    if (typeof fetch !== 'function') return
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([lifetime.signal, AbortSignal.timeout(15000)])
      : lifetime.signal
    try {
      const response = await fetch('/assets/settlers-original/sounds.json', { cache: 'force-cache', signal })
      if (!response.ok) return
      const files = await response.json() as Record<string, string>
      const wantedBases = new Set(Object.values(DEMO_WAV_MAP))
      const keysToFetch = Object.keys(files).filter(entryKey => wantedBases.has(baseSoundKeyFor(entryKey)))
      // Also prefetch the 2 high-sample-rate (44.1 kHz) Amazon War Gong recordings extracted from Siedler3_01.dat.
      const extraMp3Keys = ['amazonGong', 'amazonGong__v1']
      await Promise.allSettled([
        ...keysToFetch.map(async key => {
          if (files[key] !== key + '.wav' || prefetchedWavs.has(key)) return
          // Prefer compact compressed MP3 delivery copy, falling back to canonical PCM WAV.
          for (const url of [`/audio/sfx/${key}.mp3`, `/assets/settlers-original/${files[key]}`]) {
            try {
              const res = await fetch(url, { cache: 'force-cache', signal })
              if (!res.ok) continue
              const bytes = await res.arrayBuffer()
              if (!disposed) prefetchedWavs.set(key, bytes)
              return
            }
            catch { /* fall through to canonical WAV */ }
          }
        }),
        ...extraMp3Keys.map(async key => {
          if (prefetchedWavs.has(key)) return
          try {
            const res = await fetch(`/audio/sfx/${key}.mp3`, { cache: 'force-cache', signal })
            if (!res.ok) return
            const bytes = await res.arrayBuffer()
            if (!disposed) prefetchedWavs.set(key, bytes)
          }
          catch { /* Ignore offline/missing secondary bank clip. */ }
        }),
      ])
    }
    catch { /* Ignore offline/missing samples. */ }
  }

  async function loadSamples(ctx: AudioContext): Promise<void> {
    try {
      await (prefetchPromise ??= fetchSampleBytes())
      if (disposed || prefetchedWavs.size === 0) return
      const entries = [...prefetchedWavs.entries()]
      await Promise.allSettled(entries.map(async ([key, bytes]) => {
        if (buffers.has(key)) return
        const buffer = await ctx.decodeAudioData(bytes.slice(0))
        if (!disposed) {
          buffers.set(key, buffer)
          const base = baseSoundKeyFor(key)
          let list = variantBuffers.get(base)
          if (!list) { list = []; variantBuffers.set(base, list) }
          list.push(buffer)
          prefetchedWavs.delete(key)
        }
      }))
    }
    catch { /* Missing samples use the multi-layered procedural foley generators. */ }
  }

  function pickBuffer(cueId: string, mappedKey: string): AudioBuffer | undefined {
    const custom = customBuffers.get(mappedKey)
    if (custom) return custom
    const base = DEMO_WAV_MAP[cueId] ?? mappedKey
    if (!base) return undefined
    const pool = variantBuffers.get(base)
    if (pool && pool.length > 1) {
      const idx = selectVariantIndex(pool.length, lastVariantIndex.get(base))
      lastVariantIndex.set(base, idx)
      return pool[idx]
    }
    return buffers.get(base)
  }

  function play(cue: AudioCue): AudioPlaybackHandle {
    const cleanup: Array<() => void> = []
    const ctx = context
    const silentOneShot = !ctx && !cue.loop
    const handle: AudioPlaybackHandle = {
      cue, stopped: disposed || silentOneShot, suspended,
      stop() {
        if (handle.stopped) return
        handle.stopped = true
        active.delete(handle)
        for (const release of cleanup.splice(0)) release()
      },
      suspend() { handle.suspended = true },
      resume() { handle.suspended = false },
    }
    if (disposed || silentOneShot) return handle
    active.add(handle)
    if (!ctx) return handle

    const output = ctx.createGain()
    const targetBus = ensureMasterBus(ctx)
    const now0 = ctx.currentTime
    // Smooth fade-in on looping channels eliminates click pops on biome/music changes;
    // one-shot spatial SFX apply gentle physical distance attenuation (1.0 near -> 0.38 far).
    const distScale = !cue.loop && cue.channel === 'sfx' && cue.distance && cue.distance > 0
      ? Math.max(0.32, 1 - Math.min(1, cue.distance) * 0.62)
      : 1
    if (cue.loop) {
      output.gain.setValueAtTime(0.0001, now0)
      output.gain.linearRampToValueAtTime(Math.max(0.0001, cue.gain), now0 + 0.65)
    }
    else {
      output.gain.setValueAtTime(cue.gain * distScale, now0)
    }

    // Subtle acoustic low-pass attenuation for distant off-screen spatial SFX
    let sourceOut: AudioNode = output
    let lpf: BiquadFilterNode | null = null
    if (cue.channel === 'sfx' && cue.distance !== undefined && cue.distance > 0.25 && typeof ctx.createBiquadFilter === 'function') {
      try {
        lpf = ctx.createBiquadFilter()
        lpf.type = 'lowpass'
        const d = Math.max(0.25, Math.min(1, cue.distance))
        lpf.frequency.setValueAtTime(Math.max(950, 14500 * (1 - d * 0.82)), now0)
        lpf.Q.setValueAtTime(0.65, now0)
        output.connect(lpf)
        sourceOut = lpf
      }
      catch {
        lpf = null
        sourceOut = output
      }
    }

    let panner: StereoPannerNode | null = null
    if ((cue.loop || (cue.pan && Math.abs(cue.pan) > 0.02)) && typeof ctx.createStereoPanner === 'function') {
      try {
        panner = ctx.createStereoPanner()
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, cue.pan ?? 0)), now0)
        sourceOut.connect(panner)
        panner.connect(targetBus)
      }
      catch {
        panner = null
        sourceOut.connect(targetBus)
      }
    }
    else {
      sourceOut.connect(targetBus)
    }

    handle.setGain = gain => {
      try { output.gain.setTargetAtTime(Math.max(0.0001, gain), ctx.currentTime, 0.04) }
      catch { output.gain.value = gain }
    }
    handle.setPan = pan => {
      if (!panner) return
      const clamped = Math.max(-1, Math.min(1, pan))
      try { panner.pan.setTargetAtTime(clamped, ctx.currentTime, 0.08) }
      catch { panner.pan.value = clamped }
    }
    handle.fadeOut = seconds => {
      if (handle.stopped) return
      handle.stopped = true
      active.delete(handle)
      const dur = Math.max(0.08, seconds)
      try {
        const tNow = ctx.currentTime
        output.gain.cancelScheduledValues(tNow)
        output.gain.setValueAtTime(Math.max(0.0001, output.gain.value), tNow)
        output.gain.exponentialRampToValueAtTime(0.0001, tNow + dur)
      }
      catch { /* Fallback to immediate release below */ }
      const timer = setTimeout(() => {
        for (const release of cleanup.splice(0)) release()
      }, Math.ceil(dur * 1000) + 40)
      cleanup.push(() => clearTimeout(timer))
    }
    cleanup.push(() => {
      output.disconnect()
      if (lpf) lpf.disconnect()
      if (panner) panner.disconnect()
    })

    // Each handle owns all of its currently sounding notes. Stopping a
    // loop also cuts its tails, even when the next note is already queued.
    const sources = new Map<AudioScheduledSourceNode, AudioNode[]>()
    cleanup.push(() => {
      for (const [source, chain] of sources) {
        source.onended = null
        try { source.stop() }
        catch { /* Already stopped or ended. */ }
        source.disconnect()
        for (const node of chain) node.disconnect()
      }
      sources.clear()
    })

    const start = (source: AudioScheduledSourceNode, level: GainNode, duration?: number, delay = 0, extraNodes: AudioNode[] = []) => {
      let last: AudioNode = source
      for (const n of extraNodes) {
        last.connect(n)
        last = n
      }
      last.connect(level)
      level.connect(output)
      const chain = [...extraNodes, level]
      sources.set(source, chain)
      source.onended = () => {
        sources.delete(source)
        source.disconnect()
        for (const n of chain) n.disconnect()
        if (!cue.loop && sources.size === 0) handle.stop()
      }
      const begin = ctx.currentTime + Math.max(0, delay)
      source.start(begin)
      if (duration) source.stop(begin + duration)
    }

    const repeat = (fn: () => void, interval: number) => {
      fn()
      const timer = setInterval(() => {
        if (!handle.stopped && !handle.suspended && ctx.state === 'running') fn()
      }, interval)
      cleanup.push(() => clearInterval(timer))
    }

    const sample = (buffer: AudioBuffer, volume: number, loop = false, pitchJitter = false, baseRate = 1, delay = 0) => {
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = loop
      if (pitchJitter && !loop) {
        source.playbackRate.value = baseRate * (0.94 + Math.random() * 0.12)
      }
      else if (baseRate !== 1) {
        source.playbackRate.value = baseRate
      }
      const level = ctx.createGain()
      level.gain.value = pitchJitter ? volume * (0.92 + Math.random() * 0.14) : volume
      start(source, level, undefined, delay)
    }

    const playRecipe = (recipe: FoleyRecipe) => {
      const baseTime = ctx.currentTime
      if (recipe.tones) {
        for (const layer of recipe.tones) {
          const osc = ctx.createOscillator()
          osc.type = layer.type
          const d = layer.delay ?? 0
          const startAt = baseTime + d
          const jitter = cue.channel === 'sfx' ? (0.985 + Math.random() * 0.03) : 1
          osc.frequency.setValueAtTime(layer.freq * jitter, startAt)
          if (layer.endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, layer.endFreq * jitter), startAt + layer.duration)
          const level = ctx.createGain()
          const attack = Math.min(layer.attack ?? 0.008, layer.duration * 0.35)
          level.gain.setValueAtTime(0.0001, startAt)
          level.gain.linearRampToValueAtTime(layer.gain, startAt + attack)
          level.gain.exponentialRampToValueAtTime(0.0001, startAt + layer.duration)
          start(osc, level, layer.duration + 0.03, d)
        }
      }
      if (recipe.noise) {
        const nb = ensureNoiseBuffer(ctx)
        for (const nLayer of recipe.noise) {
          const src = ctx.createBufferSource()
          src.buffer = nb
          const d = nLayer.delay ?? 0
          const startAt = baseTime + d
          const extras: AudioNode[] = []
          if (typeof ctx.createBiquadFilter === 'function') {
            const filter = ctx.createBiquadFilter()
            filter.type = nLayer.filterType
            filter.frequency.setValueAtTime(nLayer.frequency, startAt)
            if (nLayer.q) filter.Q.setValueAtTime(nLayer.q, startAt)
            extras.push(filter)
          }
          const level = ctx.createGain()
          level.gain.setValueAtTime(0.0001, startAt)
          level.gain.linearRampToValueAtTime(nLayer.gain, startAt + 0.006)
          level.gain.exponentialRampToValueAtTime(0.0001, startAt + nLayer.duration)
          start(src, level, nLayer.duration + 0.02, d, extras)
        }
      }
    }

    if (cue.channel === 'music') {
      const battleMode = cue.id.startsWith('music.battle.')
      const titleMode = cue.id === 'music.title'
      const race = ((battleMode ? cue.id.slice('music.battle.'.length) : cue.id.slice(6)) as Race) || 'roman'
      const raceTracks = !battleMode && !titleMode ? customMusic.get(race) : undefined
      if (raceTracks?.length) {
        let trackIdx = 0
        const playNextTrack = () => {
          if (handle.stopped || disposed || !raceTracks.length) return
          const buf = raceTracks[trackIdx % raceTracks.length]!
          trackIdx++
          const source = ctx.createBufferSource()
          source.buffer = buf
          const level = ctx.createGain()
          level.gain.value = 0.72
          source.connect(level)
          level.connect(output)
          sources.set(source, [level])
          source.onended = () => {
            sources.delete(source)
            source.disconnect()
            level.disconnect()
            if (!handle.stopped && !disposed) playNextTrack()
          }
          source.start()
        }
        playNextTrack()
        return handle
      }

      const startSynthMusic = () => {
        if (handle.stopped || disposed) return
        const scale = FACTION_SCALES[race] ?? FACTION_SCALES.roman
        const phrases: Record<Race, readonly number[]> = {
          roman: [0, 2, 4, 3, 2, 4, 5, 4, 3, 2, 1, 2, 0, 4, 2, 1],
          egyptian: [0, 1, 2, 4, 5, 4, 2, 1, 0, 2, 3, 2, 1, 0, 4, 1],
          asian: [0, 2, 4, 5, 4, 2, 3, 2, 0, 4, 5, 6, 5, 4, 2, 0],
          amazon: [0, 1, 3, 4, 5, 3, 2, 1, 0, 3, 4, 6, 5, 4, 2, 1],
        }
        const pattern = phrases[race] ?? phrases.roman
        let step = 0
        const note = (frequency: number, bass: boolean, harmonic = false, when = ctx.currentTime) => {
          const osc = ctx.createOscillator()
          osc.type = bass ? 'sine' : harmonic ? 'sine' : 'triangle'
          osc.frequency.value = frequency
          const level = ctx.createGain()
          const peak = bass ? 0.044 : harmonic ? 0.025 : 0.064
          const attack = bass ? 0.1 : 0.028
          const decay = bass ? 1.65 : harmonic ? 1.15 : 0.82
          level.gain.setValueAtTime(0.0001, when)
          level.gain.linearRampToValueAtTime(peak, when + attack)
          level.gain.exponentialRampToValueAtTime(0.0001, when + decay)
          start(osc, level, decay + 0.04, Math.max(0, when - ctx.currentTime))
        }
        const drum = (accent: boolean, when = ctx.currentTime) => {
          const osc = ctx.createOscillator()
          osc.type = 'triangle'
          const level = ctx.createGain()
          osc.frequency.setValueAtTime(accent ? 124 : 96, when)
          osc.frequency.exponentialRampToValueAtTime(42, when + 0.2)
          level.gain.setValueAtTime(0.0001, when)
          level.gain.linearRampToValueAtTime(accent ? 0.095 : 0.06, when + 0.012)
          level.gain.exponentialRampToValueAtTime(0.0001, when + 0.24)
          start(osc, level, 0.26, Math.max(0, when - ctx.currentTime))
        }
        const beatSec = battleMode ? 0.5 : 0.86
        let nextBeatAt = ctx.currentTime
        const scheduleLookahead = () => {
          const horizon = ctx.currentTime + 0.18
          if (nextBeatAt < ctx.currentTime - beatSec) nextBeatAt = ctx.currentTime
          while (nextBeatAt <= horizon) {
            const degree = pattern[step % pattern.length]! % scale.length
            note(scale[degree]!, false, false, nextBeatAt)
            if (battleMode && step % 2 === 0) drum(step % 4 === 0, nextBeatAt)
            if (step % 4 === 0) note(scale[0]! / 2, true, false, nextBeatAt)
            else if (step % 4 === 2) note(scale[(degree + 2) % scale.length]! * 0.5, false, true, nextBeatAt)
            step++
            nextBeatAt += beatSec
          }
        }
        repeat(scheduleLookahead, 120)
      }

      // Stream genuine 1998/1999 CD-Audio faction soundtrack on demand via HTMLAudioElement
      // (zero PCM decode spike, works offline in desktop .app and streamed over HTTP/2 on web).
      const officialRaceTracks = OFFICIAL_MUSIC_TRACKS[race] ?? OFFICIAL_MUSIC_TRACKS.roman
      const trackUrls = titleMode
        ? OFFICIAL_MUSIC_TRACKS.title
        : battleMode
          ? [officialRaceTracks[2] ?? officialRaceTracks[0]!, ...officialRaceTracks]
          : officialRaceTracks
      if (typeof Audio !== 'undefined' && trackUrls.length > 0) {
        let trackIdx = 0
        let consecutiveErrors = 0
        let musicEl: HTMLAudioElement | null = null
        let musicGain = Math.max(0, Math.min(1, cue.gain * 0.72))
        let fadeTimer: ReturnType<typeof setInterval> | null = null

        const releaseEl = () => {
          if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null }
          if (!musicEl) return
          musicEl.onended = null
          musicEl.onerror = null
          try { musicEl.pause() }
          catch { /* ignore */ }
          try { musicEl.removeAttribute('src'); musicEl.load() }
          catch { /* ignore */ }
          musicEl = null
        }

        cleanup.push(releaseEl)
        const baseSetGain = handle.setGain
        handle.setGain = (gain: number) => {
          musicGain = Math.max(0, Math.min(1, gain * 0.72))
          if (musicEl) {
            try { musicEl.volume = musicGain }
            catch { /* ignore */ }
          }
          baseSetGain?.(gain)
        }
        const baseSuspend = handle.suspend
        handle.suspend = () => {
          baseSuspend()
          if (musicEl) {
            try { musicEl.pause() }
            catch { /* ignore */ }
          }
        }
        const baseResume = handle.resume
        handle.resume = () => {
          baseResume()
          if (musicEl && !handle.stopped && !disposed) {
            void musicEl.play().catch(() => {})
          }
        }
        const baseFadeOut = handle.fadeOut
        handle.fadeOut = (seconds: number) => {
          if (!musicEl) { baseFadeOut?.(seconds); return }
          if (handle.stopped) return
          handle.stopped = true
          active.delete(handle)
          const el = musicEl
          const startVol = el.volume
          const steps = Math.max(4, Math.round(Math.max(0.1, seconds) * 20))
          let i = 0
          if (fadeTimer) clearInterval(fadeTimer)
          fadeTimer = setInterval(() => {
            i++
            if (i >= steps) {
              for (const release of cleanup.splice(0)) release()
            }
            else {
              try { el.volume = Math.max(0, startVol * (1 - i / steps)) }
              catch { /* ignore */ }
            }
          }, Math.max(20, Math.round((Math.max(0.1, seconds) * 1000) / steps)))
        }

        const playStreamIndex = () => {
          if (handle.stopped || disposed) return
          releaseEl()
          const url = trackUrls[trackIdx % trackUrls.length]!
          trackIdx++
          try {
            const el = new Audio(url)
            el.preload = 'auto'
            el.volume = musicGain
            musicEl = el
            el.onended = () => {
              consecutiveErrors = 0
              if (!handle.stopped && !disposed && !handle.suspended) playStreamIndex()
            }
            el.onerror = () => {
              consecutiveErrors++
              if (handle.stopped || disposed) return
              if (consecutiveErrors < trackUrls.length) {
                playStreamIndex()
              }
              else {
                releaseEl()
                startSynthMusic()
              }
            }
            const p = el.play()
            if (p && typeof p.catch === 'function') {
              p.catch(() => {
                if (handle.stopped || disposed) return
                consecutiveErrors++
                if (consecutiveErrors < trackUrls.length) playStreamIndex()
                else { releaseEl(); startSynthMusic() }
              })
            }
          }
          catch {
            releaseEl()
            startSynthMusic()
          }
        }
        playStreamIndex()
        return handle
      }

      startSynthMusic()
      return handle
    }

    const assetCueId = cue.asset.startsWith('audio/sfx/') ? 'sfx.' + cue.asset.slice(10) : cue.id
    const mappedKey = GOLD_WAV_MAP[cue.id] ?? DEMO_WAV_MAP[cue.id] ?? GOLD_WAV_MAP[assetCueId] ?? DEMO_WAV_MAP[assetCueId] ?? ''
    const decoded = pickBuffer(cue.id, mappedKey)
    if (cue.channel === 'ambience') {
      if (cue.id === 'weather.rain') {
        if (decoded) {
          sample(decoded, 0.24, true)
          return handle
        }
        const rain = ensureRainBuffer(ctx)
        const src = ctx.createBufferSource()
        src.buffer = rain
        src.loop = true
        const extras: AudioNode[] = []
        if (typeof ctx.createBiquadFilter === 'function') {
          const lp = ctx.createBiquadFilter()
          lp.type = 'lowpass'
          lp.frequency.value = 3400
          extras.push(lp)
        }
        const level = ctx.createGain()
        level.gain.value = 0.22
        start(src, level, undefined, 0, extras)
        // Soft distant thunder roll every ~18s.
        repeat(() => {
          if (Math.random() < 0.45) {
            playRecipe({
              tones: [{ freq: 62, endFreq: 34, type: 'sine', duration: 1.4, gain: 0.08, attack: 0.25 }],
              noise: [{ filterType: 'lowpass', frequency: 240, duration: 1.6, gain: 0.09 }],
            })
          }
        }, 18000)
        return handle
      }
      if (cue.id === 'weather.dusk') {
        // Prefer warm filtered original forest/wildlife bed at dusk rather than harsh sine oscillators.
        const duskBuf = pickBuffer(cue.id, 'forest') ?? pickBuffer(cue.id, 'wildlife')
        if (duskBuf) {
          const src = ctx.createBufferSource()
          src.buffer = duskBuf
          src.loop = true
          const extras: AudioNode[] = []
          if (typeof ctx.createBiquadFilter === 'function') {
            const lp = ctx.createBiquadFilter()
            lp.type = 'lowpass'
            lp.frequency.value = 1800
            extras.push(lp)
          }
          const level = ctx.createGain()
          level.gain.value = 0.09
          start(src, level, undefined, 0, extras)
          return handle
        }
        return handle
      }
      if (cue.id === 'weather.mist') {
        const mistBuf = pickBuffer(cue.id, 'mountain') ?? pickBuffer(cue.id, 'forest')
        if (mistBuf) {
          const src = ctx.createBufferSource()
          src.buffer = mistBuf
          src.loop = true
          const extras: AudioNode[] = []
          if (typeof ctx.createBiquadFilter === 'function') {
            const lp = ctx.createBiquadFilter()
            lp.type = 'lowpass'
            lp.frequency.value = 900
            extras.push(lp)
          }
          const level = ctx.createGain()
          level.gain.value = 0.08
          start(src, level, undefined, 0, extras)
          return handle
        }
        const nb = ensureNoiseBuffer(ctx)
        const src = ctx.createBufferSource()
        src.buffer = nb
        src.loop = true
        const extras: AudioNode[] = []
        if (typeof ctx.createBiquadFilter === 'function') {
          const bp = ctx.createBiquadFilter()
          bp.type = 'bandpass'
          bp.frequency.value = 460
          bp.Q.value = 2.5
          extras.push(bp)
        }
        const level = ctx.createGain()
        level.gain.value = 0.045
        start(src, level, undefined, 0, extras)
        return handle
      }

      if (decoded && (cue.id === 'ambience.coast' || cue.id === 'ambience.sea' || cue.id === 'ambience.forest' || cue.id === 'ambience.desert' || cue.id === 'ambience.mountain' || cue.id === 'ambience.swamp')) {
        sample(decoded, cue.id === 'ambience.coast' || cue.id === 'ambience.sea' ? 0.22 : 0.16, true)
      }
      else {
        if (!breezeBuffer) {
          const breeze = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
          const data = breeze.getChannelData(0)
          let last = 0
          for (let i = 0; i < data.length; i++) {
            last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04
            data[i] = last * 1.8
          }
          breezeBuffer = breeze
        }
        // Gentle open-meadow breeze bed; stereo bird chirps are scheduled cleanly by AudioScheduler.updateBiomeMix().
        sample(breezeBuffer, cue.id === 'ambience.mountain' ? 0.056 : 0.028, true)
      }
      return handle
    }

    const fallback = () => {
      if (handle.stopped || suspended || disposed) { handle.stop(); return }
      if (decoded) {
        const usingCustom = customBuffers.has(mappedKey)
        const rate = usingCustom ? 1 : (WAV_RATE_MAP[cue.id] ?? 1)
        if (cue.id === 'sfx.hammer-double') {
          sample(decoded, 0.68, false, true, rate, 0)
          sample(decoded, 0.58, false, true, rate * 1.08, 0.15)
          return
        }
        if (cue.id === 'sfx.building-complete' || cue.id === 'sfx.site-levelled') {
          sample(decoded, 0.62, false, false, rate, 0)
          return
        }
        const vol = cue.id === 'sfx.hammer' ? 0.72 : cue.id === 'sfx.tree-fall' ? 0.56 : 0.48
        sample(decoded, vol, false, true, rate)
        return
      }
      const recipe = FOLEY_RECIPES[cue.id]
      if (!recipe) { handle.stop(); return }
      playRecipe(recipe)
    }

    // Prefer pre-generated zig-tts voice pack cues when present, falling back cleanly
    // to installed local browser speechSynthesis and then procedural tone stingers.
    if (cue.channel === 'voice' && spoken && cue.locale) {
      const cueKey = `alert.${cue.locale}.${cue.id.slice(6)}`
      void playVoicePackCue(ctx, targetBus, cueKey, cue.gain, () => handle.stop(), lifetime.signal).then(played => {
        if (played || handle.stopped || disposed) return
        if (typeof speechSynthesis !== 'undefined') {
          try {
            const voice = speechSynthesis.getVoices().find(v => v.localService && v.lang.toLowerCase().split(/[-_]/)[0] === cue.locale)
            if (voice && !speechSynthesis.speaking && !speechSynthesis.pending) {
              const line = new SpeechSynthesisUtterance(t('audio.' + cue.id.slice(6), cue.locale!))
              line.voice = voice
              line.lang = voice.lang
              line.volume = cue.gain
              let playing = true
              line.onend = () => { playing = false; handle.stop() }
              line.onerror = () => { playing = false; fallback() }
              speechSynthesis.speak(line)
              const timeout = setTimeout(() => handle.stop(), 10000)
              cleanup.push(() => {
                clearTimeout(timeout)
                line.onend = line.onerror = null
                if (playing) speechSynthesis.cancel()
              })
              return
            }
          }
          catch { /* Fall back to procedural tone stinger below. */ }
        }
        fallback()
      })
      cleanup.push(() => stopActiveVoiceLine())
      handle.suspend = () => handle.stop()
      return handle
    }
    fallback()
    return handle
  }

  async function decodeCustomSounds(ctx: AudioContext, wavs: Record<string, ArrayBuffer> | null): Promise<void> {
    customBuffers.clear()
    if (!wavs || disposed) return
    await Promise.allSettled(Object.entries(wavs).map(async ([key, data]) => {
      try {
        const buffer = await ctx.decodeAudioData(data.slice(0))
        if (!disposed) customBuffers.set(key, buffer)
      }
      catch { /* Skip invalid custom sample */ }
    }))
  }

  async function decodeCustomMusic(ctx: AudioContext, tracks: Partial<Record<Race, CustomMusicTrack[]>> | null): Promise<void> {
    customMusic.clear()
    if (!tracks || disposed) return
    await Promise.allSettled((['roman', 'egyptian', 'asian', 'amazon'] as const).map(async (race) => {
      const list = tracks[race]
      if (!list?.length || disposed) return
      const results = await Promise.allSettled(list.map(track => ctx.decodeAudioData(track.bytes.slice(0))))
      if (disposed) return
      const decodedList: AudioBuffer[] = []
      for (let i = 0; i < results.length; i++) {
        const res = results[i]!
        if (res.status === 'fulfilled') decodedList.push(res.value)
      }
      if (decodedList.length) customMusic.set(race, decodedList)
    }))
  }

  return {
    // Unlock in the button gesture, before awaiting any I/O. Share the
    // context and decoded samples across all channels and repeated toggles.
    async prepare() {
      const AudioCtor = typeof AudioContext !== 'undefined'
        ? AudioContext
        : ('AudioContext' in globalThis ? undefined : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      if (disposed || !AudioCtor) throw new Error('Audio unavailable')
      const created = !context
      const ctx = context ??= new AudioCtor()
      if (created) for (const handle of [...active]) handle.stop()
      ensureMasterBus(ctx)
      if (ctx.state !== 'running') await ctx.resume()
      if (disposed) return
      await (loading ??= loadSamples(ctx))
      if (pendingCustomWavs) await decodeCustomSounds(ctx, pendingCustomWavs)
      if (pendingCustomMusic) await decodeCustomMusic(ctx, pendingCustomMusic)
      if (!suspended && ctx.state !== 'running') throw new Error('Audio interrupted')
    },
    prewarm() {
      if (disposed || prefetchPromise) return
      prefetchPromise = fetchSampleBytes()
    },
    play,
    async setCustomSounds(wavs) {
      pendingCustomWavs = wavs
      if (context && !disposed) await decodeCustomSounds(context, wavs)
    },
    async setCustomMusic(tracks) {
      pendingCustomMusic = tracks
      if (context && !disposed) await decodeCustomMusic(context, tracks)
    },
    setSpokenAlerts(enabled) {
      if (spoken === enabled) return
      spoken = enabled
      for (const handle of active) if (handle.cue.channel === 'voice') handle.stop()
      if (enabled && typeof speechSynthesis !== 'undefined') {
        try { speechSynthesis.getVoices() }
        catch { /* Use tones if system voice enumeration is denied. */ }
      }
    },
    suspend() {
      suspended = true
      if (context) void context.suspend().catch(() => {})
    },
    resume() {
      suspended = false
      // Recover cleanly on Safari / iOS after phone calls or background interruptions.
      if (context && (context.state === 'suspended' || (context.state as string) === 'interrupted')) {
        void context.resume().catch(() => {})
      }
    },
    dispose() {
      disposed = true
      lifetime.abort()
      for (const handle of active) handle.stop()
      buffers.clear()
      variantBuffers.clear()
      lastVariantIndex.clear()
      prefetchedWavs.clear()
      customBuffers.clear()
      customMusic.clear()
      pendingCustomWavs = null
      pendingCustomMusic = null
      breezeBuffer = null
      noiseBuffer = null
      rainBuffer = null
      masterBus = null
      if (context) { void context.close().catch(() => {}); context = null }
    },
  }
}
