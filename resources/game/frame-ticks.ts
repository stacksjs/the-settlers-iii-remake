// Always finish the current tick. Callers retain the remaining simulation time
// so yielding to input and rendering never skips an order or changes its tick.
export function advanceFrameTicks(pending: number, step: () => boolean | void, now = () => performance.now()): number {
  const count = Math.min(32, Math.floor(pending))
  if (count <= 0) return 0
  const deadline = now() + 10
  for (let i = 0; i < count; i++) {
    if (step() === false || now() >= deadline) return i + 1
  }
  return count
}
