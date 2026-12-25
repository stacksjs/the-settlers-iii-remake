import { afterEach, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifiedDownload } from '../../scripts/lib/verified-download'

const directories: string[] = []
afterEach(async () => {
  await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

test('a fresh download verifies written bytes and cached archives do not fetch again', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const path = join(directory, 'demo.exe'), body = 'verified demo fixture'
  const hash = new Bun.CryptoHasher('sha256').update(body).digest('hex')
  let requests = 0
  const server = Bun.serve({ port: 0, fetch: () => { requests++; return new Response(body) } })
  try {
    await expect(verifiedDownload(path, server.url.href, hash, { offline: true })).rejects.toThrow('Offline import requires the cached demo archive')
    expect(requests).toBe(0)
    await verifiedDownload(path, server.url.href, hash)
    expect(await readFile(path, 'utf8')).toBe(body)
    await verifiedDownload(path, server.url.href, hash, { offline: true })
    expect(requests).toBe(1)
  }
  finally { server.stop(true) }
})

test('checksum failures reject untrusted downloads and cached data', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const path = join(directory, 'demo.exe'), hash = '0'.repeat(64)
  const server = Bun.serve({ port: 0, fetch: () => new Response('untrusted bytes') })
  try {
    await expect(verifiedDownload(path, server.url.href, hash)).rejects.toThrow('Demo checksum')
    expect(await Bun.file(path).exists()).toBe(false)
    await Bun.write(path, 'corrupt cached archive')
    await expect(verifiedDownload(path, server.url.href, hash)).rejects.toThrow('Demo checksum')
  }
  finally { server.stop(true) }
})

test('a transient original-host server error retries the same URL before verifying and publishing bytes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const path = join(directory, 'demo.exe'), body = 'verified retry fixture', hash = Bun.SHA256.hash(body, 'hex')
  let requests = 0
  const server = Bun.serve({ port: 0, fetch: () => ++requests === 1 ? new Response('Temporary host error', { status: 500 }) : new Response(body) })
  try {
    await verifiedDownload(path, server.url.href, hash)
    expect(requests).toBe(2)
    expect(await readFile(path, 'utf8')).toBe(body)
  }
  finally { server.stop(true) }
})

test('persistent server errors are bounded and never publish an archive', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const path = join(directory, 'demo.exe')
  let requests = 0
  const server = Bun.serve({ port: 0, fetch: () => { requests++; return new Response('Unavailable', { status: 503 }) } })
  try {
    await expect(verifiedDownload(path, server.url.href, '0'.repeat(64))).rejects.toThrow('Demo download failed: 503')
    expect(requests).toBe(3)
    expect(await Bun.file(path).exists()).toBe(false)
  }
  finally { server.stop(true) }
})

test('permanent errors and invalid successful bytes do not receive retry acceptance', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  for (const status of [403, 404, 200]) {
    let requests = 0
    const path = join(directory, `${status}.exe`), server = Bun.serve({ port: 0, fetch: () => { requests++; return new Response('invalid bytes', { status }) } })
    try {
      await expect(verifiedDownload(path, server.url.href, '0'.repeat(64))).rejects.toThrow(status === 200 ? 'Demo checksum' : `Demo download failed: ${status}`)
      expect(requests).toBe(1)
      expect(await Bun.file(path).exists()).toBe(false)
    }
    finally { server.stop(true) }
  }
})

test('a stalled partial response retries without publishing or combining its incomplete bytes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const path = join(directory, 'demo.exe'), body = 'complete original fixture', hash = Bun.SHA256.hash(body, 'hex')
  let requests = 0, partialPublished = false, canceled = false
  const server = Bun.serve({ port: 0, async fetch() {
    if (++requests > 1) {
      partialPublished = await Bun.file(path).exists()
      return new Response(body)
    }
    return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('partial')) }, cancel() { canceled = true } }))
  } })
  // A caller may shorten the inactivity policy. All time and HTTP are real;
  // the production overall deadline and three-attempt cap remain unchanged.
  const download = verifiedDownload(path, server.url.href, hash, { idleTimeoutMs: 100 })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([download, new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('Stalled transfer did not recover')), 3000) })])
    expect(requests).toBe(2)
    expect(canceled).toBe(true)
    expect(partialPublished).toBe(false)
    expect(await readFile(path, 'utf8')).toBe(body)
  }
  finally { clearTimeout(timer); server.stop(true); await download.catch(() => {}) }
})

test('a stalled response header retries within the same bounded transfer policy', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const path = join(directory, 'demo.exe'), body = 'verified after stalled headers'
  let requests = 0
  const server = Bun.serve({ port: 0, fetch: () => ++requests === 1 ? new Promise<Response>(() => {}) : new Response(body) })
  try {
    await verifiedDownload(path, server.url.href, Bun.SHA256.hash(body, 'hex'), { idleTimeoutMs: 100 })
    expect(requests).toBe(2)
    expect(await readFile(path, 'utf8')).toBe(body)
  }
  finally { server.stop(true) }
})

test('steady byte progress can take longer than the inactivity window without restarting', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const path = join(directory, 'demo.exe'), body = 'abcdefghij'
  let requests = 0, timer: ReturnType<typeof setInterval> | undefined
  const server = Bun.serve({ port: 0, fetch() {
    requests++
    return new Response(new ReadableStream({ start(controller) {
      let position = 0
      timer = setInterval(() => {
        controller.enqueue(new TextEncoder().encode(body[position++]!))
        if (position === body.length) { clearInterval(timer); controller.close() }
      }, 25)
    }, cancel() { clearInterval(timer) } }))
  } })
  try {
    await verifiedDownload(path, server.url.href, Bun.SHA256.hash(body, 'hex'), { idleTimeoutMs: 100 })
    expect(requests).toBe(1)
    expect(await readFile(path, 'utf8')).toBe(body)
  }
  finally { clearInterval(timer); server.stop(true) }
})

test('persistent inactivity stops after three attempts and cannot publish partial bytes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const path = join(directory, 'demo.exe')
  let requests = 0
  const server = Bun.serve({ port: 0, fetch() {
    requests++
    return new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1])) } }))
  } })
  try {
    await expect(verifiedDownload(path, server.url.href, '0'.repeat(64), { idleTimeoutMs: 50 })).rejects.toThrow('stalled awaiting response body (1 bytes received)')
    expect(requests).toBe(3)
    expect(await Bun.file(path).exists()).toBe(false)
    for (const idleTimeoutMs of [0, -1, 1.5, 30001, Number.POSITIVE_INFINITY]) await expect(verifiedDownload(path, server.url.href, '0'.repeat(64), { idleTimeoutMs })).rejects.toThrow(RangeError)
    expect(requests).toBe(3)
  }
  finally { server.stop(true) }
})

// Acquisition receipts (#249). Every transfer below is real loopback HTTP; the
// receipt is read back from the file the failed run wrote.
interface ReceiptAttempt { ordinal: number, reason: string, attempt: { attempt: number, requestedOrigin: string | null } | null, response: { status: number, contentLength: number | null, responseOrigin: string | null } | null, bytesReceived: number, chunksReceived: number, headersElapsedMs: number | null, firstByteElapsedMs: number | null, maxInterChunkGapMs: number, buckets: unknown[] }
interface Receipt { schema: number, outcome: string, policy: { totalDeadlineMs: number, idleTimeoutMs: number, maxAttempts: number, backoffMs: number[] }, expectedSha256: string, attempts: ReceiptAttempt[] }

test('persistent server errors retain three bounded origin-only receipts and publish nothing', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const path = join(directory, 'demo.exe'), receiptPath = join(directory, 'receipt.json')
  const server = Bun.serve({ port: 0, fetch: () => new Response('Unavailable', { status: 503, headers: { 'x-secret': 'never-retained' } }) })
  try {
    const url = `http://user:pass@127.0.0.1:${server.port}/private/path/demo.exe?token=secret#fragment`
    await expect(verifiedDownload(path, url, '0'.repeat(64), { receiptPath })).rejects.toThrow('Demo download failed: 503')
    expect(await Bun.file(path).exists()).toBe(false)
    const text = await readFile(receiptPath, 'utf8'), receipt = JSON.parse(text) as Receipt
    expect(receipt.schema).toBe(1)
    expect(receipt.outcome).toBe('failed')
    expect(receipt.policy).toEqual({ totalDeadlineMs: 600000, idleTimeoutMs: 30000, maxAttempts: 3, backoffMs: [1000, 2000] })
    expect(receipt.expectedSha256).toBe('0'.repeat(64))
    expect(receipt.attempts.map(attempt => attempt.reason)).toEqual(['http-status', 'http-status', 'http-status'])
    for (const attempt of receipt.attempts) {
      expect(attempt.attempt?.requestedOrigin).toBe(`http://127.0.0.1:${server.port}`)
      expect(attempt.response?.responseOrigin).toBe(`http://127.0.0.1:${server.port}`)
      expect(attempt.response?.status).toBe(503)
      expect(attempt.response?.contentLength).toBe(11)
      expect(attempt.headersElapsedMs).not.toBeNull()
      expect(attempt.bytesReceived).toBe(0)
      expect(attempt.buckets).toHaveLength(12)
    }
    for (const secret of ['user', 'pass', 'private', 'token', 'secret', 'fragment', 'Unavailable', 'never-retained']) expect(text).not.toContain(secret)
  }
  finally { server.stop(true) }
})

test('a stalled body is retained as an idle receipt, and the later success as a recovery that still publishes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const path = join(directory, 'demo.exe'), receiptPath = join(directory, 'receipt.json'), body = 'complete original fixture'
  let requests = 0
  const server = Bun.serve({ port: 0, fetch: () => ++requests > 1 ? new Response(body) : new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('partial')) } })) })
  try {
    await verifiedDownload(path, server.url.href, Bun.SHA256.hash(body, 'hex'), { idleTimeoutMs: 100, receiptPath })
    expect(await readFile(path, 'utf8')).toBe(body)
    const receipt = JSON.parse(await readFile(receiptPath, 'utf8')) as Receipt
    expect(receipt.outcome).toBe('recovered')
    expect(receipt.policy.idleTimeoutMs).toBe(100)
    expect(receipt.attempts).toHaveLength(1)
    const [stalled] = receipt.attempts
    expect(stalled!.reason).toBe('idle')
    expect(stalled!.ordinal).toBe(1)
    expect(stalled!.attempt?.attempt).toBe(1)
    expect(stalled!.response?.status).toBe(200)
    expect(stalled!.response?.contentLength).toBeNull()
    expect(stalled!.bytesReceived).toBe(7)
    expect(stalled!.chunksReceived).toBe(1)
    expect(stalled!.firstByteElapsedMs).not.toBeNull()
  }
  finally { server.stop(true) }
})

test('stalled headers and a checksum mismatch are told apart, and a clean or cached acquisition writes no receipt', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'settlers-verified-download-'))
  directories.push(directory)
  const receiptPath = join(directory, 'receipt.json'), body = 'verified demo fixture'
  let requests = 0
  const stalled = Bun.serve({ port: 0, fetch: () => { requests++; return new Promise<Response>(() => {}) } })
  try {
    await expect(verifiedDownload(join(directory, 'stalled.exe'), stalled.url.href, '0'.repeat(64), { idleTimeoutMs: 50, receiptPath })).rejects.toThrow('stalled awaiting response headers')
    expect(requests).toBe(3)
    const receipt = JSON.parse(await readFile(receiptPath, 'utf8')) as Receipt
    expect(receipt.attempts.map(attempt => attempt.reason)).toEqual(['idle', 'idle', 'idle'])
    expect(receipt.attempts.map(attempt => attempt.ordinal)).toEqual([1, 2, 3])
    for (const attempt of receipt.attempts) { expect(attempt.response).toBeNull(); expect(attempt.headersElapsedMs).toBeNull() }
  }
  finally { stalled.stop(true) }
  await rm(receiptPath)
  const server = Bun.serve({ port: 0, fetch: () => new Response(body) })
  try {
    const path = join(directory, 'demo.exe')
    await expect(verifiedDownload(path, server.url.href, '0'.repeat(64), { receiptPath })).rejects.toThrow('Demo checksum')
    expect(await Bun.file(path).exists()).toBe(false)
    const mismatch = JSON.parse(await readFile(receiptPath, 'utf8')) as Receipt
    expect(mismatch.outcome).toBe('failed')
    expect(mismatch.attempts).toHaveLength(1)
    expect(mismatch.attempts[0]!.reason).toBe('checksum')
    expect(mismatch.attempts[0]!.ordinal).toBe(1)
    expect(mismatch.attempts[0]!.bytesReceived).toBe(body.length)
    expect(mismatch.attempts[0]!.response?.contentLength).toBe(body.length)
    await rm(receiptPath)
    await verifiedDownload(path, server.url.href, Bun.SHA256.hash(body, 'hex'), { receiptPath })
    await verifiedDownload(path, server.url.href, Bun.SHA256.hash(body, 'hex'), { receiptPath })
    expect(await Bun.file(receiptPath).exists()).toBe(false)
    // An unwritable receipt location never changes the acquisition's own outcome.
    await expect(verifiedDownload(join(directory, 'other.exe'), server.url.href, '0'.repeat(64), { receiptPath: join(directory, 'demo.exe', 'receipt.json') })).rejects.toThrow('Demo checksum')
  }
  finally { server.stop(true) }
})
