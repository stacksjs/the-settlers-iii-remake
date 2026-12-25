/** A detached inspector can leave its list bindings active for one update. */
export function checkListRendering(stdout: string): void {
  const report = JSON.parse(stdout) as { consoleMessages: string[], consoleErrors: string[] }
  const warnings = report.consoleMessages.filter(message => message.includes('[STX] :for expected array'))
  const issues = new Set([...warnings, ...report.consoleErrors])
  if (issues.size) throw new Error(`Browser rendering failed: ${[...issues].join(', ')}`)
}
