import type { HttpTransferObservation, HttpTransferReason, HttpTransferReport } from '@stacksjs/http'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createHttpTransferObservation, fetchWithBudget } from '@stacksjs/http'

// The archive is 50 MB and archive.org often serves it below 200 KB/s, so two
// minutes failed healthy transfers. The idle limit still ends a stalled one.
const totalDeadlineMs = 600000, maxAttempts = 3

/**
 * What a failed acquisition leaves behind: one bounded report per attempt, at
 * most three. Each carries the sanitized request and response origins, status
 * and declared length, byte timing and twelve fixed ten-second buckets. No URL
 * path, query, fragment or credentials, no headers and no body bytes.
 */
export interface AcquisitionReceipt {
  schema: 1
  /** `recovered` when a later attempt verified and published; earlier failures stay recorded. */
  outcome: 'failed' | 'recovered'
  policy: { totalDeadlineMs: number, idleTimeoutMs: number, maxAttempts: number, backoffMs: number[] }
  expectedSha256: string
  /** `ordinal` counts this acquisition's attempts; the report's own `attempt` numbers one request's sends. */
  attempts: Array<HttpTransferReport & { ordinal: number }>
}

class IdleTransferError extends Error {}

class DownloadResponseError extends Error {
  constructor(readonly status: number) { super(`Demo download failed: ${status}`) }
}

/** Inactivity is measured between headers/received bytes, not total transfer time. */
async function transfer(url: string, deadline: AbortSignal, idleTimeoutMs: number, observation: HttpTransferObservation): Promise<ArrayBuffer> {
  const request = new AbortController(), signal = AbortSignal.any([deadline, request.signal])
  const started = performance.now()
  let phase = 'response headers', received = 0, timer: ReturnType<typeof setTimeout> | undefined
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let body: ReadableStream<Uint8Array> | null = null
  const watch = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => request.abort(new IdleTransferError(`Demo transfer stalled awaiting ${phase} (${received} bytes received)`)), idleTimeoutMs)
  }
  try {
    watch()
    // The observer reports origins, status and declared length only. With no
    // retries and the shared total as its header budget, this is the one
    // request `fetch` made before; the guards above still decide every outcome.
    const response = await fetchWithBudget(url, { signal, timeoutMs: totalDeadlineMs, retry: 0, observer: observation.observer })
    body = response.body
    if (!response.ok) throw new DownloadResponseError(response.status)
    phase = 'response body'; watch()
    reader = body?.getReader()
    if (!reader) return new ArrayBuffer(0)
    const chunks: Uint8Array[] = []
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      if (chunk.value.byteLength) { chunks.push(chunk.value); received += chunk.value.byteLength; observation.received(chunk.value.byteLength); watch() }
    }
    const bytes = new Uint8Array(received)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
    return bytes.buffer
  }
  catch (error) {
    if (deadline.aborted) throw new Error(`Demo total download deadline reached during ${phase} after ${received} bytes (${Math.round(performance.now() - started)}ms)`, { cause: error })
    throw error
  }
  finally {
    clearTimeout(timer)
    request.abort()
    try { if (reader) await reader.cancel(); else await body?.cancel() }
    catch { /* A transport failure can already have closed its reader. */ }
    reader?.releaseLock()
  }
}

/** Diagnostics never change an acquisition's outcome, so a receipt that cannot be written is dropped. */
async function retain(path: string | undefined, receipt: AcquisitionReceipt): Promise<void> {
  if (!path || !receipt.attempts.length) return
  try {
    await mkdir(dirname(path), { recursive: true })
    await Bun.write(path, `${JSON.stringify(receipt, null, 2)}\n`)
  }
  catch { /* The acquisition result stands on its own. */ }
}

/**
 * A caller may require a shorter idle window, but cannot extend either guard.
 * With `receiptPath`, an acquisition in which any attempt failed writes an
 * `AcquisitionReceipt` there; a clean or cached one writes nothing.
 */
export async function verifiedDownload(path: string, url: string, expectedSha256: string, options: { idleTimeoutMs?: number, receiptPath?: string, offline?: boolean } = {}): Promise<void> {
  const idleTimeoutMs = options.idleTimeoutMs ?? 30000
  if (!Number.isInteger(idleTimeoutMs) || idleTimeoutMs < 1 || idleTimeoutMs > 30000) throw new RangeError('Download inactivity timeout must be an integer from 1 to 30000 milliseconds')
  const file = Bun.file(path)
  const cached = await file.exists()
  if (!cached && options.offline) throw new Error('Offline import requires the cached demo archive in storage/reference.')
  const receipt: AcquisitionReceipt = { schema: 1, outcome: 'failed', policy: { totalDeadlineMs, idleTimeoutMs, maxAttempts, backoffMs: [1000, 2000] }, expectedSha256, attempts: [] }
  let bytes: ArrayBuffer, completed: HttpTransferObservation | undefined, ordinal = 0
  if (cached) bytes = await file.arrayBuffer()
  else {
    // One deadline covers every attempt; retries never relax byte verification.
    const signal = AbortSignal.timeout(totalDeadlineMs)
    for (let attempt = 0; ; attempt++) {
      const observation = createHttpTransferObservation()
      try { bytes = await transfer(url, signal, idleTimeoutMs, observation); signal.throwIfAborted(); completed = observation; ordinal = attempt + 1; break }
      catch (error) {
        const reason: HttpTransferReason = signal.aborted ? 'total-deadline' : error instanceof DownloadResponseError ? 'http-status' : error instanceof IdleTransferError ? 'idle' : 'transport'
        receipt.attempts.push({ ordinal: attempt + 1, ...observation.finish(reason) })
        const retryable = error instanceof DownloadResponseError ? [500, 502, 503, 504].includes(error.status) : !(error instanceof RangeError)
        if (signal.aborted || !retryable || attempt === maxAttempts - 1) { await retain(options.receiptPath, receipt); throw error }
        console.warn(`Original demo transfer attempt ${attempt + 1} failed; retrying within the original deadline: ${String(error)}`)
      }
      try {
        await delay(1000 * (attempt + 1), undefined, { signal })
        signal.throwIfAborted()
      }
      catch (error) { await retain(options.receiptPath, receipt); throw error }
    }
  }
  const actual = new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
  if (actual !== expectedSha256) {
    if (completed) receipt.attempts.push({ ordinal, ...completed.finish('checksum') })
    await retain(options.receiptPath, receipt)
    throw new Error(`Demo checksum does not match the pinned original (${bytes.byteLength} bytes, SHA-256 ${actual})`)
  }
  if (!cached) await Bun.write(path, bytes)
  receipt.outcome = 'recovered'
  await retain(options.receiptPath, receipt)
}
