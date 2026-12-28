/**
 * Deterministic fast-forward scaling for single-player E2E browser checks (`?simScale=N`).
 *
 * Normal play (`simScale = 1`) and online multiplayer (`isOnline = true`) are untouched.
 * When `simScale > 1`, `Pause` (`0x`) and `1x` remain at normal speed so interactive UI
 * assertions never race ahead, while `2x` and `4x` advance `speed * simScale` fixed
 * deterministic simulation ticks per second without skipping any tick or order.
 */
export const MAX_SIM_SCALE = 16

export function parseSimScale(search: string | null | undefined): number {
  if (!search) return 1
  const raw = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('simScale')
  if (!raw) return 1
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 1) return 1
  return Math.min(MAX_SIM_SCALE, value)
}

export function effectiveSimSpeed(speed: number, simScale: number, isOnline: boolean): number {
  if (speed <= 0) return 0
  if (isOnline || simScale <= 1 || speed < 2) return speed
  return speed * Math.min(MAX_SIM_SCALE, simScale)
}

export function frameTickBudget(effectiveSpeed: number, baseSpeed: number): {
  maxTicks: number
  budgetMs: number
  maxAccumulatorFactor: number
  hudEmitMs: number
} {
  const boost = baseSpeed > 0 ? Math.max(1, effectiveSpeed / baseSpeed) : 1
  if (boost <= 1) {
    return { maxTicks: 32, budgetMs: 10, maxAccumulatorFactor: 2, hudEmitMs: 250 }
  }
  return {
    maxTicks: Math.min(128, Math.round(32 * boost)),
    budgetMs: 28,
    maxAccumulatorFactor: Math.min(32, Math.max(4, Math.ceil(boost * 2))),
    hudEmitMs: 100,
  }
}
