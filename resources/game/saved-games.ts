import { createBrowserPlatform } from 'craft-native/browser'
import { browserCheckpointStore, type CheckpointStore } from './checkpoint'
import { CAMPAIGN_BY_SLOT, CampaignProgress, sessionCampaignSlot } from './campaigns'
import { sha256 } from './engine/hash'
import { MAX_SAVE_BYTES } from './engine/save'
import { restoreLocalGame } from './local-game'
import { withoutRestartPoint } from './restart-point'
import { compressSave, decompressSave, storageFull } from './save-compression'

/** A self-contained local game, independent of the rotating automatic checkpoint. */
export interface SaveCopy {
  format: 'settlers-settlement'
  version: 1
  name: string
  detail: string
  created: number
  completed: string[]
  text: string
  digest: string
}

function digest(copy: Omit<SaveCopy, 'digest'>): string {
  return sha256(JSON.stringify([copy.name, copy.detail, copy.created, copy.completed, copy.text]))
}

export type SaveInfo = Omit<SaveCopy, 'text'>
type StoredCopy = SaveCopy | (SaveInfo & { gzip: string })

function isInfo(raw: unknown): raw is SaveInfo {
  if (!raw || typeof raw !== 'object') return false
  const save = raw as SaveCopy
  return save.format === 'settlers-settlement' && save.version === 1
    && typeof save.name === 'string' && !!save.name.trim() && save.name.length <= 48
    && typeof save.detail === 'string' && save.detail.length <= 200
    && Number.isSafeInteger(save.created) && save.created >= 0 && save.created <= 8640000000000000
    && Array.isArray(save.completed) && save.completed.length <= CAMPAIGN_BY_SLOT.size
    && save.completed.every(slot => CAMPAIGN_BY_SLOT.has(slot))
    && typeof save.digest === 'string' && /^[a-f0-9]{64}$/.test(save.digest)
}

function isCopy(raw: unknown): raw is SaveCopy {
  return isInfo(raw) && 'text' in raw && typeof raw.text === 'string' && raw.text.length <= MAX_SAVE_BYTES
}

function info(copy: SaveInfo): SaveInfo {
  const { format, version, name, detail, created, completed, digest } = copy
  return { format, version, name, detail, created, completed: [...completed], digest }
}

function verifyCopy(raw: unknown): asserts raw is SaveCopy {
  if (!isCopy(raw)) throw new Error('Choose a supported single-player save file.')
  if (digest(raw) !== raw.digest) throw new Error('This copy failed verification. The current settlement is unchanged.')
}

export function createSaveCopy(name: string, detail: string, text: string, progress: CampaignProgress): SaveCopy {
  const title = name.trim()
  if (!title || title.length > 48) throw new Error('Enter a save name of up to 48 characters.')
  const copy = {
    format: 'settlers-settlement' as const, version: 1 as const, created: Date.now(),
    name: title, detail, text, completed: progress.snapshot().completed,
  }
  const saved = { ...copy, digest: digest(copy) }
  if (!isCopy(saved) || new TextEncoder().encode(JSON.stringify(saved)).length > MAX_SAVE_BYTES) {
    const current = withoutRestartPoint(text)
    if (current !== text) return createSaveCopy(name, detail, current, progress)
    throw new Error('This settlement is too large to save as a copy.')
  }
  return saved
}

export async function readSaveFile(file: Pick<File, 'size' | 'text'>, signal: AbortSignal): Promise<SaveCopy> {
  signal.throwIfAborted()
  if (file.size > MAX_SAVE_BYTES) throw new Error('The save file is too large. Choose a file up to 64 MiB.')
  const text = await file.text()
  signal.throwIfAborted()
  let raw: unknown
  try { raw = JSON.parse(text) }
  catch { throw new Error('This file is unreadable. Choose an exported settlement.') }
  verifyCopy(raw)
  return raw
}

/** Validate everything before relinquishing the player's current world. */
export function openSaveCopy(copy: SaveCopy, current: CampaignProgress) {
  verifyCopy(copy)
  const progress = CampaignProgress.restore(current.snapshot())
  for (const slot of copy.completed) {
    if (!progress.completed.has(slot)) progress.recordOutcome(slot, 'won')
  }
  const game = restoreLocalGame(copy.text)
  try {
    const { session } = game
    const id = session.identity.content.id
    if (id.startsWith('duel-') || session.state.players.some((p, i) => i > 0 && p.controller === 'human'))
      throw new Error('Only single-player settlements can be opened here. Restore an online match in Multiplayer.')
    if (id.startsWith('campaign:') && !sessionCampaignSlot(session))
      throw new Error('This campaign version is unavailable.')
    return { game, progress }
  }
  catch (error) { game.session.dispose(); throw error }
}

export function downloadSaveCopy(copy: SaveCopy): void {
  verifyCopy(copy)
  const slug = copy.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/gu, '') || 'settlement'
  downloadJSON(`${slug}.settlers.json`, JSON.stringify(copy))
}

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

const key = 'named-settlements'
interface Archive { version: 1 | 2, saves: StoredCopy[] }

async function compact(copy: StoredCopy, signal: AbortSignal): Promise<StoredCopy> {
  if ('gzip' in copy || copy.text.length < 32_768) return copy
  const gzip = await compressSave(copy.text, signal)
  return gzip ? { ...info(copy), gzip } : copy
}

/** Keep the exact archive as the expected value for atomic edits. Only
 * decode the selected game, even when others are too large or damaged. */
export function createSaveLibrary(store: CheckpointStore) {
  const lifetime = new AbortController()
  const signal = lifetime.signal
  let seen: Archive | null | undefined
  async function refresh(): Promise<SaveInfo[]> {
    const raw = await store.get(key, signal)
    signal.throwIfAborted()
    if (raw == null) { seen = null; return [] }
    const archive = raw as Archive
    if (![1, 2].includes(archive.version) || !Array.isArray(archive.saves)
      || !archive.saves.every(item => isInfo(item) && (archive.version === 2 || isCopy(item))))
      throw new Error('The saved games list is unreadable. You can still download the current settlement.')
    seen = archive
    return archive.saves.map(info)
  }
  function current(): Archive | null {
    signal.throwIfAborted()
    if (seen === undefined) throw new Error('Reopen Saved games before changing this list.')
    return seen
  }
  async function commit(expected: Archive | null, saves: StoredCopy[]) {
    const next: Archive = { version: expected?.version === 2 || saves.some(item => 'gzip' in item) ? 2 : 1, saves }
    signal.throwIfAborted()
    let ok: boolean
    try {
      ok = expected === null
        ? await store.setIfAbsent(key, next, signal)
        : await store.compareAndSet(key, expected, next, signal)
    }
    catch (error) {
      signal.throwIfAborted()
      if (storageFull(error)) throw new Error('Device storage is full. Your saved copies are unchanged. Choose Download current game to keep this settlement.')
      throw error
    }
    signal.throwIfAborted()
    if (ok !== true) throw new Error('Saved games changed in another window. Reopen this list and try again.')
    seen = next
    return saves.map(info)
  }
  return {
    refresh,
    async read(id: string): Promise<SaveCopy> {
      const item = current()?.saves.find(copy => copy.digest === id)
      if (!item) throw new Error('That saved game is unavailable.')
      if ('gzip' in item && typeof DecompressionStream === 'undefined') throw new Error('This device cannot open compressed settlements.')
      const text = 'gzip' in item ? await decompressSave(item.gzip, signal) : item.text
      signal.throwIfAborted()
      if (typeof text !== 'string') throw new Error('This saved game is unreadable. Choose another copy.')
      const copy = { ...info(item), text }
      verifyCopy(copy)
      return copy
    },
    async add(copy: SaveCopy) {
      const expected = current()
      verifyCopy(copy)
      if (expected?.saves.some(s => s.name.toLowerCase() === copy.name.toLowerCase()))
        throw new Error('That name is already in use. Choose another name to keep both copies.')
      // Migrate older plain entries on a successful edit. Compress serially
      // so only one extra map needs a compression buffer at a time.
      const saves = [await compact({ ...info(copy), text: copy.text }, signal)]
      for (const item of expected?.saves ?? []) saves.push(expected?.version === 1 ? await compact(item, signal) : item)
      return commit(expected, saves)
    },
    /** Atomically saves or overwrites a slot/autosave entry matching `replacePrefix` or exact name. */
    async upsert(copy: SaveCopy, replacePrefix?: string) {
      const expected = current()
      verifyCopy(copy)
      const lower = copy.name.toLowerCase()
      const prefixLower = replacePrefix?.toLowerCase()
      const saves = [await compact({ ...info(copy), text: copy.text }, signal)]
      for (const item of expected?.saves ?? []) {
        const itemLower = item.name.toLowerCase()
        if (itemLower === lower || (prefixLower && itemLower.startsWith(prefixLower))) continue
        saves.push(expected?.version === 1 ? await compact(item, signal) : item)
      }
      return commit(expected, saves)
    },
    async remove(id: string) {
      const expected = current()
      if (!expected?.saves.some(s => s.digest === id)) throw new Error('That saved game is unavailable.')
      return commit(expected, expected.saves.filter(s => s.digest !== id))
    },
    dispose() { lifetime.abort() },
  }
}
export type SaveLibrary = ReturnType<typeof createSaveLibrary>

/** Keep browser storage for large manual copies separate from the autosave transaction. */
export async function openBrowserLibrary(signal: AbortSignal): Promise<SaveLibrary> {
  const host = await createBrowserPlatform({ namespace: 'settlers-named-games' })
  if (signal.aborted) { host.dispose(); signal.throwIfAborted() }
  const library = createSaveLibrary(browserCheckpointStore(host))
  signal.addEventListener('abort', () => { library.dispose(); host.dispose() }, { once: true })
  return library
}
