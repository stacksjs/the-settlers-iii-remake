export interface FrameTickOptions {
  maxTicks?: number
  budgetMs?: number
}

// Always finish the current tick. Callers retain the remaining simulation time
// so yielding to input and rendering never skips an order or changes its tick.
export function advanceFrameTicks(
  pending: number,
  step: () => boolean | void,
  now = () => performance.now(),
  options?: FrameTickOptions,
): number {
  const maxTicks = options?.maxTicks ?? 32
  const budgetMs = options?.budgetMs ?? 10
  const count = Math.min(maxTicks, Math.floor(pending))
  if (count <= 0) return 0
  const deadline = now() + budgetMs
  for (let i = 0; i < count; i++) {
    if (step() === false || now() >= deadline) return i + 1
  }
  return count
}
