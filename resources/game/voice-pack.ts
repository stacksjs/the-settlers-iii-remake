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
  files: Partial<Record<'opus' | 'mp3' | 'flac' | 'wav_s16' | 'wav' | 'vtt', string>>
}

export interface VoicePackManifest {
  schema: string
  baseUrl?: string
  cues: Record<string, VoiceCueMeta>
}

export interface VoicePlaybackEvent {
  cueId: string
  voice: string
  caption: string
  active: boolean
}

let manifestPromise: Promise<VoicePackManifest | null> | null = null
const bufferCache = new Map<string, AudioBuffer>()
const captionCache = new Map<string, string>()
const preloadedKeys = new Set<string>()
const playbackListeners = new Set<(event: VoicePlaybackEvent) => void>()
let activeVoiceNode: { source: AudioBufferSourceNode, gain: GainNode, analyser: AnalyserNode | null, ctx: AudioContext, baseGain: number, cueId: string, voice: string } | null = null
let activeHtmlAudio: HTMLAudioElement | null = null
let standaloneCtx: AudioContext | null = null
let masterVolume = 1.0
let analyserBuf: Float32Array<ArrayBuffer> | null = null

export function subscribeVoicePlayback(listener: (event: VoicePlaybackEvent) => void): () => void {
  playbackListeners.add(listener)
  return () => playbackListeners.delete(listener)
}

function emitVoicePlayback(event: VoicePlaybackEvent): void {
  for (const fn of playbackListeners) {
    try { fn(event) }
    catch {}
  }
}

async function fetchCueCaption(cueId: string, vttRel?: string, baseUrl = '/audio/herald/', version?: string): Promise<string> {
  const cached = captionCache.get(cueId)
  if (cached !== undefined) return cached
  if (!vttRel || typeof fetch !== 'function') return ''
  try {
    const suffix = version ? `?v=${encodeURIComponent(version)}` : ''
    const res = await fetch(baseUrl + vttRel + suffix, version ? { cache: 'force-cache' } : undefined)
    if (!res.ok) return ''
    const raw = await res.text()
    const lines = raw
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(l => l.trim())
      .filter(l => l && l !== 'WEBVTT' && !l.includes('-->'))
      .join(' ')
      .replace(/<v\s+([^>]+)>/g, '$1: ')
      .replace(/<\/v>/g, '')
    captionCache.set(cueId, lines)
    return lines
  }
  catch {
    return ''
  }
}

export function setVoicePackVolume(volume: number): void {
  masterVolume = Math.max(0, Math.min(1, volume))
  if (activeHtmlAudio) {
    try { activeHtmlAudio.volume = masterVolume }
    catch {}
  }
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
    .then(async res => {
      if (!res.ok) { manifestPromise = null; return null }
      return await res.json() as VoicePackManifest
    })
    .catch(() => { manifestPromise = null; return null })
  return manifestPromise
}

export function stopActiveVoiceLine(): void {
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause()
      activeHtmlAudio.currentTime = 0
    }
    catch {}
    activeHtmlAudio = null
  }
  const cur = activeVoiceNode
  activeVoiceNode = null
  if (!cur) return
  emitVoicePlayback({ cueId: cur.cueId, voice: cur.voice, caption: '', active: false })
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

  const rel = meta.files.opus ?? meta.files.mp3 ?? meta.files.flac ?? meta.files.wav_s16 ?? meta.files.wav
  if (!rel) return null
  const baseUrl = manifest?.baseUrl ?? '/audio/herald/'
  const version = meta.sha256 ? `?v=${encodeURIComponent(meta.sha256.slice(0, 8))}` : ''
  try {
    const res = await fetch(baseUrl + rel + version, version ? { signal, cache: 'force-cache' } : { signal })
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
    const manifest = await loadVoicePackManifest(signal)
    const meta = manifest?.cues?.[cueId]
    const voiceId = meta?.voice ?? ''
    const entry = { source, gain, analyser, ctx, baseGain: gainValue, cueId, voice: voiceId }
    activeVoiceNode = entry
    void fetchCueCaption(cueId, meta?.files.vtt, manifest?.baseUrl ?? '/audio/herald/', meta?.sha256?.slice(0, 8)).then(caption => {
      if (activeVoiceNode === entry) {
        emitVoicePlayback({ cueId, voice: voiceId, caption, active: true })
      }
    })
    source.onended = () => {
      if (activeVoiceNode === entry) {
        activeVoiceNode = null
        emitVoicePlayback({ cueId, voice: voiceId, caption: '', active: false })
      }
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

/**
 * Lazily warm the WebAudio buffer cache for the player's active faction & locale
 * (tactical alerts + herald opening cues) so in-game voices play with zero fetch delay.
 */
export async function preloadVoicePackForRace(race: string, locale = 'en'): Promise<void> {
  if (typeof AudioContext === 'undefined' || typeof fetch !== 'function') return
  const key = `${race}:${locale}`
  if (preloadedKeys.has(key)) return
  preloadedKeys.add(key)

  const manifest = await loadVoicePackManifest()
  if (!manifest) return
  standaloneCtx ??= new AudioContext()
  const priorityCues = [
    `herald.${race}.timber`,
    `alert.${locale}.under-attack`,
    `alert.${locale}.objective`,
    `alert.${locale}.victory`,
    `alert.${locale}.diplomacy`,
  ].filter(cueId => Boolean(manifest.cues[cueId]) && !bufferCache.has(cueId))
  await Promise.allSettled(priorityCues.map(cueId => decodeCueBuffer(standaloneCtx!, cueId)))
}

/** Convenience helper for views (Herald / Campaign Briefing) to play a pre-generated voice cue. */
export async function playStandaloneVoiceCue(cueId: string, gainValue = 0.82, onEnd?: () => void): Promise<boolean> {
  // Synchronously unlock AudioContext inside the user click gesture before any async fetch.
  if (typeof AudioContext !== 'undefined') {
    standaloneCtx ??= new AudioContext()
    if (standaloneCtx.state === 'suspended') {
      void standaloneCtx.resume().catch(() => {})
    }
    const played = await playVoicePackCue(standaloneCtx, standaloneCtx.destination, cueId, gainValue, onEnd)
    if (played) return true
  }

  // Fallback to HTMLAudioElement with the same studio MP3 so we never drop to robotic speechSynthesis.
  if (typeof Audio === 'undefined') return false
  const manifest = await loadVoicePackManifest()
  const meta = manifest?.cues?.[cueId]
  const rel = meta?.files.mp3 ?? meta?.files.opus ?? meta?.files.wav
  if (!meta || !rel) return false
  const baseUrl = manifest?.baseUrl ?? '/audio/herald/'
  const version = meta.sha256 ? `?v=${encodeURIComponent(meta.sha256.slice(0, 8))}` : ''
  stopActiveVoiceLine()
  try {
    const audio = new Audio(baseUrl + rel + version)
    audio.volume = Math.max(0, Math.min(1, gainValue * masterVolume))
    activeHtmlAudio = audio
    const voiceId = meta.voice ?? ''
    void fetchCueCaption(cueId, meta.files.vtt, baseUrl, meta.sha256?.slice(0, 8)).then(caption => {
      if (activeHtmlAudio === audio) {
        emitVoicePlayback({ cueId, voice: voiceId, caption, active: true })
      }
    })
    audio.addEventListener('ended', () => {
      if (activeHtmlAudio === audio) {
        activeHtmlAudio = null
        emitVoicePlayback({ cueId, voice: voiceId, caption: '', active: false })
      }
      onEnd?.()
    }, { once: true })
    await audio.play()
    return true
  }
  catch {
    activeHtmlAudio = null
    return false
  }
}
