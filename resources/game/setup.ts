import { MAP_LIMITS } from '../../scripts/lib/s3-map'

export { MAX_MAP_SEED, parseMapSeed, validateMapSeed } from '@stacksjs/ts-game-engine/generation/seeds'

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
