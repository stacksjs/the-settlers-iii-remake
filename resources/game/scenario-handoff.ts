// Lightweight sessionStorage handoff between /editor and /play so /play does not
// eagerly bundle editor.ts + editor-ui.ts (~82 KB) on cold load.
const pendingScenarioKey = 'settlers-pending-scenario'

export function stageScenario(json: string): void {
  sessionStorage.setItem(pendingScenarioKey, json)
  try { sessionStorage.setItem('settlers-last-reviewed', json) }
  catch { /* The pending scenario has priority when storage is full. */ }
}

export function reviewedScenario(): string | null {
  try { return sessionStorage.getItem('settlers-last-reviewed') }
  catch { return null }
}

export function takeScenario(): string | null {
  const json = sessionStorage.getItem(pendingScenarioKey)
  if (json !== null) sessionStorage.removeItem(pendingScenarioKey)
  return json
}
