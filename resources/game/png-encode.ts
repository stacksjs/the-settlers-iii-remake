/**
 * Zero-dependency pure-TypeScript PNG encoder for `0xAARRGGBB` native Craft
 * `<RenderSurface>` framebuffers. Uses uncompressed zlib stored blocks so it
 * runs deterministically in browsers, Bun, and headless native JS runtimes
 * without needing HTMLCanvasElement or CompressionStream.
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

function crc32(bytes: Uint8Array): number {
  let c = 0xFFFFFFFF
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xFF]! ^ (c >>> 8)
  }
  return (c ^ 0xFFFFFFFF) >>> 0
}

function adler32(bytes: Uint8Array): number {
  let a = 1
  let b = 0
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

function writeU32BE(out: Uint8Array, offset: number, value: number): void {
  out[offset] = (value >>> 24) & 0xFF
  out[offset + 1] = (value >>> 16) & 0xFF
  out[offset + 2] = (value >>> 8) & 0xFF
  out[offset + 3] = value & 0xFF
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length)
  writeU32BE(chunk, 0, data.length)
  chunk[4] = type.charCodeAt(0)
  chunk[5] = type.charCodeAt(1)
  chunk[6] = type.charCodeAt(2)
  chunk[7] = type.charCodeAt(3)
  chunk.set(data, 8)
  const crc = crc32(chunk.subarray(4, 8 + data.length))
  writeU32BE(chunk, 8 + data.length, crc)
  return chunk
}

function zlibStore(raw: Uint8Array): Uint8Array {
  const maxBlock = 65535
  const blockCount = Math.max(1, Math.ceil(raw.length / maxBlock))
  const out = new Uint8Array(2 + raw.length + blockCount * 5 + 4)
  out[0] = 0x78
  out[1] = 0x01
  let pos = 2
  let src = 0
  for (let i = 0; i < blockCount; i++) {
    const len = Math.min(maxBlock, raw.length - src)
    const isFinal = i === blockCount - 1 ? 1 : 0
    out[pos++] = isFinal
    out[pos++] = len & 0xFF
    out[pos++] = (len >>> 8) & 0xFF
    const nlen = (~len) & 0xFFFF
    out[pos++] = nlen & 0xFF
    out[pos++] = (nlen >>> 8) & 0xFF
    out.set(raw.subarray(src, src + len), pos)
    pos += len
    src += len
  }
  writeU32BE(out, pos, adler32(raw))
  return out
}

/** Encodes a `0xAARRGGBB` pixel framebuffer into a standard RGBA PNG byte buffer. */
export function encodeArgbFramebufferToPng(pixels: Uint32Array, width: number, height: number): Uint8Array {
  if (width <= 0 || height <= 0 || pixels.length < width * height) {
    throw new RangeError('Invalid framebuffer dimensions for PNG encoding')
  }
  const stride = 1 + width * 4
  const raw = new Uint8Array(stride * height)
  for (let y = 0; y < height; y++) {
    const rowOut = y * stride
    raw[rowOut] = 0 // PNG filter type 0 (None)
    const rowIn = y * width
    for (let x = 0; x < width; x++) {
      const argb = pixels[rowIn + x]!
      const p = rowOut + 1 + x * 4
      raw[p] = (argb >>> 16) & 0xFF
      raw[p + 1] = (argb >>> 8) & 0xFF
      raw[p + 2] = argb & 0xFF
      raw[p + 3] = (argb >>> 24) & 0xFF
    }
  }

  const ihdr = new Uint8Array(13)
  writeU32BE(ihdr, 0, width)
  writeU32BE(ihdr, 4, height)
  ihdr[8] = 8 // 8-bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  const cIhdr = makeChunk('IHDR', ihdr)
  const cIdat = makeChunk('IDAT', zlibStore(raw))
  const cIend = makeChunk('IEND', new Uint8Array(0))

  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length)
  let offset = 0
  png.set(sig, offset); offset += sig.length
  png.set(cIhdr, offset); offset += cIhdr.length
  png.set(cIdat, offset); offset += cIdat.length
  png.set(cIend, offset)
  return png
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function bytesToBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!
    const has1 = i + 1 < bytes.length
    const has2 = i + 2 < bytes.length
    const b1 = has1 ? bytes[i + 1]! : 0
    const b2 = has2 ? bytes[i + 2]! : 0
    const n = (b0 << 16) | (b1 << 8) | b2
    out += B64_CHARS[(n >>> 18) & 63]!
    out += B64_CHARS[(n >>> 12) & 63]!
    out += has1 ? B64_CHARS[(n >>> 6) & 63]! : '='
    out += has2 ? B64_CHARS[n & 63]! : '='
  }
  return out
}

/** Encodes a `0xAARRGGBB` native framebuffer into a `data:image/png;base64,...` URL. */
export function encodeArgbFramebufferToPngDataUrl(pixels: Uint32Array, width: number, height: number): string {
  const png = encodeArgbFramebufferToPng(pixels, width, height)
  return `data:image/png;base64,${bytesToBase64(png)}`
}
