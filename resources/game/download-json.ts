/** Triggers a browser JSON download without pulling in campaign or save-slot storage modules. */
export function downloadJSON(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
  }
  finally { setTimeout(() => URL.revokeObjectURL(url), 30000) }
}

/** Triggers a browser download for a data URL (e.g. canvas PNG export). */
export function downloadDataUrl(filename: string, dataUrl: string): void {
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = filename
  link.click()
}
