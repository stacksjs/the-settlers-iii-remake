import { MAX_SAVE_BYTES } from './engine/save'

export function storageFull(error: unknown): boolean {
  return error instanceof Error && (error.name === 'QuotaExceededError' || /quota/i.test(error.message))
}

/** Store gzip only on hosts that can also read it. The digest always covers
 * the original text, independent of compressor and browser versions. */
export async function compressSave(text: string, signal: AbortSignal): Promise<string | null> {
  signal.throwIfAborted()
  if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') return null
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'), { signal })
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  signal.throwIfAborted()
  if (Math.ceil(bytes.length / 3) * 4 >= text.length) return null
  if (typeof (bytes as Uint8Array & { toBase64?: () => string }).toBase64 === 'function')
    return (bytes as Uint8Array & { toBase64: () => string }).toBase64()
  let binary = ''
  for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(binary)
}

export async function decompressSave(gzip: string, signal: AbortSignal): Promise<string | null> {
  signal.throwIfAborted()
  if (typeof gzip !== 'string' || gzip.length > MAX_SAVE_BYTES) return null
  try {
    const raw = atob(gzip)
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'), { signal })
    const reader = stream.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    let text = ''
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        text += decoder.decode(chunk.value, { stream: true })
        if (text.length > MAX_SAVE_BYTES) return null
      }
      signal.throwIfAborted()
      return text + decoder.decode()
    }
    finally { await reader.cancel() }
  }
  catch { signal.throwIfAborted(); return null }
}
