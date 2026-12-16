import type { AudioBackend, AudioCue, AudioPlaybackHandle } from './audio-scheduler'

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
  'voice.objective': { freq: 587.33, endFreq: 783.99, type: 'triangle', duration: 0.3, gain: 0.2 },
  'voice.diplomacy': { freq: 392, endFreq: 493.88, type: 'sine', duration: 0.26, gain: 0.18 },
  'voice.victory': { freq: 523.25, endFreq: 1046.5, type: 'triangle', duration: 0.6, gain: 0.25 },
  'voice.defeat': { freq: 293.66, endFreq: 196, type: 'triangle', duration: 0.55, gain: 0.24 },
  'voice.under-attack': { freq: 440, endFreq: 311.13, type: 'sawtooth', duration: 0.25, gain: 0.22 },
}

const DEMO_WAV_MAP: Record<string, string> = {
  'sfx.hammer': 'build',
  'sfx.building-complete': 'complete',
  'sfx.combat-clash': 'combat',
  'sfx.ui-reject': 'reject',
}

/**
 * Browser Web Audio backend for AudioScheduler.
 * Prefers extracted original PCM WAV samples from `/assets/settlers-original/sounds.json` when present,
 * and falls back cleanly to gentle Web Audio acoustic cues for Gold events absent from the free demo.
 */
export function createWebAudioBackend(): AudioBackend {
  let context: AudioContext | null = null
  const buffers = new Map<string, AudioBuffer>()
  let loading: Promise<void> | null = null
  let disposed = false

  function ensureContext(): AudioContext | null {
    if (disposed || typeof AudioContext === 'undefined') return null
    if (!context) context = new AudioContext()
    if (context.state === 'suspended') void context.resume().catch(() => {})
    if (!loading) {
      loading = (async () => {
        try {
          const res = await fetch('/assets/settlers-original/sounds.json')
          if (!res.ok) return
          const map = await res.json() as Record<string, string>
          for (const [key, file] of Object.entries(map)) {
            if (disposed || !context) return
            const wav = await fetch(`/assets/settlers-original/${file}`)
            if (!wav.ok) continue
            const buf = await context.decodeAudioData(await wav.arrayBuffer())
            buffers.set(key, buf)
          }
        }
        catch { /* Graceful fallback to synthesized acoustic cues when demo WAVs are unavailable. */ }
      })()
    }
    return context
  }

  return {
    play(cue: AudioCue): AudioPlaybackHandle {
      const handle: AudioPlaybackHandle = {
        cue,
        stopped: false,
        suspended: false,
        stop: () => { handle.stopped = true },
        suspend: () => { handle.suspended = true; if (context && context.state === 'running') void context.suspend().catch(() => {}) },
        resume: () => { handle.suspended = false; if (context && context.state === 'suspended') void context.resume().catch(() => {}) },
      }
      const ctx = ensureContext()
      if (!ctx || cue.channel === 'music' || cue.channel === 'ambience') return handle

      const demoKey = DEMO_WAV_MAP[cue.id]
      const decoded = demoKey ? buffers.get(demoKey) : undefined
      if (decoded) {
        const src = ctx.createBufferSource()
        const gainNode = ctx.createGain()
        src.buffer = decoded
        gainNode.gain.value = Math.max(0, Math.min(1, cue.gain * 0.5))
        src.connect(gainNode)
        gainNode.connect(ctx.destination)
        src.onended = () => { handle.stopped = true }
        handle.stop = () => { if (!handle.stopped) { handle.stopped = true; try { src.stop() } catch { /* already stopped */ } } }
        src.start()
        return handle
      }

      const spec = SYNTH_CUES[cue.id]
      if (!spec) { handle.stopped = true; return handle }
      const now = ctx.currentTime
      const osc = ctx.createOscillator()
      const gainNode = ctx.createGain()
      osc.type = spec.type
      osc.frequency.setValueAtTime(spec.freq, now)
      if (spec.endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, spec.endFreq), now + spec.duration)
      gainNode.gain.setValueAtTime(Math.max(0.001, spec.gain * cue.gain), now)
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + spec.duration)
      osc.connect(gainNode)
      gainNode.connect(ctx.destination)
      osc.onended = () => { handle.stopped = true }
      handle.stop = () => { if (!handle.stopped) { handle.stopped = true; try { osc.stop() } catch { /* already stopped */ } } }
      osc.start(now)
      osc.stop(now + spec.duration + 0.02)
      return handle
    },
    dispose() {
      disposed = true
      buffers.clear()
      if (context) { void context.close().catch(() => {}); context = null }
    },
  }
}
