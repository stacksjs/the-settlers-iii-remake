export type KeybindAction =
  | 'overlay'
  | 'alert'
  | 'cycleType'
  | 'rally'
  | 'codex'
  | 'home'
  | 'postcard'
  | 'fullscreen'

export type KeybindMap = Record<KeybindAction, string>

export const DEFAULT_KEYBINDS: Readonly<KeybindMap> = Object.freeze({
  overlay: 'v',
  alert: 'e',
  cycleType: 't',
  rally: 'r',
  codex: 'b',
  home: 'h',
  postcard: 'p',
  fullscreen: 'f',
})

export const KEYBIND_LABELS: Readonly<Record<KeybindAction, string>> = Object.freeze({
  overlay: 'Workshop status overlay',
  alert: 'Jump to latest alert',
  cycleType: 'Cycle buildings of selected type',
  rally: 'Place Barracks rally flag',
  codex: 'Open Settlers Codex',
  home: 'Center camera on castle',
  postcard: 'Save settlement postcard PNG (Shift+Key)',
  fullscreen: 'Toggle fullscreen view (Shift+Key)',
})

export const KEYBIND_ACTIONS: readonly KeybindAction[] = Object.freeze([
  'overlay',
  'alert',
  'cycleType',
  'rally',
  'codex',
  'home',
  'postcard',
  'fullscreen',
])

const STORAGE_KEY = 'settlers.keybinds.v1'

export function normalizeKey(key: string): string | null {
  const trimmed = key.trim().toLowerCase()
  if (trimmed.length === 1 && /^[a-z0-9]$/.test(trimmed)) return trimmed
  return null
}

export function readKeybinds(): KeybindMap {
  const base: KeybindMap = { ...DEFAULT_KEYBINDS }
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw) as Partial<Record<KeybindAction, unknown>>
    for (const action of KEYBIND_ACTIONS) {
      const value = parsed[action]
      if (typeof value === 'string') {
        const clean = normalizeKey(value)
        if (clean) base[action] = clean
      }
    }
  }
  catch { /* ignore malformed or unavailable localStorage */ }
  return base
}

export function saveKeybinds(map: Partial<KeybindMap>): KeybindMap {
  const current = readKeybinds()
  for (const action of KEYBIND_ACTIONS) {
    const candidate = map[action]
    if (typeof candidate === 'string') {
      const clean = normalizeKey(candidate)
      if (clean) current[action] = clean
    }
  }
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(current))
  }
  catch { /* storage quota or unavailable */ }
  return current
}

export function resetKeybinds(): KeybindMap {
  const fresh: KeybindMap = { ...DEFAULT_KEYBINDS }
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY)
  }
  catch { /* ignore */ }
  return fresh
}
