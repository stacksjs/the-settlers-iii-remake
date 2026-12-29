/**
 * Pre-generated `zig-tts` character voice pack loader & player for WebAudio.
 *
 * Lazily fetches `/api/voices/manifest` (backed by `public/audio/voices/manifest.json` from `bun run voices:generate`),
 * decodes and caches character AudioBuffers (preferring lossless FLAC then WAV), and routes
 * playback cleanly through the game's shared AudioContext & master bus with single-voice ducking.
 */

export interface VoiceCueMeta {
  voice: string
  locale: string
  durationMs: number
  lufs: number
  sha256: string
  lipSync?: number[]
  files: Partial<Record<'opus' | 'flac' | 'wav_s16' | 'wav' | 'vtt', string>>
}

export interface VoicePackManifest {
  schema: string
  cues: Record<string, VoiceCueMeta>
}

let manifestPromise: Promise<VoicePackManifest | null> | null = null
const bufferCache = new Map<string, AudioBuffer>()
let activeVoiceNode: { source: AudioBufferSourceNode, gain: GainNode, analyser: AnalyserNode | null, ctx: AudioContext, baseGain: number } | null = null
let standaloneCtx: AudioContext | null = null
let masterVolume = 1.0
let analyserBuf: Float32Array<ArrayBuffer> | null = null

export function setVoicePackVolume(volume: number): void {
  masterVolume = Math.max(0, Math.min(1, volume))
  if (activeVoiceNode) {
    try {
      const target = Math.max(0.0001, activeVoiceNode.baseGain * masterVolume)
      activeVoiceNode.gain.gain.setTargetAtTime(target, activeVoiceNode.ctx.currentTime, 0.02)
    }
    catch {}
  }
}

/** Real-time normalized RMS voice energy (`0..1`) for portrait mouth animation / voice arcs. */
export function getActiveVoiceLevel(): number {
  const cur = activeVoiceNode
  if (!cur?.analyser) return 0
  analyserBuf ??= new Float32Array(new ArrayBuffer(cur.analyser.fftSize * 4))
  cur.analyser.getFloatTimeDomainData(analyserBuf)
  let sq = 0
  for (let i = 0; i < analyserBuf.length; i++) {
    const s = analyserBuf[i]!
    sq += s * s
  }
  const rms = Math.sqrt(sq / Math.max(1, analyserBuf.length))
  return Math.max(0, Math.min(1, rms * 4.5))
}

export function loadVoicePackManifest(signal?: AbortSignal): Promise<VoicePackManifest | null> {
  if (manifestPromise) return manifestPromise
  if (typeof fetch !== 'function') return Promise.resolve(null)
  manifestPromise = fetch('/api/voices/manifest', { signal })
    .then(async res => res.ok ? (await res.json() as VoicePackManifest) : null)
    .catch(() => null)
  return manifestPromise
}

export function stopActiveVoiceLine(): void {
  const cur = activeVoiceNode
  activeVoiceNode = null
  if (!cur) return
  try {
    const now = cur.ctx.currentTime
    cur.gain.gain.cancelScheduledValues(now)
    cur.gain.gain.setValueAtTime(Math.max(0.0001, cur.gain.gain.value), now)
    cur.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08)
    setTimeout(() => {
      try { cur.source.stop() }
      catch {}
      try { cur.source.disconnect(); cur.gain.disconnect() }
      catch {}
    }, 95)
  }
  catch {
    try { cur.source.stop() }
    catch {}
  }
}

async function decodeCueBuffer(ctx: AudioContext, cueId: string, signal?: AbortSignal): Promise<AudioBuffer | null> {
  const cached = bufferCache.get(cueId)
  if (cached) return cached
  const manifest = await loadVoicePackManifest(signal)
  const meta = manifest?.cues?.[cueId]
  if (!meta) return null

  const rel = meta.files.opus ?? meta.files.flac ?? meta.files.wav_s16 ?? meta.files.wav
  if (!rel) return null
  try {
    const res = await fetch('/audio/voices/' + rel, { signal })
    if (!res.ok) return null
    const buf = await ctx.decodeAudioData(await res.arrayBuffer())
    bufferCache.set(cueId, buf)
    return buf
  }
  catch {
    return null
  }
}

/** Play a pre-generated voice cue on an existing AudioContext & output bus. Returns true if played. */
export async function playVoicePackCue(
  ctx: AudioContext,
  destination: AudioNode,
  cueId: string,
  gainValue = 1.0,
  onEnd?: () => void,
  signal?: AbortSignal,
): Promise<boolean> {
  const buf = await decodeCueBuffer(ctx, cueId, signal)
  if (!buf) return false
  stopActiveVoiceLine()
  try {
    if (ctx.state === 'suspended') await ctx.resume()
    const source = ctx.createBufferSource()
    source.buffer = buf
    const gain = ctx.createGain()
    const effectiveGain = Math.max(0.0001, gainValue * masterVolume)
    gain.gain.setValueAtTime(effectiveGain, ctx.currentTime)
    let analyser: AnalyserNode | null = null
    try {
      analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      source.connect(gain)
      gain.connect(analyser)
      analyser.connect(destination)
    }
    catch {
      source.connect(gain)
      gain.connect(destination)
    }
    const entry = { source, gain, analyser, ctx, baseGain: gainValue }
    activeVoiceNode = entry
    source.onended = () => {
      if (activeVoiceNode === entry) activeVoiceNode = null
      try { source.disconnect(); gain.disconnect(); analyser?.disconnect() }
      catch {}
      onEnd?.()
    }
    source.start()
    return true
  }
  catch {
    return false
  }
}

/** Convenience helper for views (Herald / Campaign Briefing) to play a pre-generated voice cue. */
export async function playStandaloneVoiceCue(cueId: string, gainValue = 0.82, onEnd?: () => void): Promise<boolean> {
  if (typeof AudioContext === 'undefined') return false
  standaloneCtx ??= new AudioContext()
  return playVoicePackCue(standaloneCtx, standaloneCtx.destination, cueId, gainValue, onEnd)
}
