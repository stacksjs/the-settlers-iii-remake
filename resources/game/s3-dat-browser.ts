// Browser- and native-safe Settlers III DAT & SND binary decoders.
// Format adapted from JSettlers' MIT-licensed DatBitmapReader, AdvancedDatFileReader,
// and SoundManager (2015-2018). See third-party/settlers-remake-LICENSE.txt.

export interface DecodedSprite {
  width: number
  height: number
  offsetX: number
  offsetY: number
  data: Uint8ClampedArray
}

export type DatColorMode = '565' | '555' | 'torso' | 'shadow'
export type DatHeaderMode = 'displaced' | 'landscape' | 'gui'

/** Detect 565 vs 555 RGB pixel encoding from the Settlers III DAT filename suffix. */
export function datColorFromName(fileName: string): '565' | '555' {
  const lower = fileName.toLowerCase()
  if (lower.includes('f7c003e01f') || lower.includes('7c00')) return '555'
  return '565'
}

/** Extract the numeric DAT file index from a Settlers III Gfx filename (e.g. siedler3_23.f8007e01f.dat -> 23). */
export function datIndexFromName(fileName: string): number | null {
  const match = /siedler3_(\d{1,2})\.[^/\\]*\.dat$/i.exec(fileName)
  if (!match) return null
  const num = Number(match[1])
  return Number.isInteger(num) && num >= 0 && num <= 99 ? num : null
}

/** Pure Uint8Array/DataView reader for Settlers III Gfx/siedler3_XX.*.dat archives. */
export class S3DatBrowser {
  private readonly view: DataView
  private readonly sections = new Map<number, number[]>()

  constructor(private readonly bytes: Uint8Array, readonly colorMode: '565' | '555' = '565') {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (bytes.length < 96 || this.u32(0) !== 0x00041304 || this.u32(48) !== bytes.length) {
      throw new Error('Invalid Settlers III DAT header')
    }
    for (let i = 0; i < 6; i++) {
      const start = this.u32(56 + i * 4)
      const type = this.u32(start)
      const size = this.u16(start + 4)
      const count = this.u16(start + 6)
      if (size !== count * 4 + 8) throw new Error('Invalid DAT section length')
      this.sections.set(type, Array.from({ length: count }, (_, n) => this.u32(start + 8 + n * 4)))
    }
  }

  private u16(offset: number): number {
    if (offset < 0 || offset + 2 > this.bytes.length) throw new Error('Truncated DAT data')
    return this.view.getUint16(offset, true)
  }

  private i16(offset: number): number {
    if (offset < 0 || offset + 2 > this.bytes.length) throw new Error('Truncated DAT data')
    return this.view.getInt16(offset, true)
  }

  private u32(offset: number): number {
    if (offset < 0 || offset + 4 > this.bytes.length) throw new Error('Truncated DAT data')
    return this.view.getUint32(offset, true)
  }

  /** Number of sequences in a section (default: 0x106 displaced sprites). */
  sequenceCount(type = 0x106): number {
    return this.sections.get(type)?.length ?? 0
  }

  /** Physical table selector for a body-aligned layer (0x3112 torso, 0x5982 shadow). */
  layerSequence(sequence: number, type = 0x106): number | null {
    const section = this.sections.get(type)
    const difference = (this.sections.get(0x106)?.length ?? 0) - (section?.length ?? 0)
    const shift = type === 0x3112 ? Math.max(0, difference) : type === 0x5982 && [7, 8].includes(difference) ? difference : 0
    let index = sequence - shift
    if (type === 0x5982 && difference === 0 && section?.length === 239 && sequence >= 13 && sequence <= 171) index -= 13
    if (type === 0x5982 && difference === 26) {
      if (sequence <= 26) index += 3
      else if (sequence <= 35) index += 2
      else if (sequence === 44 || sequence === 45) index -= 6
      else index = -1
      if (sequence === 28) index = -1
    }
    if (type === 0x5982 && difference === 28) {
      if (sequence === 4) index = 1
      if (sequence === 2 || sequence === 6) index = -1
    }
    return Number.isInteger(index) && index >= 0 && index < (section?.length ?? 0) ? index : null
  }

  private sequenceStart(sequence: number, type: number): number | undefined {
    const index = this.layerSequence(sequence, type)
    return index === null ? undefined : this.sections.get(type)?.[index]
  }

  has(sequence: number, type = 0x106): boolean {
    return this.sequenceStart(sequence, type) !== undefined
  }

  frames(sequence: number, type = 0x106): number[] {
    const start = this.sequenceStart(sequence, type)
    if (start === undefined) throw new Error(`Missing DAT sequence ${type}:${sequence}`)
    if (type === 0x2412 || type === 0x11306) return [start]
    if (this.u32(start) !== 0x1402 || this.bytes[start + 4] !== 8) throw new Error('Invalid DAT sequence header')
    const count = this.u16(start + 6) >> 8
    const tableEnd = start + 8 + count * 4
    if (tableEnd > this.bytes.length) throw new Error('Truncated DAT frame table')
    return Array.from({ length: count }, (_, i) => {
      const frame = start + this.u32(start + 8 + i * 4)
      if (frame < tableEnd || frame + 12 > this.bytes.length) throw new Error('Invalid DAT frame offset')
      return frame
    })
  }

  decode(offset: number, color: DatColorMode = this.colorMode, header: DatHeaderMode = 'displaced'): DecodedSprite {
    const headerBytes = header === 'displaced' ? 12 : header === 'gui' ? 8 : 6
    if (offset < 0 || offset + headerBytes > this.bytes.length) throw new Error('Truncated DAT sprite header')
    if (header === 'displaced' && this.u32(offset) !== 12) throw new Error('Unsupported DAT sprite header')
    const start = offset + (header === 'displaced' ? 4 : 0)
    const width = this.u16(start)
    const height = this.u16(start + 2)
    if ((!width !== !height) || width > 2048 || height > 2048) {
      throw new Error(`Invalid DAT sprite dimensions ${width}x${height} at ${offset}`)
    }
    const offsetX = header === 'displaced' ? this.i16(offset + 8) : 0
    const offsetY = header === 'displaced' ? this.i16(offset + 10) : 0
    const data = new Uint8ClampedArray(width * height * 4)
    let at = offset + headerBytes
    if (at % 2) at++
    for (let y = 0; y < height; y++) {
      let x = 0, done = false, runs = 0
      while (!done) {
        if (++runs > width + 1) throw new Error('Invalid DAT row runs')
        const meta = this.u16(at); at += 2
        const count = meta & 255
        const skip = (meta >> 8) & 127
        done = (meta & 0x8000) !== 0
        x += skip
        if (x + count > width) throw new Error('DAT row exceeds sprite width')
        for (let n = 0; n < count; n++, x++) {
          const pixel = (y * width + x) * 4
          if (color === 'shadow') {
            data[pixel + 3] = 136
            continue
          }
          if (color === 'torso') {
            if (at >= this.bytes.length) throw new Error('Truncated DAT torso')
            const shade = this.bytes[at++]! & 31
            const value = Math.floor(shade * 255 / 31)
            data[pixel] = value
            data[pixel + 1] = value
            data[pixel + 2] = value
          }
          else {
            const value = this.u16(at); at += 2
            const r = color === '565' ? value >> 11 : (value >> 10) & 31
            const g = color === '565' ? (value >> 5) & 63 : (value >> 5) & 31
            const b = value & 31
            data[pixel] = Math.floor(r * 255 / 31)
            data[pixel + 1] = Math.floor(g * 255 / (color === '565' ? 63 : 31))
            data[pixel + 2] = Math.floor(b * 255 / 31)
          }
          data[pixel + 3] = 255
        }
      }
    }
    return { width, height, offsetX, offsetY, data }
  }
}

export const ORIGINAL_SOUND_GROUPS: Record<string, number> = {
  wood: 0,
  build: 1,
  dig: 2,
  stone: 3,
  smith: 6,
  shipLaunch: 20,
  healer: 21,
  geologist: 24,
  combat: 35,
  donkey: 40,
  demolish: 51,
  objective: 57,
  diplomacy: 58,
  click: 62,
  desert: 67,
  sea: 68,
  birds: 69,
  river: 71,
  mountain: 73,
  divine: 75,
  raid: 80,
  catapult: 84,
  arrow: 85,
  shipSink: 92,
  siege: 93,
  victory: 111,
  defeat: 112,
  bees: 117,
}

/** Decode mono 16-bit PCM clips from Settlers III Snd/Siedler3_00.dat into browser-playable WAV ArrayBuffers. */
export function decodeSndBank(bytes: Uint8Array, groups: Record<string, number> = ORIGINAL_SOUND_GROUPS): Record<string, ArrayBuffer> {
  if (bytes.length < 0x100) throw new Error('Invalid Settlers III sound archive')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out: Record<string, ArrayBuffer> = {}
  for (const [name, id] of Object.entries(groups)) {
    const ptrOffset = 0x24 + id * 4
    if (ptrOffset + 4 > bytes.length) continue
    const group = view.getUint32(ptrOffset, true)
    if (group + 8 > bytes.length || view.getUint32(group, true) < 1) continue
    const at = view.getUint32(group + 4, true)
    if (at + 20 > bytes.length) continue
    const length = Math.floor(view.getUint32(at, true) / 2) * 2 - 32
    const rate = view.getUint32(at + 8, true)
    if (length <= 0 || at + 20 + length > bytes.length || rate < 8000 || rate > 96000) continue
    const wavBuf = new ArrayBuffer(44 + length)
    const wavView = new DataView(wavBuf)
    const wavBytes = new Uint8Array(wavBuf)
    wavBytes.set([0x52, 0x49, 0x46, 0x46], 0) // RIFF
    wavView.setUint32(4, 36 + length, true)
    wavBytes.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 8) // WAVEfmt
    wavView.setUint32(16, 16, true)
    wavView.setUint16(20, 1, true)
    wavView.setUint16(22, 1, true)
    wavView.setUint32(24, rate, true)
    wavView.setUint32(28, rate * 2, true)
    wavView.setUint16(32, 2, true)
    wavView.setUint16(34, 16, true)
    wavBytes.set([0x64, 0x61, 0x74, 0x61], 36) // data
    wavView.setUint32(40, length, true)
    wavBytes.set(bytes.subarray(at + 20, at + 20 + length), 44)
    out[name] = wavBuf
  }
  return out
}
