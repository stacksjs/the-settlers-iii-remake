import type { Session } from './engine'
import { sha256 } from './engine/hash'
import { MAX_SAVE_BYTES } from './engine/save'
import { compressSave, decompressSave } from './save-compression'

export const HIGH_MEADOW_START = { id: 'high-meadow-v1', tick: 2049, checksum: '549f5e92' } as const

/** The editor places authored building sites on the first simulation tick.
 * High Meadow hands control to the player after a verified patrol sequence. */
export function isOpening(session: Session): boolean {
  const { tick, results } = session.state
  const { id } = session.identity.content
  if (id === HIGH_MEADOW_START.id)
    return tick === HIGH_MEADOW_START.tick && session.checksum() === HIGH_MEADOW_START.checksum
  if (tick === 0) return true
  return id === 'custom-scenario' && tick === 1 && results.length > 0
    && results.every(result => result.tick === 0 && result.type === 'build' && result.ok)
}

// Local controller metadata only. The simulation, network and replay formats
// do not carry a second world. A missing opening never prevents resuming play.
export interface RestartPoint { sha256: string, gzip?: string, text?: string }

export function readRestartPoint(local: unknown): RestartPoint | null {
  if (!local || typeof local !== 'object' || !('restart' in local)) return null
  const point = local.restart
  if (!point || typeof point !== 'object' || !('sha256' in point) || typeof point.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(point.sha256)) return null
  if ('gzip' in point && typeof point.gzip === 'string') return { sha256: point.sha256, gzip: point.gzip }
  if ('text' in point && typeof point.text === 'string') return { sha256: point.sha256, text: point.text }
  return null
}

export function captureRestartPoint(text: string): RestartPoint {
  return { text, sha256: sha256(text) }
}

export async function packRestartPoint(point: RestartPoint): Promise<void> {
  if (!point.text) return
  try {
    const gzip = await compressSave(point.text, new AbortController().signal)
    if (gzip) {
      point.gzip = gzip
      delete point.text
    }
  }
  catch { /* Keep the original snapshot when compression is unavailable. */ }
}

export async function openingText(point: RestartPoint | null, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  const text = point?.text ?? (point?.gzip && await decompressSave(point.gzip, signal))
  signal.throwIfAborted()
  if (!text || text.length > MAX_SAVE_BYTES || sha256(text) !== point?.sha256)
    throw new Error('The starting position is unavailable or damaged.')
  return text
}

/** Last resort when storage will take the current game but not its opening. */
export function withoutRestartPoint(text: string): string {
  if (!text.includes('"restart":')) return text
  try {
    const saved = JSON.parse(text)
    if (!readRestartPoint(saved?.local)) return text
    delete saved.local.restart
    return JSON.stringify(saved)
  }
  catch { return text }
}
