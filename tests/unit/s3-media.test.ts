import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  auditOriginalMediaInventory,
  decodeOriginalAvi,
  decodeOriginalText,
  decodeSoundBank,
  encodePcmWav,
  encodeSoundBank,
  MediaDecodeError,
} from '../../scripts/lib/s3-media'

function buildSyntheticAvi(width: number, height: number, frames: number, pcm: Uint8Array): Uint8Array {
  const chunk = (id: string, body: Uint8Array): Uint8Array => {
    const pad = body.byteLength & 1
    const out = new Uint8Array(8 + body.byteLength + pad)
    for (let i = 0; i < 4; i++) out[i] = id.charCodeAt(i)
    new DataView(out.buffer).setUint32(4, body.byteLength, true)
    out.set(body, 8)
    return out
  }
  const list = (type: string, children: Uint8Array[]): Uint8Array => {
    const total = 4 + children.reduce((s, c) => s + c.byteLength, 0)
    const body = new Uint8Array(total)
    for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i)
    let off = 4
    for (const c of children) { body.set(c, off); off += c.byteLength }
    return chunk('LIST', body)
  }

  const avih = new Uint8Array(56)
  const av = new DataView(avih.buffer)
  av.setUint32(0, 40_000, true) // 25 fps
  av.setUint32(16, frames, true)
  av.setUint32(32, width, true)
  av.setUint32(36, height, true)

  const vStrh = new Uint8Array(56)
  for (let i = 0; i < 4; i++) vStrh[i] = 'vids'.charCodeAt(i)
  for (let i = 0; i < 4; i++) vStrh[4 + i] = 'IV50'.charCodeAt(i)

  const aStrh = new Uint8Array(56)
  for (let i = 0; i < 4; i++) aStrh[i] = 'auds'.charCodeAt(i)

  const aStrf = new Uint8Array(18)
  const af = new DataView(aStrf.buffer)
  af.setUint16(0, 1, true)
  af.setUint16(2, 2, true)
  af.setUint32(4, 22050, true)
  af.setUint32(8, 88200, true)
  af.setUint16(12, 4, true)
  af.setUint16(14, 16, true)

  const hdrl = list('hdrl', [
    chunk('avih', avih),
    list('strl', [chunk('strh', vStrh)]),
    list('strl', [chunk('strh', aStrh), chunk('strf', aStrf)]),
  ])
  const half = Math.floor(pcm.byteLength / 2)
  const movi = list('movi', [
    chunk('00dc', new Uint8Array([1, 2, 3, 4])),
    chunk('01wb', pcm.subarray(0, half)),
    chunk('01wb', pcm.subarray(half)),
  ])
  const riffBodyLen = 4 + hdrl.byteLength + movi.byteLength
  const avi = new Uint8Array(8 + riffBodyLen)
  for (let i = 0; i < 4; i++) avi[i] = 'RIFF'.charCodeAt(i)
  new DataView(avi.buffer).setUint32(4, riffBodyLen, true)
  for (let i = 0; i < 4; i++) avi[8 + i] = 'AVI '.charCodeAt(i)
  avi.set(hdrl, 12)
  avi.set(movi, 12 + hdrl.byteLength)
  return avi
}

describe('original Settlers III media decoders (S3-005)', () => {
  test('decodes all 119 sound groups, multi-variant entries, and odd-length PCM cleanly and writes valid RIFF WAV', () => {
    const groups = Array.from({ length: 119 }, (_, id) => [
      { channels: 1, sampleRate: 22050, bitsPerSample: 16, pcm: new Uint8Array(id === 118 ? 11 : 16).fill((id + 1) & 0xFF) },
      ...(id === 35 ? [{ channels: 1, sampleRate: 22050, bitsPerSample: 16, pcm: new Uint8Array(12).fill(0x42) }] : []),
    ])
    const bankBytes = encodeSoundBank(groups)
    const decoded = decodeSoundBank(bankBytes)
    expect(decoded.groupCount).toBe(119)
    expect(decoded.groups[0]!.name).toBe('woodcutter')
    expect(decoded.groups[35]!.variants).toHaveLength(2)
    expect(decoded.groups[113]!.name).toBe('amazon-death')
    // Odd-length 16-bit PCM (11 bytes) trims cleanly to even 10-byte sample alignment.
    expect(decoded.groups[118]!.variants[0]!.pcm.byteLength).toBe(10)

    const wav = encodePcmWav(decoded.groups[0]!.variants[0]!)
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF')
    expect(String.fromCharCode(...wav.subarray(8, 12))).toBe('WAVE')
    expect(wav.byteLength).toBe(44 + 16)
  })

  test('rejects malformed, truncated, and bad-signature SND banks with structured MediaDecodeError', () => {
    expect(() => decodeSoundBank(new Uint8Array(10))).toThrow(MediaDecodeError)
    const badSig = new Uint8Array(64)
    expect(() => decodeSoundBank(badSig)).toThrow(/Invalid SND signature/)
  })

  test('decodes original RIFF AVI cinematics (avih, IV50 video FourCC, interleaved 01wb PCM audio)', () => {
    const pcm = new Uint8Array([1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 6, 0, 7, 0, 8, 0])
    const avi = buildSyntheticAvi(320, 240, 2250, pcm)
    const decoded = decodeOriginalAvi(avi)
    expect(decoded.width).toBe(320)
    expect(decoded.height).toBe(240)
    expect(decoded.fps).toBe(25)
    expect(decoded.totalFrames).toBe(2250)
    expect(decoded.videoFourCC).toBe('IV50')
    expect(decoded.audioChunks).toBe(2)
    expect(decoded.audio?.channels).toBe(2)
    expect(decoded.audio?.sampleRate).toBe(22050)
    expect(Array.from(decoded.audio!.pcm)).toEqual(Array.from(pcm))

    expect(() => decodeOriginalAvi(new Uint8Array([0, 1, 2, 3]))).toThrow(MediaDecodeError)
  })

  test('decodes Windows-1252 / Latin-1 quest strings and accurately reports missing media categories', () => {
    // "König – €5" with null terminator and trailing garbage.
    const bytes = new Uint8Array([0x4B, 0xF6, 0x6E, 0x69, 0x67, 0x20, 0x96, 0x20, 0x80, 0x35, 0x00, 0x58, 0x58])
    expect(decodeOriginalText(bytes)).toBe('König – €5')

    const missingAll = auditOriginalMediaInventory([])
    expect(missingAll.complete).toBe(false)
    expect(missingAll.missing.some(m => m.path === 'snd/siedler3_00.dat' && m.required)).toBe(true)

    const demoOnly = auditOriginalMediaInventory(['Snd\\Siedler3_00.dat'])
    expect(demoOnly.complete).toBe(true)
    expect(demoOnly.missing.some(m => m.category === 'music')).toBe(true)
    expect(demoOnly.missing.some(m => m.category === 'cinematic')).toBe(true)
  })

  test('decodes the real locally imported Siedler3_00.dat and secondary Siedler3_01.dat sound banks when present on disk', () => {
    const candidates = [
      resolve(import.meta.dir, '../../storage/reference/demo/Snd/Siedler3_00.dat'),
      resolve(import.meta.dir, '../../storage/framework/runtime/s3-demo/Snd/Siedler3_00.dat'),
      resolve(import.meta.dir, '../../storage/framework/runtime/original-demo/Snd/Siedler3_00.dat'),
    ]
    const found = candidates.find(p => existsSync(p))
    if (!found) return
    const decoded = decodeSoundBank(new Uint8Array(readFileSync(found)))
    expect(decoded.groupCount).toBeGreaterThanOrEqual(118)
    expect(decoded.groups[0]!.variants.length).toBeGreaterThan(0)
    const secondary = found.replace('Siedler3_00.dat', 'Siedler3_01.dat')
    if (existsSync(secondary)) {
      const bank01 = decodeSoundBank(new Uint8Array(readFileSync(secondary)))
      expect(bank01.groupCount).toBe(1)
      expect(bank01.groups[0]!.variants.length).toBe(2)
      expect(bank01.groups[0]!.variants[0]!.sampleRate).toBe(44100)
    }
  })
})
