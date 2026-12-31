import type { KeybindMap } from './keybinds'

export interface PlayHotkeyEventLike {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
  repeat: boolean
}

export interface PlayHotkeyContext {
  ready: boolean
  aiming: boolean
  online: boolean
  hasTeamChat: boolean
  selectedType: string | null
  keybinds: KeybindMap
  marked?: number
  hasAlert?: boolean
}

export type PlayHotkeyAction =
  | { kind: 'cancel-order' }
  | { kind: 'bookmark', slot: 1 | 2 | 3 | 4, save: boolean }
  | { kind: 'postcard' }
  | { kind: 'fullscreen' }
  | { kind: 'overlay' }
  | { kind: 'heatmap' }
  | { kind: 'rally' }
  | { kind: 'idle-unit' }
  | { kind: 'filter-wounded' }
  | { kind: 'turbo-speed', active: boolean }
  | { kind: 'perf-hud' }
  | { kind: 'codex' }
  | { kind: 'radial-wheel' }
  | { kind: 'quick-cast', slot: 0 | 1 | 2 | 3 }
  | { kind: 'alert' }
  | { kind: 'cycle-type', buildingType: string }
  | { kind: 'places' }
  | { kind: 'orders' }
  | { kind: 'history' }
  | { kind: 'comms', prefill?: string, teamOnly?: boolean }
  | { kind: 'menu', tab: 'buildings' | 'goods' | 'settlers' }
  | { kind: 'share' }
  | { kind: 'build-same', buildingType: string }
  | { kind: 'zoom', factor: number }
  | { kind: 'quick-save' }
  | { kind: 'zoom-reset' }
  | { kind: 'open-guide' }

/** Resolves a keyboard event on `/play` into a deterministic UI or game action, or null when unhandled. */
export function resolvePlayHotkey(
  event: PlayHotkeyEventLike,
  ctx: PlayHotkeyContext,
): PlayHotkeyAction | null {
  if (event.key === 'Escape' && ctx.aiming) {
    return { kind: 'cancel-order' }
  }
  if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.repeat && ctx.ready) {
    if (!event.shiftKey && (ctx.marked ?? 0) > 0) return { kind: 'filter-wounded' }
    if (event.shiftKey) return { kind: 'idle-unit' }
  }
  if ((event.key === 'F8' || (event.key === 'F3' && event.shiftKey)) && !event.ctrlKey && !event.altKey && !event.metaKey && !event.repeat && ctx.ready) {
    return { kind: 'perf-hud' }
  }
  if (event.key === 'F7' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && !event.repeat && ctx.ready) {
    return { kind: 'heatmap' }
  }
  if (event.key === 'F12' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.repeat && ctx.ready && !ctx.online) {
    return { kind: 'turbo-speed', active: true }
  }
  if (event.key === ' ' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && !event.repeat && ctx.ready && ctx.hasAlert) {
    return { kind: 'alert' }
  }
  const fMatch = /^F([1-4])$/.exec(event.key)
  if (fMatch && !event.repeat && ctx.ready) {
    const slot = Number(fMatch[1]) as 1 | 2 | 3 | 4
    if (event.ctrlKey || event.metaKey) return { kind: 'bookmark', slot, save: true }
    if (event.altKey || slot === 4) return { kind: 'bookmark', slot, save: false }
  }
  const lower = event.key.toLowerCase()
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && !event.repeat) {
    if (lower === 's' && ctx.ready && !ctx.online) return { kind: 'quick-save' }
    if (event.key === '0' && ctx.ready) return { kind: 'zoom-reset' }
    if (event.key === ',') return { kind: 'open-guide' }
  }
  if (event.ctrlKey || event.altKey || event.metaKey) return null
  const kb = ctx.keybinds
  if (event.shiftKey && !event.repeat && ctx.ready) {
    if (lower === kb.postcard) return { kind: 'postcard' }
    if (lower === kb.fullscreen) return { kind: 'fullscreen' }
    const spellSlot = event.key === '!' || event.key === '1' ? 0
      : event.key === '@' || event.key === '2' ? 1
      : event.key === '#' || event.key === '3' ? 2
      : event.key === '$' || event.key === '4' ? 3
      : -1
    if (spellSlot >= 0) return { kind: 'quick-cast', slot: spellSlot as 0 | 1 | 2 | 3 }
  }
  if (lower === kb.overlay && !event.repeat && ctx.ready) return { kind: 'overlay' }
  if (lower === kb.rally && !event.repeat && ctx.ready) return { kind: 'rally' }
  if ((lower === 'w' || event.key === '.') && !event.repeat && ctx.ready) return { kind: 'idle-unit' }
  if (lower === kb.codex && !event.repeat && ctx.ready) return { kind: 'codex' }
  if (lower === 'q' && !event.repeat && ctx.ready) return { kind: 'radial-wheel' }
  if (lower === kb.alert && !event.repeat && ctx.ready) return { kind: 'alert' }
  if (lower === kb.cycleType && !event.repeat && ctx.selectedType) return { kind: 'cycle-type', buildingType: ctx.selectedType }
  if (lower === 'g' && !event.repeat) return { kind: 'places' }
  if (lower === 'o' && !event.repeat) return { kind: 'orders' }
  if (lower === 'l' && !event.repeat) return { kind: 'history' }
  if (event.key === '/' && !event.repeat && ctx.ready) return { kind: 'comms', prefill: '/' }
  if (lower === 'y' && !event.repeat && ctx.ready) return { kind: 'comms' }
  if (event.key === 'Enter' && event.shiftKey && !event.repeat && ctx.ready && ctx.online && ctx.hasTeamChat) {
    return { kind: 'comms', teamOnly: true }
  }
  if (event.key === 'F1') return { kind: 'menu', tab: 'buildings' }
  if (event.key === 'F2') return { kind: 'menu', tab: 'goods' }
  if (event.key === 'F3') return { kind: 'menu', tab: 'settlers' }
  if (event.key === 'F9') return { kind: 'share' }
  if (lower === 'd' && ctx.selectedType) return { kind: 'build-same', buildingType: ctx.selectedType }
  if (event.key === '+' || event.key === '=') return { kind: 'zoom', factor: 1.15 }
  if (event.key === '-' || event.key === '_') return { kind: 'zoom', factor: 1 / 1.15 }
  return null
}
