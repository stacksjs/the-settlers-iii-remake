// Original Settlers III media container decoders (SND audio banks, RIFF AVI
// cinematics, and Latin-1/Windows-1252 localized text strings) plus missing-media
// provenance inventory. Format layouts cross-checked against JSettlers
// (paulwedeck/settlers-remake@6ad8c42) and Homestead (meue/monogameSettlers@95df2da).

export const MEDIA_LIMITS = {
  maxSoundBankBytes: 32 * 1024 * 1024,
  maxSoundGroups: 256,
  maxVariantsPerGroup: 64,
  maxAviBytes: 128 * 1024 * 1024,
  maxAudioBytes: 32 * 1024 * 1024,
} as const

/** Exact 16-byte header signature of Snd/Siedler3_00.dat. */
export const SND_SIGNATURE = new Uint8Array([
  0x44, 0x15, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x1C, 0x00, 0x00, 0x00,
])

/** Cross-checked sound group meanings across JSettlers and Homestead (S3-005). */
export const SOUND_CATALOG: Record<number, { name: string, category: 'sfx' | 'ambience' | 'voice' | 'ui' }> = {
  0: { name: 'woodcutter', category: 'sfx' },
  1: { name: 'builder', category: 'sfx' },
  2: { name: 'digger', category: 'sfx' },
  3: { name: 'stonecutter', category: 'sfx' },
  4: { name: 'forester', category: 'sfx' },
  5: { name: 'sawmill', category: 'sfx' },
  6: { name: 'smith-tool', category: 'sfx' },
  7: { name: 'smith-weapon', category: 'sfx' },
  8: { name: 'farmer-sow', category: 'sfx' },
  9: { name: 'farmer-harvest', category: 'sfx' },
  10: { name: 'bakery', category: 'sfx' },
  11: { name: 'waterworks', category: 'sfx' },
  12: { name: 'farmer-action', category: 'sfx' },
  13: { name: 'winery', category: 'sfx' },
  14: { name: 'butcher', category: 'sfx' },
  15: { name: 'fisherman-cast', category: 'sfx' },
  16: { name: 'fisherman', category: 'sfx' },
  17: { name: 'fisherman-catch', category: 'sfx' },
  18: { name: 'miner', category: 'sfx' },
  19: { name: 'mine-cart', category: 'sfx' },
  20: { name: 'shipyard', category: 'sfx' },
  21: { name: 'healer', category: 'sfx' },
  22: { name: 'work-area-moved', category: 'ui' },
  24: { name: 'geologist', category: 'sfx' },
  25: { name: 'pioneer-border', category: 'sfx' },
  26: { name: 'ship-sail', category: 'sfx' },
  27: { name: 'harbor', category: 'sfx' },
  28: { name: 'tower-horn', category: 'sfx' },
  29: { name: 'thief-steal', category: 'sfx' },
  30: { name: 'swordsman-strike', category: 'sfx' },
  31: { name: 'shield-block', category: 'sfx' },
  32: { name: 'egyptian-bow-shot', category: 'sfx' },
  33: { name: 'bow-shot', category: 'sfx' },
  34: { name: 'pikeman-thrust', category: 'sfx' },
  35: { name: 'soldier-death', category: 'sfx' },
  36: { name: 'falling-tree', category: 'sfx' },
  37: { name: 'iron-smelter', category: 'sfx' },
  38: { name: 'melter', category: 'sfx' },
  39: { name: 'pigs', category: 'sfx' },
  40: { name: 'donkeys', category: 'sfx' },
  41: { name: 'pasture', category: 'sfx' },
  42: { name: 'mill', category: 'sfx' },
  43: { name: 'fire-burn', category: 'sfx' },
  45: { name: 'charcoal-burner', category: 'sfx' },
  47: { name: 'ui-adjust-up', category: 'ui' },
  48: { name: 'ui-adjust-down', category: 'ui' },
  49: { name: 'ui-tab', category: 'ui' },
  50: { name: 'ui-panel', category: 'ui' },
  51: { name: 'demolish-click', category: 'ui' },
  52: { name: 'ui-pip', category: 'ui' },
  54: { name: 'ui-toggle', category: 'ui' },
  55: { name: 'ui-menu-open', category: 'ui' },
  56: { name: 'ui-menu-close', category: 'ui' },
  57: { name: 'soldier-command', category: 'ui' },
  58: { name: 'diplomacy', category: 'ui' },
  62: { name: 'ui-click', category: 'ui' },
  63: { name: 'ui-confirm', category: 'ui' },
  64: { name: 'ui-scroll', category: 'ui' },
  67: { name: 'ambience-desert', category: 'ambience' },
  68: { name: 'ambience-sea', category: 'ambience' },
  69: { name: 'ambience-birds', category: 'ambience' },
  70: { name: 'ambience-birds-2', category: 'ambience' },
  71: { name: 'ambience-river', category: 'ambience' },
  72: { name: 'ambience-swamp', category: 'ambience' },
  73: { name: 'ambience-wind', category: 'ambience' },
  74: { name: 'ambience-forest', category: 'ambience' },
  75: { name: 'spell-cast', category: 'sfx' },
  76: { name: 'ambience-rain', category: 'ambience' },
  77: { name: 'ambience-wildlife', category: 'ambience' },
  78: { name: 'spell-chime', category: 'sfx' },
  79: { name: 'spell-resonance', category: 'sfx' },
  80: { name: 'under-attack-voice', category: 'voice' },
  81: { name: 'spell-bless', category: 'sfx' },
  82: { name: 'spell-freeze', category: 'sfx' },
  83: { name: 'spell-curse', category: 'sfx' },
  84: { name: 'catapult', category: 'sfx' },
  85: { name: 'arrow-flight', category: 'sfx' },
  86: { name: 'catapult-load', category: 'sfx' },
  87: { name: 'cannon-shot', category: 'sfx' },
  88: { name: 'cannon-impact', category: 'sfx' },
  90: { name: 'promotion-fanfare', category: 'sfx' },
  91: { name: 'temple-chant', category: 'sfx' },
  92: { name: 'ship-sink', category: 'sfx' },
  93: { name: 'building-destroyed', category: 'sfx' },
  94: { name: 'burning-collapse', category: 'sfx' },
  95: { name: 'combat-impact', category: 'sfx' },
  96: { name: 'ui-scroll-stop', category: 'ui' },
  97: { name: 'spell-fanfare', category: 'sfx' },
  98: { name: 'spell-transform', category: 'sfx' },
  99: { name: 'earth-rumble', category: 'sfx' },
  106: { name: 'tool-missing', category: 'ui' },
  109: { name: 'alert-attack', category: 'ui' },
  110: { name: 'alert-event', category: 'ui' },
  111: { name: 'victory', category: 'sfx' },
  112: { name: 'defeat', category: 'sfx' },
  113: { name: 'amazon-death', category: 'sfx' },
  114: { name: 'ui-place', category: 'ui' },
  115: { name: 'building-complete', category: 'sfx' },
  116: { name: 'ui-reject', category: 'ui' },
  117: { name: 'bees', category: 'sfx' },
  118: { name: 'magic-eye', category: 'sfx' },
}

export interface DecodedPcmRecording {
  offset: number
  format: number
  channels: number
  sampleRate: number
  bitsPerSample: number
  pcm: Uint8Array
}

export interface DecodedSoundGroup {
  id: number
  name: string | null
  category: 'sfx' | 'ambience' | 'voice' | 'ui' | null
  variants: DecodedPcmRecording[]
}

export interface DecodedSoundBank {
  bytes: number
  declaredSize: number
  groupCount: number
  groups: DecodedSoundGroup[]
}

export interface DecodedAviCinematic {
  bytes: number
  width: number
  height: number
  totalFrames: number
  microSecPerFrame: number
  fps: number
  videoFourCC: string | null
  audio: DecodedPcmRecording | null
  audioChunks: number
}

export interface MediaInventoryReport {
  present: string[]
  missing: { path: string, category: 'audio' | 'music' | 'cinematic' | 'font' | 'localization', required: boolean, reason: string }[]
  complete: boolean
}

export class MediaDecodeError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'MediaDecodeError'
  }
}

const viewOf = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

function fourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!)
}

/** Wraps raw PCM samples into a browser- and native-playable RIFF WAVE buffer. */
export function encodePcmWav(rec: Pick<DecodedPcmRecording, 'channels' | 'sampleRate' | 'bitsPerSample' | 'pcm'>): Uint8Array {
  const byteAlign = rec.channels * (rec.bitsPerSample / 8)
  const pcmLen = rec.pcm.byteLength - (rec.pcm.byteLength % Math.max(1, byteAlign))
  const wav = new Uint8Array(44 + pcmLen)
  const view = viewOf(wav)
  wav.set([0x52, 0x49, 0x46, 0x46], 0) // RIFF
  view.setUint32(4, 36 + pcmLen, true)
  wav.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6D, 0x74, 0x20], 8) // WAVEfmt 
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, rec.channels, true)
  view.setUint32(24, rec.sampleRate, true)
  view.setUint32(28, rec.sampleRate * byteAlign, true)
  view.setUint16(32, byteAlign, true)
  view.setUint16(34, rec.bitsPerSample, true)
  wav.set([0x64, 0x61, 0x74, 0x61], 36) // data
  view.setUint32(40, pcmLen, true)
  wav.set(rec.pcm.subarray(0, pcmLen), 44)
  return wav
}

/** Decodes an original Settlers III Snd/Siedler3_00.dat sound bank (all groups including #119). */
export function decodeSoundBank(bytes: Uint8Array): DecodedSoundBank {
  if (bytes.byteLength > MEDIA_LIMITS.maxSoundBankBytes)
    throw new MediaDecodeError('file-too-large', `Sound bank exceeds ${MEDIA_LIMITS.maxSoundBankBytes} byte limit.`)
  if (bytes.byteLength < 0x28)
    throw new MediaDecodeError('truncated', 'Sound bank is smaller than its 0x28-byte header.')
  for (let i = 0; i < SND_SIGNATURE.length; i++) {
    if (bytes[i] !== SND_SIGNATURE[i])
      throw new MediaDecodeError('bad-signature', `Invalid SND signature at byte ${i}.`)
  }
  const view = viewOf(bytes)
  const declaredSize = view.getUint32(0x10, true)
  const marker = view.getUint32(0x14, true)
  // Base bank Siedler3_00.dat uses 0xFFFFFFFF; localized/secondary banks (e.g. Siedler3_01.dat) carry their small 1-based bank index.
  if (marker !== 0xFFFFFFFF && (marker < 1 || marker > 32 || declaredSize !== bytes.byteLength))
    throw new MediaDecodeError('bad-header', `Expected 0xFFFFFFFF or secondary bank marker at 0x14, got 0x${marker.toString(16)}.`)

  const firstOffset = view.getUint32(0x24, true)
  if (firstOffset < 0x28 || firstOffset > bytes.byteLength || (firstOffset - 0x24) % 4 !== 0)
    throw new MediaDecodeError('bad-table', `Invalid sound table boundary offset 0x${firstOffset.toString(16)}.`)

  const groupCount = (firstOffset - 0x24) / 4
  if (groupCount > MEDIA_LIMITS.maxSoundGroups)
    throw new MediaDecodeError('too-many-groups', `Sound bank declares ${groupCount} groups (limit ${MEDIA_LIMITS.maxSoundGroups}).`)

  const groups: DecodedSoundGroup[] = []
  for (let id = 0; id < groupCount; id++) {
    const groupOffset = view.getUint32(0x24 + id * 4, true)
    if (groupOffset + 4 > bytes.byteLength)
      throw new MediaDecodeError('bad-group-offset', `Sound group ${id} offset ${groupOffset} is out of bounds.`)
    const variantCount = view.getUint32(groupOffset, true)
    if (variantCount > MEDIA_LIMITS.maxVariantsPerGroup)
      throw new MediaDecodeError('too-many-variants', `Sound group ${id} has ${variantCount} variants.`)
    if (groupOffset + 4 + variantCount * 4 > bytes.byteLength)
      throw new MediaDecodeError('truncated-variants', `Sound group ${id} variant table is truncated.`)

    const variants: DecodedPcmRecording[] = []
    for (let v = 0; v < variantCount; v++) {
      const recOffset = view.getUint32(groupOffset + 4 + v * 4, true)
      if (recOffset + 20 > bytes.byteLength)
        throw new MediaDecodeError('truncated-recording', `Sound ${id} variant ${v} header is out of bounds.`)
      const totalLen = view.getUint32(recOffset, true)
      const format = view.getUint16(recOffset + 4, true)
      const channels = view.getUint16(recOffset + 6, true)
      const sampleRate = view.getUint32(recOffset + 8, true)
      const bitsPerSample = view.getUint16(recOffset + 18, true)
      if (totalLen < 20 || recOffset + totalLen > bytes.byteLength)
        throw new MediaDecodeError('bad-recording-length', `Sound ${id} variant ${v} length ${totalLen} exceeds file bounds.`)
      if (format !== 1 || channels < 1 || channels > 2 || sampleRate < 4000 || sampleRate > 96000 || (bitsPerSample !== 8 && bitsPerSample !== 16))
        throw new MediaDecodeError('unsupported-pcm', `Sound ${id} variant ${v} has unsupported PCM format (${format}/${channels}ch/${sampleRate}Hz/${bitsPerSample}bit).`)
      const rawPcmLen = totalLen - 20
      const alignedLen = bitsPerSample === 16 ? (rawPcmLen & ~1) : rawPcmLen
      variants.push({
        offset: recOffset,
        format,
        channels,
        sampleRate,
        bitsPerSample,
        pcm: bytes.slice(recOffset + 20, recOffset + 20 + alignedLen),
      })
    }
    const meta = SOUND_CATALOG[id]
    groups.push({ id, name: meta?.name ?? null, category: meta?.category ?? null, variants })
  }

  return { bytes: bytes.byteLength, declaredSize, groupCount, groups }
}

/** Encodes a valid Settlers III SND bank from PCM recordings (used for round-trip tests and tooling). */
export function encodeSoundBank(groups: Pick<DecodedPcmRecording, 'channels' | 'sampleRate' | 'bitsPerSample' | 'pcm'>[][]): Uint8Array {
  const tableStart = 0x24
  const variantTableStart = tableStart + groups.length * 4
  let cursor = variantTableStart
  const groupOffsets: number[] = []
  for (const variants of groups) {
    groupOffsets.push(cursor)
    cursor += 4 + variants.length * 4
  }
  const recOffsets: number[][] = []
  for (const variants of groups) {
    const offs: number[] = []
    for (const v of variants) {
      offs.push(cursor)
      cursor += 20 + v.pcm.byteLength
    }
    recOffsets.push(offs)
  }
  const out = new Uint8Array(cursor)
  const view = viewOf(out)
  out.set(SND_SIGNATURE, 0)
  view.setUint32(0x10, cursor, true)
  view.setUint32(0x14, 0xFFFFFFFF, true)
  view.setUint32(0x18, 0x1C, true)
  for (let i = 0; i < groups.length; i++) {
    view.setUint32(tableStart + i * 4, groupOffsets[i]!, true)
    const goff = groupOffsets[i]!
    const variants = groups[i]!
    view.setUint32(goff, variants.length, true)
    for (let v = 0; v < variants.length; v++) {
      const roff = recOffsets[i]![v]!
      const rec = variants[v]!
      view.setUint32(goff + 4 + v * 4, roff, true)
      view.setUint32(roff, 20 + rec.pcm.byteLength, true)
      view.setUint16(roff + 4, 1, true)
      view.setUint16(roff + 6, rec.channels, true)
      view.setUint32(roff + 8, rec.sampleRate, true)
      const blockAlign = rec.channels * (rec.bitsPerSample / 8)
      view.setUint32(roff + 12, rec.sampleRate * blockAlign, true)
      view.setUint16(roff + 16, blockAlign, true)
      view.setUint16(roff + 18, rec.bitsPerSample, true)
      out.set(rec.pcm, roff + 20)
    }
  }
  return out
}

/**
 * Decodes an original Settlers III RIFF AVI cutscene container (S3/ADD/001 or S3QOTA/ADD/1):
 * reads avih timing/dimensions, video codec FourCC (e.g. IV50), and concatenates uncompressed
 * PCM audio chunks (01wb) for direct WAV playback.
 */
export function decodeOriginalAvi(bytes: Uint8Array): DecodedAviCinematic {
  if (bytes.byteLength > MEDIA_LIMITS.maxAviBytes)
    throw new MediaDecodeError('file-too-large', `AVI exceeds ${MEDIA_LIMITS.maxAviBytes} byte limit.`)
  if (bytes.byteLength < 12 || fourCC(bytes, 0) !== 'RIFF' || fourCC(bytes, 8) !== 'AVI ')
    throw new MediaDecodeError('bad-avi', 'Not a RIFF AVI container.')

  const view = viewOf(bytes)
  const riffEnd = Math.min(bytes.byteLength, 8 + view.getUint32(4, true))
  let width = 0, height = 0, totalFrames = 0, microSecPerFrame = 0
  let videoFourCC: string | null = null
  let audioMeta: { format: number, channels: number, sampleRate: number, bitsPerSample: number } | null = null
  let currentStreamType: string | null = null
  const audioPieces: Uint8Array[] = []
  let totalAudioBytes = 0

  function walk(start: number, end: number, depth: number): void {
    if (depth > 8) throw new MediaDecodeError('too-deep', 'AVI LIST nesting exceeds depth limit.')
    let pos = start
    while (pos + 8 <= end) {
      const id = fourCC(bytes, pos)
      const size = view.getUint32(pos + 4, true)
      const dataStart = pos + 8
      const dataEnd = dataStart + size
      if (dataEnd > end) throw new MediaDecodeError('truncated-chunk', `AVI chunk ${id} at ${pos} exceeds bounds.`)

      if (id === 'LIST') {
        if (size < 4) throw new MediaDecodeError('bad-list', `AVI LIST at ${pos} is too small.`)
        const listType = fourCC(bytes, dataStart)
        if (listType === 'strl') currentStreamType = null
        walk(dataStart + 4, dataEnd, depth + 1)
      }
      else if (id === 'avih' && size >= 40) {
        microSecPerFrame = view.getUint32(dataStart, true)
        totalFrames = view.getUint32(dataStart + 16, true)
        width = view.getUint32(dataStart + 32, true)
        height = view.getUint32(dataStart + 36, true)
      }
      else if (id === 'strh' && size >= 8) {
        currentStreamType = fourCC(bytes, dataStart)
        if (currentStreamType === 'vids') videoFourCC = fourCC(bytes, dataStart + 4)
      }
      else if (id === 'strf') {
        if (currentStreamType === 'auds' && size >= 16) {
          audioMeta = {
            format: view.getUint16(dataStart, true),
            channels: view.getUint16(dataStart + 2, true),
            sampleRate: view.getUint32(dataStart + 4, true),
            bitsPerSample: view.getUint16(dataStart + 14, true),
          }
        }
        else if (currentStreamType === 'vids' && size >= 20 && (!videoFourCC || videoFourCC.trim() === '')) {
          videoFourCC = fourCC(bytes, dataStart + 16)
        }
      }
      else if (id.endsWith('wb')) {
        totalAudioBytes += size
        if (totalAudioBytes > MEDIA_LIMITS.maxAudioBytes)
          throw new MediaDecodeError('audio-too-large', 'AVI audio track exceeds memory limit.')
        audioPieces.push(bytes.subarray(dataStart, dataEnd))
      }

      pos = dataEnd + (size & 1)
    }
  }

  walk(12, riffEnd, 0)
  if (width === 0 || height === 0)
    throw new MediaDecodeError('missing-avih', 'AVI is missing a valid avih header.')

  let audio: DecodedPcmRecording | null = null
  const meta = audioMeta as { format: number, channels: number, sampleRate: number, bitsPerSample: number } | null
  if (meta && audioPieces.length > 0) {
    const merged = new Uint8Array(totalAudioBytes)
    let off = 0
    for (const chunk of audioPieces) {
      merged.set(chunk, off)
      off += chunk.byteLength
    }
    audio = {
      offset: 0,
      format: meta.format,
      channels: meta.channels,
      sampleRate: meta.sampleRate,
      bitsPerSample: meta.bitsPerSample,
      pcm: merged,
    }
  }

  return {
    bytes: bytes.byteLength,
    width,
    height,
    totalFrames,
    microSecPerFrame,
    fps: microSecPerFrame > 0 ? Math.round((1_000_000 / microSecPerFrame) * 100) / 100 : 0,
    videoFourCC,
    audio,
    audioChunks: audioPieces.length,
  }
}

/** Decodes Latin-1 / Windows-1252 original game text payloads (map quest text, hints, string tables). */
export function decodeOriginalText(bytes: Uint8Array): string {
  const CP1252_MAP: Record<number, number> = {
    0x80: 0x20AC, 0x82: 0x201A, 0x83: 0x0192, 0x84: 0x201E, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021,
    0x88: 0x02C6, 0x89: 0x2030, 0x8A: 0x0160, 0x8B: 0x2039, 0x8C: 0x0152, 0x8E: 0x017D, 0x91: 0x2018,
    0x92: 0x2019, 0x93: 0x201C, 0x94: 0x201D, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02DC,
    0x99: 0x2122, 0x9A: 0x0161, 0x9B: 0x203A, 0x9C: 0x0153, 0x9E: 0x017E, 0x9F: 0x0178,
  }
  let end = bytes.length
  const nul = bytes.indexOf(0)
  if (nul >= 0) end = nul
  let out = ''
  for (let i = 0; i < end; i++) {
    const b = bytes[i]!
    out += String.fromCharCode(CP1252_MAP[b] ?? b)
  }
  return out
}

/** Reports present vs missing original audio, music, cinematic, font, and localization media accurately. */
export function auditOriginalMediaInventory(availablePaths: readonly string[]): MediaInventoryReport {
  const normalized = new Set(availablePaths.map(p => p.replace(/\\/g, '/').toLowerCase()))
  const expected: { path: string, category: MediaInventoryReport['missing'][number]['category'], required: boolean, reason: string }[] = [
    { path: 'snd/siedler3_00.dat', category: 'audio', required: true, reason: 'Primary 119-group PCM sound effects and ambience bank.' },
    ...Array.from({ length: 13 }, (_, i) => ({
      path: `music/track${String(i + 2).padStart(2, '0')}.ogg`,
      category: 'music' as const,
      required: false,
      reason: 'Original CD soundtrack track (not shipped in demo archives).',
    })),
    { path: 's3/add/001/01_00_00.dat', category: 'cinematic', required: false, reason: 'Base game intro AVI cutscene (not shipped in demo archives).' },
    { path: 's3qota/add/1/01_00_00.dat', category: 'cinematic', required: false, reason: 'Amazons expansion intro AVI cutscene.' },
    { path: 'gfx/siedler3_00.f7e001f.dat', category: 'font', required: false, reason: 'Original bitmap font / GUI sprite archive.' },
  ]
  const present: string[] = []
  const missing: MediaInventoryReport['missing'] = []
  for (const item of expected) {
    if (normalized.has(item.path)) present.push(item.path)
    else missing.push(item)
  }
  return {
    present,
    missing,
    complete: missing.every(m => !m.required),
  }
}
