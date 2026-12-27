import type { Race } from './engine/faction-names'
import type { AudioBackend, AudioCue, AudioPlaybackHandle } from './audio-scheduler'
import { t } from './i18n'

interface SynthSpec {
  freq: number
  endFreq?: number
  type: OscillatorType
  duration: number
  gain: number
}

const SYNTH_CUES: Record<string, SynthSpec> = {
  'sfx.building-complete': { freq: 523.25, endFreq: 659.25, type: 'triangle', duration: 0.22, gain: 0.22 },
  'sfx.hammer': { freq: 240, endFreq: 160, type: 'square', duration: 0.08, gain: 0.1 },
  'sfx.demolish': { freq: 140, endFreq: 55, type: 'triangle', duration: 0.28, gain: 0.22 },
  'sfx.geologist': { freq: 620, endFreq: 880, type: 'sine', duration: 0.16, gain: 0.12 },
  'sfx.healer': { freq: 523.25, endFreq: 783.99, type: 'sine', duration: 0.24, gain: 0.12 },
  'sfx.recruit': { freq: 392, endFreq: 587.33, type: 'triangle', duration: 0.18, gain: 0.14 },
  'sfx.promotion': { freq: 523.25, endFreq: 1046.5, type: 'triangle', duration: 0.34, gain: 0.18 },
  'sfx.combat-clash': { freq: 340, endFreq: 190, type: 'sawtooth', duration: 0.12, gain: 0.14 },
  'sfx.siege-impact': { freq: 110, endFreq: 48, type: 'triangle', duration: 0.32, gain: 0.28 },
  'sfx.divine-intervention': { freq: 440, endFreq: 880, type: 'sine', duration: 0.45, gain: 0.2 },
  'sfx.ship-launch': { freq: 220, endFreq: 330, type: 'sine', duration: 0.28, gain: 0.18 },
  'sfx.ship-sink': { freq: 180, endFreq: 70, type: 'sawtooth', duration: 0.35, gain: 0.2 },
  'sfx.donkey-bell': { freq: 784, endFreq: 988, type: 'sine', duration: 0.16, gain: 0.12 },
  'sfx.anvil-clang': { freq: 1180, endFreq: 860, type: 'triangle', duration: 0.14, gain: 0.09 },
  'sfx.harbor-bell': { freq: 659.25, endFreq: 587.33, type: 'sine', duration: 0.3, gain: 0.08 },
  'sfx.ui-reject': { freq: 185, endFreq: 155, type: 'triangle', duration: 0.14, gain: 0.15 },
  'voice.preview': { freq: 493.88, endFreq: 659.25, type: 'triangle', duration: 0.4, gain: 0.2 },
  'voice.objective': { freq: 587.33, endFreq: 783.99, type: 'triangle', duration: 0.3, gain: 0.2 },
  'voice.diplomacy': { freq: 392, endFreq: 493.88, type: 'sine', duration: 0.26, gain: 0.18 },
  'voice.victory': { freq: 523.25, endFreq: 1046.5, type: 'triangle', duration: 0.6, gain: 0.25 },
  'voice.defeat': { freq: 293.66, endFreq: 196, type: 'triangle', duration: 0.55, gain: 0.24 },
  'voice.under-attack': { freq: 440, endFreq: 311.13, type: 'sawtooth', duration: 0.25, gain: 0.22 },
}

/** Modal plucked-instrument background scales per civilization (Hz). */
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

// The supplied demo sound bank has ten decoded original samples. These are
// presentation choices, not observed Gold Edition event timings or voice recordings.
export const DEMO_WAV_MAP: Record<string, string> = {
  'sfx.hammer': 'build',
  'sfx.building-complete': 'wood',
  'sfx.combat-clash': 'combat',
  'sfx.siege-impact': 'siege',
  'sfx.ui-reject': 'click',
  'voice.under-attack': 'raid',
  'ambience.meadow': 'birds',
  'ambience.coast': 'river',
  'ambience.desert': 'desert',
  'ambience.mountain': 'mountain',
}

// Additional sound keys unlocked when a player loads their own local Snd/Siedler3_00.dat.
export const GOLD_WAV_MAP: Record<string, string> = {
  ...DEMO_WAV_MAP,
  'sfx.donkey-bell': 'donkey',
  'sfx.demolish': 'demolish',
  'sfx.geologist': 'geologist',
  'sfx.healer': 'healer',
  'sfx.ship-launch': 'shipLaunch',
  'sfx.ship-sink': 'shipSink',
  'sfx.divine-intervention': 'divine',
  'voice.objective': 'objective',
  'voice.diplomacy': 'diplomacy',
  'voice.victory': 'victory',
  'voice.defeat': 'defeat',
}

export interface CustomMusicTrack {
  id: string
  mime: string
  bytes: ArrayBuffer
}

interface WebAudioBackend extends AudioBackend {
  prepare: () => Promise<void>
  setSpokenAlerts: (enabled: boolean) => void
  setCustomSounds?: (wavs: Record<string, ArrayBuffer> | null) => Promise<void>
  setCustomMusic?: (tracks: Partial<Record<Race, CustomMusicTrack[]>> | null) => Promise<void>
}

export function createWebAudioBackend(): WebAudioBackend {
  let context: AudioContext | null = null
  let breezeBuffer: AudioBuffer | null = null
  const buffers = new Map<string, AudioBuffer>()
  const customBuffers = new Map<string, AudioBuffer>()
  const customMusic = new Map<Race, AudioBuffer[]>()
  let pendingCustomWavs: Record<string, ArrayBuffer> | null = null
  let pendingCustomMusic: Partial<Record<Race, CustomMusicTrack[]>> | null = null
  const active = new Set<AudioPlaybackHandle>()
  const lifetime = new AbortController()
  let loading: Promise<void> | undefined
  let disposed = false, suspended = false, spoken = false

  async function loadSamples(ctx: AudioContext): Promise<void> {
    const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(3500)])
    try {
      const response = await fetch('/assets/settlers-original/sounds.json', { signal })
      if (!response.ok) return
      const files = await response.json() as Record<string, string>
      await Promise.allSettled([...new Set(Object.values(DEMO_WAV_MAP))].map(async key => {
        if (files[key] !== key + '.wav') return
        const wav = await fetch('/assets/settlers-original/' + files[key], { signal })
        if (!wav.ok) return
        const buffer = await ctx.decodeAudioData(await wav.arrayBuffer())
        if (!disposed) buffers.set(key, buffer)
      }))
    }
    catch { /* Missing samples use the tone and wind generators. */ }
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
    output.gain.value = cue.gain
    output.connect(ctx.destination)
    handle.setGain = gain => { output.gain.value = gain }
    cleanup.push(() => output.disconnect())

    // Each handle owns all of its currently sounding notes. Stopping a
    // loop also cuts its tails, even when the next note is already queued.
    const sources = new Map<AudioScheduledSourceNode, GainNode>()
    cleanup.push(() => {
      for (const [source, level] of sources) {
        source.onended = null
        try { source.stop() }
        catch { /* Already stopped or ended. */ }
        source.disconnect()
        level.disconnect()
      }
      sources.clear()
    })
    const start = (source: AudioScheduledSourceNode, level: GainNode, duration?: number) => {
      source.connect(level)
      level.connect(output)
      sources.set(source, level)
      source.onended = () => {
        sources.delete(source)
        source.disconnect()
        level.disconnect()
        if (!cue.loop) handle.stop()
      }
      source.start()
      if (duration) source.stop(ctx.currentTime + duration)
    }
    const repeat = (fn: () => void, interval: number) => {
      fn()
      const timer = setInterval(() => {
        if (!handle.stopped && !handle.suspended && ctx.state === 'running') fn()
      }, interval)
      cleanup.push(() => clearInterval(timer))
    }
    const sample = (buffer: AudioBuffer, volume: number, loop = false) => {
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = loop
      const level = ctx.createGain()
      level.gain.value = volume
      start(source, level)
    }

    if (cue.channel === 'music') {
      const battleMode = cue.id.startsWith('music.battle.')
      const race = ((battleMode ? cue.id.slice('music.battle.'.length) : cue.id.slice(6)) as Race) || 'roman'
      const raceTracks = !battleMode ? customMusic.get(race) : undefined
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
          sources.set(source, level)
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
      const scale = FACTION_SCALES[race] ?? FACTION_SCALES.roman
      // Melodic phrase patterns per civilization give each settlement a distinct acoustic mood.
      const phrases: Record<Race, readonly number[]> = {
        roman: [0, 2, 4, 3, 2, 4, 5, 4, 3, 2, 1, 2, 0, 4, 2, 1],
        egyptian: [0, 1, 2, 4, 5, 4, 2, 1, 0, 2, 3, 2, 1, 0, 4, 1],
        asian: [0, 2, 4, 5, 4, 2, 3, 2, 0, 4, 5, 6, 5, 4, 2, 0],
        amazon: [0, 1, 3, 4, 5, 3, 2, 1, 0, 3, 4, 6, 5, 4, 2, 1],
      }
      const pattern = phrases[race] ?? phrases.roman
      let step = 0
      const note = (frequency: number, bass: boolean, harmonic = false) => {
        const osc = ctx.createOscillator()
        osc.type = bass ? 'sine' : harmonic ? 'sine' : 'triangle'
        osc.frequency.value = frequency
        const now = ctx.currentTime, level = ctx.createGain()
        const peak = bass ? 0.044 : harmonic ? 0.026 : 0.068
        const attack = bass ? 0.09 : 0.035
        const decay = bass ? 1.55 : harmonic ? 1.05 : 0.78
        level.gain.setValueAtTime(0.0001, now)
        level.gain.linearRampToValueAtTime(peak, now + attack)
        level.gain.exponentialRampToValueAtTime(0.0001, now + decay)
        start(osc, level, decay + 0.04)
      }
      const drum = () => {
        const osc = ctx.createOscillator()
        osc.type = 'triangle'
        const now = ctx.currentTime, level = ctx.createGain()
        osc.frequency.setValueAtTime(112, now)
        osc.frequency.exponentialRampToValueAtTime(48, now + 0.18)
        level.gain.setValueAtTime(0.0001, now)
        level.gain.linearRampToValueAtTime(0.085, now + 0.015)
        level.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)
        start(osc, level, 0.25)
      }
      repeat(() => {
        const degree = pattern[step % pattern.length]! % scale.length
        note(scale[degree]!, false)
        if (battleMode && step % 2 === 0) drum()
        if (step % 4 === 0) note(scale[0]! / 2, true)
        else if (step % 4 === 2) note(scale[(degree + 2) % scale.length]! * 0.5, false, true)
        step++
      }, battleMode ? 520 : 880)
      return handle
    }

    const mappedKey = GOLD_WAV_MAP[cue.id] ?? DEMO_WAV_MAP[cue.id] ?? ''
    const decoded = customBuffers.get(mappedKey) ?? buffers.get(DEMO_WAV_MAP[cue.id] ?? '')
    if (cue.channel === 'ambience') {
      if (decoded && (cue.id === 'ambience.coast' || cue.id === 'ambience.desert' || cue.id === 'ambience.mountain')) sample(decoded, cue.id === 'ambience.coast' ? 0.22 : 0.16, true)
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
        sample(breezeBuffer, cue.id === 'ambience.mountain' ? 0.056 : 0.03, true)
        if (decoded) repeat(() => sample(decoded, 0.28), 12500)
      }
      return handle
    }

    const fallback = () => {
      if (handle.stopped || suspended || disposed) { handle.stop(); return }
      if (decoded) { sample(decoded, 0.45); return }
      const spec = SYNTH_CUES[cue.id]
      if (!spec) { handle.stop(); return }
      const now = ctx.currentTime
      const osc = ctx.createOscillator(), level = ctx.createGain()
      osc.type = spec.type
      osc.frequency.setValueAtTime(spec.freq, now)
      if (spec.endFreq) osc.frequency.exponentialRampToValueAtTime(spec.endFreq, now + spec.duration)
      level.gain.setValueAtTime(spec.gain, now)
      level.gain.exponentialRampToValueAtTime(0.0001, now + spec.duration)
      start(osc, level, spec.duration + 0.02)
    }

    // Only fixed, translated game messages can reach an installed voice.
    // Never submit chat or scenario text to a speech service.
    if (cue.channel === 'voice' && spoken && cue.locale && typeof speechSynthesis !== 'undefined') {
      try {
        const voice = speechSynthesis.getVoices().find(v => v.localService && v.lang.toLowerCase().split(/[-_]/)[0] === cue.locale)
        if (voice && !speechSynthesis.speaking && !speechSynthesis.pending) {
          const line = new SpeechSynthesisUtterance(t('audio.' + cue.id.slice(6), cue.locale))
          line.voice = voice
          line.lang = voice.lang
          line.volume = cue.gain
          let playing = true
          line.onend = () => { playing = false; handle.stop() }
          line.onerror = () => { playing = false; fallback() }
          speechSynthesis.speak(line)
          // An installed voice may go away while the device is sleeping.
          // Never let a missing end notification block subsequent alerts.
          const timeout = setTimeout(() => handle.stop(), 10000)
          cleanup.push(() => {
            clearTimeout(timeout)
            line.onend = line.onerror = null
            if (playing) speechSynthesis.cancel()
          })
          handle.suspend = () => handle.stop()
          return handle
        }
      }
      catch { /* The browser may disallow speech even with a local voice. */ }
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
    for (const race of ['roman', 'egyptian', 'asian', 'amazon'] as const) {
      const list = tracks[race]
      if (!list?.length) continue
      const decodedList: AudioBuffer[] = []
      for (const track of list) {
        if (disposed) return
        try {
          const buf = await ctx.decodeAudioData(track.bytes.slice(0))
          decodedList.push(buf)
        }
        catch { /* Skip undecodable track */ }
      }
      if (decodedList.length && !disposed) customMusic.set(race, decodedList)
    }
  }

  return {
    // Unlock in the button gesture, before awaiting any I/O. Share the
    // context and decoded samples across all channels and repeated toggles.
    async prepare() {
      if (disposed || typeof AudioContext === 'undefined') throw new Error('Audio unavailable')
      const created = !context
      const ctx = context ??= new AudioContext()
      if (created) for (const handle of [...active]) handle.stop()
      if (ctx.state !== 'running') await ctx.resume()
      if (disposed) return
      await (loading ??= loadSamples(ctx))
      if (pendingCustomWavs) await decodeCustomSounds(ctx, pendingCustomWavs)
      if (pendingCustomMusic) await decodeCustomMusic(ctx, pendingCustomMusic)
      if (!suspended && ctx.state !== 'running') throw new Error('Audio interrupted')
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
      if (context) void context.resume().catch(() => {})
    },
    dispose() {
      disposed = true
      lifetime.abort()
      for (const handle of active) handle.stop()
      buffers.clear()
      customBuffers.clear()
      customMusic.clear()
      pendingCustomWavs = null
      pendingCustomMusic = null
      breezeBuffer = null
      if (context) { void context.close().catch(() => {}); context = null }
    },
  }
}
