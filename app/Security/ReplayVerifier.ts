import { createReplayVerifier, PUBLISHED_RULES, type Replay } from '@stacksjs/ts-game-engine/simulation'

export interface VerifiedReplayResult {
  ok: boolean
  reason?: string
  ticks?: number
  durationSeconds?: number
  checksum?: string
}

const MAX_VERIFY_TICKS = 72_000 // 60 in-game minutes at 20 Hz

/**
 * Runs the authoritative deterministic TypeScript engine replay verifier on
 * submitted match recordings to reject forged or tampered client scores/outcomes.
 */
export function verifySubmittedReplayJson(rawJson: string): VerifiedReplayResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  }
  catch {
    return { ok: false, reason: 'Replay JSON is malformed.' }
  }
  const replay = parsed as Replay
  if (!replay || typeof replay !== 'object' || !Array.isArray(replay.checksums)) {
    return { ok: false, reason: 'Replay structure is invalid.' }
  }
  if (replay.checksums.length > MAX_VERIFY_TICKS) {
    return { ok: false, reason: 'Replay exceeds maximum server verification tick budget.' }
  }
  let verifier: ReturnType<typeof createReplayVerifier> | null = null
  try {
    verifier = createReplayVerifier(replay, PUBLISHED_RULES)
    const step = 600
    let prog = verifier.progress()
    while (!prog.result && !prog.disposed) {
      verifier.advance(step)
      prog = verifier.progress()
    }
    const res = prog.result
    if (!res || !res.ok) {
      return {
        ok: false,
        reason: res?.detail || res?.reason || 'Deterministic replay checksum mismatch.',
      }
    }
    const ticks = prog.ticks
    return {
      ok: true,
      ticks,
      durationSeconds: Math.max(1, Math.round(ticks / 20)),
      checksum: res.checksum,
    }
  }
  catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Replay verification failed.',
    }
  }
  finally {
    try { verifier?.dispose() } catch { /* ignore */ }
  }
}
