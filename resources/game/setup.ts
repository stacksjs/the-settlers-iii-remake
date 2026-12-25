import { MAP_LIMITS } from '../../scripts/lib/s3-map'

export const MAX_MAP_SEED = 0xFFFFFFFF
const SEED_ERROR = 'Map seed must be a whole number from 0 to 4294967295.'

export function validateMapSeed(seed: number): number {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > MAX_MAP_SEED) throw new RangeError(SEED_ERROR)
  return seed
}

/** An empty draft keeps random map selection. Canonical unsigned seeds avoid aliases. */
export function parseMapSeed(draft: string): number | undefined {
  const value = draft.trim()
  if (!value) return undefined
  if (!/^\d+$/.test(value)) throw new RangeError(SEED_ERROR)
  return validateMapSeed(Number(value))
}

/** Only the last launch in the still-open setup dialog may replace the settlement. */
export function createMapLaunch() {
  let active: AbortController | undefined
  function cancel(): void {
    active?.abort()
    active = undefined
  }
  return {
    cancel,
    begin(): AbortSignal {
      cancel()
      active = new AbortController()
      return active.signal
    },
  }
}

export async function readMapFile(file: Pick<File, 'size' | 'arrayBuffer'>, signal: AbortSignal): Promise<Uint8Array | null> {
  if (file.size > MAP_LIMITS.maxBytes) throw new RangeError(`Choose a map no larger than ${MAP_LIMITS.maxBytes / 1024 / 1024} MiB.`)
  const bytes = await file.arrayBuffer()
  return signal.aborted ? null : new Uint8Array(bytes)
}
