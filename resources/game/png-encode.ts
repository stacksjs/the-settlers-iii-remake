/**
 * Zero-dependency pure-TypeScript PNG encoder for `0xAARRGGBB` native Craft
 * `<RenderSurface>` framebuffers. Uses uncompressed zlib stored blocks written
 * directly into a single PNG output buffer with chunked RFC 1950 Adler-32 and
 * native Base64 encoding so it runs deterministically and at native speed in
 * browsers, Bun, and headless JS runtimes.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[n] = c >>> 0
  }
  return table
})()

const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const PNG_IEND = new Uint8Array([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130])
const MAX_ZLIB_BLOCK = 65535
const ADLER_MOD = 65521
const ADLER_NMAX = 5552

function crc32Range(bytes: Uint8Array, start: number, end: number): number {
  let c = 0xFFFFFFFF
  for (let i = start; i < end; i++) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xFF]! ^ (c >>> 8)
  }
  return (c ^ 0xFFFFFFFF) >>> 0
}

function writeU32BE(out: Uint8Array, offset: number, value: number): void {
  out[offset] = (value >>> 24) & 0xFF
  out[offset + 1] = (value >>> 16) & 0xFF
  out[offset + 2] = (value >>> 8) & 0xFF
  out[offset + 3] = value & 0xFF
}

let cachedIhdrW = 0
let cachedIhdrH = 0
const cachedIhdr = new Uint8Array(25)

function ihdrChunkFor(width: number, height: number): Uint8Array {
  if (width !== cachedIhdrW || height !== cachedIhdrH) {
    writeU32BE(cachedIhdr, 0, 13)
    cachedIhdr[4] = 73 // I
    cachedIhdr[5] = 72 // H
    cachedIhdr[6] = 68 // D
    cachedIhdr[7] = 82 // R
    writeU32BE(cachedIhdr, 8, width)
    writeU32BE(cachedIhdr, 12, height)
    cachedIhdr[16] = 8 // 8-bit depth
    cachedIhdr[17] = 6 // RGBA
    cachedIhdr[18] = 0
    cachedIhdr[19] = 0
    cachedIhdr[20] = 0
    writeU32BE(cachedIhdr, 21, crc32Range(cachedIhdr, 4, 21))
    cachedIhdrW = width
    cachedIhdrH = height
  }
  return cachedIhdr
}

function encodeInto(pixels: Uint32Array, width: number, height: number, out: Uint8Array): number {
  const stride = 1 + width * 4
  const rawLen = stride * height
  const blockCount = Math.max(1, Math.ceil(rawLen / MAX_ZLIB_BLOCK))
  const zlibLen = 2 + rawLen + blockCount * 5 + 4

  out.set(PNG_SIG, 0)
  out.set(ihdrChunkFor(width, height), 8)

  const idatStart = 33
  writeU32BE(out, idatStart, zlibLen)
  out[idatStart + 4] = 73 // I
  out[idatStart + 5] = 68 // D
  out[idatStart + 6] = 65 // A
  out[idatStart + 7] = 84 // T
  out[idatStart + 8] = 0x78
  out[idatStart + 9] = 0x01

  let pos = idatStart + 10
  let rawRem = rawLen
  let blockRem = 0
  let a = 1
  let b = 0
  let adlerRem = ADLER_NMAX

  const openBlock = (): void => {
    const len = rawRem < MAX_ZLIB_BLOCK ? rawRem : MAX_ZLIB_BLOCK
    rawRem -= len
    out[pos++] = rawRem === 0 ? 1 : 0
    out[pos++] = len & 0xFF
    out[pos++] = (len >>> 8) & 0xFF
    const nlen = (~len) & 0xFFFF
    out[pos++] = nlen & 0xFF
    out[pos++] = (nlen >>> 8) & 0xFF
    blockRem = len
  }

  for (let y = 0; y < height; y++) {
    if (blockRem === 0) openBlock()
    out[pos++] = 0 // PNG filter type 0 (None)
    blockRem--
    b += a
    if (--adlerRem === 0) {
      a %= ADLER_MOD
      b %= ADLER_MOD
      adlerRem = ADLER_NMAX
    }

    const rowIn = y * width
    let x = 0
    while (x < width) {
      if (blockRem === 0) openBlock()
      const pixelsLeft = width - x
      const blockPixels = blockRem >>> 2
      const adlerPixels = adlerRem >>> 2
      let run = pixelsLeft < blockPixels ? pixelsLeft : blockPixels
      if (adlerPixels < run) run = adlerPixels
      if (run > 0) {
        const endX = x + run
        for (; x < endX; x++) {
          const argb = pixels[rowIn + x]!
          const r = (argb >>> 16) & 0xFF
          const g = (argb >>> 8) & 0xFF
          const bl = argb & 0xFF
          const al = (argb >>> 24) & 0xFF
          out[pos++] = r
          out[pos++] = g
          out[pos++] = bl
          out[pos++] = al
          a += r; b += a
          a += g; b += a
          a += bl; b += a
          a += al; b += a
        }
        const bytesWritten = run << 2
        blockRem -= bytesWritten
        adlerRem -= bytesWritten
        if (adlerRem < 4) {
          a %= ADLER_MOD
          b %= ADLER_MOD
          adlerRem = ADLER_NMAX
        }
      }
      else {
        const argb = pixels[rowIn + x]!
        x++
        const c0 = (argb >>> 16) & 0xFF
        const c1 = (argb >>> 8) & 0xFF
        const c2 = argb & 0xFF
        const c3 = (argb >>> 24) & 0xFF
        if (blockRem === 0) openBlock()
        out[pos++] = c0; blockRem--; a += c0; b += a
        if (blockRem === 0) openBlock()
        out[pos++] = c1; blockRem--; a += c1; b += a
        if (blockRem === 0) openBlock()
        out[pos++] = c2; blockRem--; a += c2; b += a
        if (blockRem === 0) openBlock()
        out[pos++] = c3; blockRem--; a += c3; b += a
        adlerRem -= 4
        if (adlerRem < 4) {
          a %= ADLER_MOD
          b %= ADLER_MOD
          adlerRem = ADLER_NMAX
        }
      }
    }
  }

  a %= ADLER_MOD
  b %= ADLER_MOD
  writeU32BE(out, pos, ((b << 16) | a) >>> 0)
  pos += 4

  writeU32BE(out, pos, crc32Range(out, idatStart + 4, pos))
  pos += 4

  out.set(PNG_IEND, pos)
  return pos + 12
}

function pngByteLength(width: number, height: number): number {
  const rawLen = (1 + width * 4) * height
  const blockCount = Math.max(1, Math.ceil(rawLen / MAX_ZLIB_BLOCK))
  const zlibLen = 2 + rawLen + blockCount * 5 + 4
  return 8 + 25 + 12 + zlibLen + 12
}

/** Encodes a `0xAARRGGBB` pixel framebuffer into a standard RGBA PNG byte buffer. */
export function encodeArgbFramebufferToPng(pixels: Uint32Array, width: number, height: number): Uint8Array {
  if (width <= 0 || height <= 0 || pixels.length < width * height) {
    throw new RangeError('Invalid framebuffer dimensions for PNG encoding')
  }
  const out = new Uint8Array(pngByteLength(width, height))
  encodeInto(pixels, width, height, out)
  return out
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function bytesToBase64(bytes: Uint8Array, length: number): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, length).toString('base64')
  }
  if (typeof btoa === 'function') {
    const CHUNK = 16384
    if (length <= CHUNK) {
      return btoa(String.fromCharCode(...bytes.subarray(0, length)))
    }
    const parts: string[] = []
    for (let i = 0; i < length; i += CHUNK) {
      const end = i + CHUNK < length ? i + CHUNK : length
      parts.push(String.fromCharCode(...bytes.subarray(i, end)))
    }
    return btoa(parts.join(''))
  }
  const parts: string[] = []
  for (let i = 0; i < length; i += 3) {
    const b0 = bytes[i]!
    const has1 = i + 1 < length
    const has2 = i + 2 < length
    const b1 = has1 ? bytes[i + 1]! : 0
    const b2 = has2 ? bytes[i + 2]! : 0
    const n = (b0 << 16) | (b1 << 8) | b2
    parts.push(
      B64_CHARS[(n >>> 18) & 63]!
      + B64_CHARS[(n >>> 12) & 63]!
      + (has1 ? B64_CHARS[(n >>> 6) & 63]! : '=')
      + (has2 ? B64_CHARS[n & 63]! : '='),
    )
  }
  return parts.join('')
}

let dataUrlPool = new Uint8Array(0)

/** Encodes a `0xAARRGGBB` native framebuffer into a `data:image/png;base64,...` URL. */
export function encodeArgbFramebufferToPngDataUrl(pixels: Uint32Array, width: number, height: number): string {
  if (width <= 0 || height <= 0 || pixels.length < width * height) {
    throw new RangeError('Invalid framebuffer dimensions for PNG encoding')
  }
  const totalLen = pngByteLength(width, height)
  if (dataUrlPool.length < totalLen) dataUrlPool = new Uint8Array(totalLen)
  const written = encodeInto(pixels, width, height, dataUrlPool)
  return `data:image/png;base64,${bytesToBase64(dataUrlPool, written)}`
}
