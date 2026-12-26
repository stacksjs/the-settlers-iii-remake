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
  'sfx.combat-clash': { freq: 340, endFreq: 190, type: 'sawtooth', duration: 0.12, gain: 0.14 },
  'sfx.siege-impact': { freq: 110, endFreq: 48, type: 'triangle', duration: 0.32, gain: 0.28 },
  'sfx.divine-intervention': { freq: 440, endFreq: 880, type: 'sine', duration: 0.45, gain: 0.2 },
  'sfx.ship-launch': { freq: 220, endFreq: 330, type: 'sine', duration: 0.28, gain: 0.18 },
  'sfx.ship-sink': { freq: 180, endFreq: 70, type: 'sawtooth', duration: 0.35, gain: 0.2 },
  'sfx.donkey-bell': { freq: 784, endFreq: 988, type: 'sine', duration: 0.16, gain: 0.12 },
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

interface WebAudioBackend extends AudioBackend {
  prepare: () => Promise<void>
  setSpokenAlerts: (enabled: boolean) => void
  setCustomSounds?: (wavs: Record<string, ArrayBuffer> | null) => Promise<void>
}

export function createWebAudioBackend(): WebAudioBackend {
  let context: AudioContext | null = null
  let breezeBuffer: AudioBuffer | null = null
  const buffers = new Map<string, AudioBuffer>()
  const customBuffers = new Map<string, AudioBuffer>()
  let pendingCustomWavs: Record<string, ArrayBuffer> | null = null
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
      const scale = FACTION_SCALES[cue.id.slice(6) as Race] ?? FACTION_SCALES.roman
      let step = 0
      const note = (frequency: number, bass: boolean) => {
        const osc = ctx.createOscillator()
        osc.type = bass ? 'sine' : 'triangle'
        osc.frequency.value = frequency
        const now = ctx.currentTime, level = ctx.createGain()
        level.gain.setValueAtTime(0.0001, now)
        level.gain.linearRampToValueAtTime(bass ? 0.042 : 0.07, now + (bass ? 0.08 : 0.04))
        level.gain.exponentialRampToValueAtTime(0.0001, now + (bass ? 1.4 : 0.78))
        start(osc, level, bass ? 1.45 : 0.82)
      }
      repeat(() => {
        note(scale[step % scale.length]!, false)
        if (step % 4 === 0) note(scale[0]! / 2, true)
        step++
      }, 920)
      return handle
    }

    const decoded = customBuffers.get(DEMO_WAV_MAP[cue.id] ?? '') ?? buffers.get(DEMO_WAV_MAP[cue.id] ?? '')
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
      if (!suspended && ctx.state !== 'running') throw new Error('Audio interrupted')
    },
    play,
    async setCustomSounds(wavs) {
      pendingCustomWavs = wavs
      if (context && !disposed) await decodeCustomSounds(context, wavs)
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
      pendingCustomWavs = null
      breezeBuffer = null
      if (context) { void context.close().catch(() => {}); context = null }
    },
  }
}
