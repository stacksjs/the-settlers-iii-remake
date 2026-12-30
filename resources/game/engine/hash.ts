// Pure TypeScript digests shared by the browser, Bun server and native hosts, so
// rules identities and state checksums never depend on a platform crypto API.
const K = Uint32Array.from([
  0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5, 0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
  0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA, 0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
  0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85, 0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
  0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3, 0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
])

const ENCODER = new TextEncoder()
const W = new Uint32Array(64)
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))
let shaScratch = new Uint8Array(0)
const BUN_CRYPTO: (new (alg: 'sha256') => { update: (data: Uint8Array | string) => unknown, digest: (enc: 'hex') => string }) | null
  = typeof (globalThis as { Bun?: { CryptoHasher?: unknown } }).Bun?.CryptoHasher === 'function'
    ? (globalThis as unknown as { Bun: { CryptoHasher: new (alg: 'sha256') => { update: (data: Uint8Array | string) => unknown, digest: (enc: 'hex') => string } } }).Bun.CryptoHasher
    : null

function hex32(n: number): string {
  return HEX[(n >>> 24) & 255]! + HEX[(n >>> 16) & 255]! + HEX[(n >>> 8) & 255]! + HEX[n & 255]!
}

export function sha256(input: Uint8Array | string): string {
  if (BUN_CRYPTO) {
    const hasher = new BUN_CRYPTO('sha256')
    hasher.update(input)
    return hasher.digest('hex')
  }
  const bytes = typeof input === 'string' ? ENCODER.encode(input) : input
  const byteLen = bytes.length
  const length = ((byteLen + 9 + 63) >> 6) << 6
  if (shaScratch.length < length) shaScratch = new Uint8Array(length)
  const data = shaScratch
  data.set(bytes)
  data.fill(0, byteLen, length)
  data[byteLen] = 0x80
  const bitHi = Math.floor(byteLen / 0x20000000)
  const bitLo = (byteLen << 3) >>> 0
  data[length - 8] = (bitHi >>> 24) & 255
  data[length - 7] = (bitHi >>> 16) & 255
  data[length - 6] = (bitHi >>> 8) & 255
  data[length - 5] = bitHi & 255
  data[length - 4] = (bitLo >>> 24) & 255
  data[length - 3] = (bitLo >>> 16) & 255
  data[length - 2] = (bitLo >>> 8) & 255
  data[length - 1] = bitLo & 255

  let h0 = 0x6A09E667, h1 = 0xBB67AE85, h2 = 0x3C6EF372, h3 = 0xA54FF53A
  let h4 = 0x510E527F, h5 = 0x9B05688C, h6 = 0x1F83D9AB, h7 = 0x5BE0CD19
  const w = W, k = K
  for (let offset = 0; offset < length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const j = offset + (i << 2)
      w[i] = ((data[j]! << 24) | (data[j + 1]! << 16) | (data[j + 2]! << 8) | data[j + 3]!) >>> 0
    }
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!, b = w[i - 2]!
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10)
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, m = h7
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
      const ch = (e & f) ^ (~e & g)
      const t1 = (m + S1 + ch + k[i]! + w[i]!) >>> 0
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const t2 = (S0 + maj) >>> 0
      m = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + m) >>> 0
  }
  return hex32(h0) + hex32(h1) + hex32(h2) + hex32(h3) + hex32(h4) + hex32(h5) + hex32(h6) + hex32(h7)
}

function quoteCanonical(s: string): string {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x20 || c === 0x22 || c === 0x5C || c >= 0xD800) return JSON.stringify(s)
  }
  return `"${s}"`
}

function writeCanonical(value: unknown, out: string[]): void {
  if (value === null) { out.push('null'); return }
  const kind = typeof value
  if (kind === 'number') {
    if (!Number.isFinite(value as number)) throw new TypeError('Canonical values must be finite')
    out.push(String(value))
    return
  }
  if (kind === 'string') { out.push(quoteCanonical(value as string)); return }
  if (kind === 'boolean') { out.push(value ? 'true' : 'false'); return }
  if (kind !== 'object') { out.push('null'); return }
  if (ArrayBuffer.isView(value)) {
    const view = value as unknown as ArrayLike<number>
    out.push('[')
    for (let i = 0; i < view.length; i++) {
      if (i > 0) out.push(',')
      out.push(String(view[i]!))
    }
    out.push(']')
    return
  }
  if (Array.isArray(value)) {
    out.push('[')
    for (let i = 0; i < value.length; i++) {
      if (i > 0) out.push(',')
      writeCanonical(value[i], out)
    }
    out.push(']')
    return
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj)
  if (keys.length > 1) keys.sort()
  out.push('{')
  let first = true
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!, member = obj[key]
    if (member === undefined) continue
    if (!first) out.push(',')
    first = false
    out.push(quoteCanonical(key), ':')
    writeCanonical(member, out)
  }
  out.push('}')
}

/** Canonical JSON: object keys sorted, typed arrays as plain arrays, no undefined members. */
export function canonical(value: unknown): string {
  const out: string[] = []
  writeCanonical(value, out)
  return out.join('')
}

export const digest = (value: unknown): string => sha256(canonical(value))
