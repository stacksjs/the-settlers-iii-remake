/**
 * Records a short shareable WebM highlight clip directly from a live game or replay canvas.
 * Gracefully returns null on browsers without `captureStream` / `MediaRecorder`.
 */

export interface HighlightClipResult {
  blob: Blob
  url: string
  mimeType: string
  durationMs: number
}

export function selectHighlightMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return null
  for (const candidate of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate
  }
  return null
}

export async function recordCanvasHighlightClip(
  canvas: HTMLCanvasElement | null,
  durationMs = 6000,
  fps = 30,
): Promise<HighlightClipResult | null> {
  if (!canvas || typeof canvas.captureStream !== 'function') return null
  const mimeType = selectHighlightMimeType()
  if (!mimeType) return null
  const clampedMs = Math.max(1500, Math.min(12000, Math.round(durationMs)))
  const stream = canvas.captureStream(fps)
  const chunks: Blob[] = []
  return new Promise<HighlightClipResult | null>(resolve => {
    try {
      const recorder = new MediaRecorder(stream, { mimeType })
      recorder.ondataavailable = ev => { if (ev.data && ev.data.size > 0) chunks.push(ev.data) }
      recorder.onerror = () => {
        for (const t of stream.getTracks()) t.stop()
        resolve(null)
      }
      recorder.onstop = () => {
        for (const t of stream.getTracks()) t.stop()
        if (!chunks.length) { resolve(null); return }
        const blob = new Blob(chunks, { type: mimeType })
        resolve({ blob, url: URL.createObjectURL(blob), mimeType, durationMs: clampedMs })
      }
      recorder.start(250)
      setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop()
      }, clampedMs)
    }
    catch {
      for (const t of stream.getTracks()) t.stop()
      resolve(null)
    }
  })
}
